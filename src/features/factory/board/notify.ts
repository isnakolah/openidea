/** Tells the person what waits for them, once each, also across restarts of the window. */
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, LeadChange, WaitingStart } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { useNotifications } from "@/workbench/notificationStore";
import { act, onlyHere, useFactory } from "../store";
import { leadNeedsModel } from "../shared/models";
import { atWork, lead, leadAway, waitingDecisions } from "./model";
import { agentsShown } from "./panels";
import { announceQuick, sayReady } from "./quickNotices";
import { placeOfFault } from "./quickRun";
import { isFollowable } from "../follow/rows";
import { follow } from "../shared/FollowButton";
import { worded } from "../shared/hostWords";
import { aboutTask, plainNames, taskName } from "../shared/names";
import { askedFor, ticketStep } from "../shared/onWord";

const STORE = "factory.told";
const KEPT = 200;

const keyOf = (project: string, what: string) => `${project}/${what}`;

function readTold(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(list) ? list.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function tell(key: string): boolean {
  const told = readTold();
  if (told.includes(key)) return false;
  try {
    localStorage.setItem(STORE, JSON.stringify([...told, key].slice(-KEPT)));
  } catch {
    // Without storage it is told once per window instead.
  }
  return true;
}

/** Keys told in this window, for a window without storage. */
const here = new Set<string>();
const first = (key: string) => {
  if (here.has(key)) return false;
  here.add(key);
  return tell(key);
};

const balloon = (d: Decision) => `factory.decision.${d.id}`;

async function takeBack(changes: readonly LeadChange[]) {
  // oxlint-disable-next-line no-await-in-loop -- one after the other: each writes the record and Jira
  for (const c of changes) await act({ type: "undoChange", change: c.id });
}

/** What the Lead moved in Jira for one message of the person: one notice, as after a move of their own. */
function moved(factory: FactorySnapshot, before: FactorySnapshot) {
  const old = new Set(before.plan.changes.map((c) => c.id));
  const stands = (c: LeadChange) => ticketStep(c) !== null && c.undoable && !c.undone;
  const fresh = factory.plan.changes.filter((c) => stands(c) && !old.has(c.id));
  for (const message of new Set(fresh.map((c) => askedFor(c)?.message ?? c.id))) {
    const all = factory.plan.changes.filter((c) => stands(c) && (askedFor(c)?.message ?? c.id) === message);
    const steps = all.map((c) => ticketStep(c)!);
    const { key, to } = steps[0]!;
    const same = steps.every((s) => s.to === to);
    const keys = steps.map((s) => s.key).join(", ");
    notifications().notify({
      level: "info",
      key: `factory.moved.${message}`,
      title:
        steps.length === 1
          ? tx`Moved ${key} to ${to}.`
          : same
            ? tx`Moved ${steps.length} tickets to ${to}: ${keys}.`
            : tx`Moved ${steps.length} tickets in Jira: ${keys}.`,
      verbatim: true,
      system: false,
      actions: [
        {
          label: tx("Undo"),
          undo: true,
          run: onlyHere(() => void takeBack(all)),
        },
      ],
    });
  }
}

const LIMIT = "factory.limit";

/** While what is in use is being looked at nobody knows yet whether a start has to wait. */
const held = (factory: FactorySnapshot) => (factory.usage.queue ?? []).filter((s) => s.state !== "looking");

/** Which limit the first in line waits at, and until when that lasts. */
function limitOf(first: WaitingStart, count: number): { title: string; body: string } | null {
  const room = () => t("factory.limit.untilRoom", { count });
  const stops = () => t("factory.limit.untilStop", { count });
  // Without a measure nobody can say that the limit is reached.
  if (first.state === "unmeasured") return { title: worded(first.text), body: room() };
  switch (first.reason) {
    case "memory":
      return { title: tx("Memory is at its limit"), body: stops() };
    case "capacity":
      return { title: tx("The processor is at its limit"), body: stops() };
    case "disk":
      return { title: tx("The disk is at its limit"), body: room() };
    case "spend":
      return { title: tx("The spend is at its limit"), body: t("factory.limit.untilRaised", { count }) };
    case "decision":
      return { title: tx("The limits are due for review"), body: t("factory.limit.untilRenewed", { count }) };
    default:
      return null;
  }
}

/**
 * Starts that wait at a limit: told when the first one has to, or when some wait already as the project opens
 * (`before` is `null`), and taken back when none does any more.
 */
function limitReached(factory: FactorySnapshot, before: FactorySnapshot | null) {
  const waiting = held(factory);
  const waited = before !== null && held(before).length > 0;
  if (!waiting.length) {
    if (waited) notifications().expire?.(LIMIT);
    return;
  }
  const says = limitOf(waiting[0]!, waiting.length);
  if (!says) return;
  if (waited) {
    // While it is still shown its number stays true; one that was closed does not come back.
    const shown = useNotifications.getState().items.find((n) => n.key === LIMIT && n.balloon);
    if (!shown || (shown.title === says.title && shown.body === says.body)) return;
  }
  notifications().notify({
    level: "warning",
    key: LIMIT,
    ...says,
    verbatim: true,
    system: false,
    silent: waited,
    actions: [
      { label: tx("Open Limits"), run: () => void executeAction("factory.manage.open", { section: "limits" }) },
    ],
  });
}

/** A question that holds nothing up: the work it is about goes on and can be followed. */
const goesOn = (factory: FactorySnapshot, { task, blocks }: Decision): boolean => {
  const card = blocks.length ? undefined : factory.cards.find((c) => c.id === task);
  return !!card && card.state !== "needsYou" && isFollowable(factory, card);
};

/** Why it is asked, with the place that failed. */
function whyOf({ why, recommendation, fault }: Decision, factory: FactorySnapshot): string {
  const said = plainNames(worded(why ?? recommendation ?? ""), factory);
  return [said, fault && placeOfFault(fault), fault?.text].filter(Boolean).join(" ");
}

export function announce(factory: FactorySnapshot, before: FactorySnapshot | null | undefined) {
  if (!factory.host.connected) return;
  const { projectId } = factory;
  if (before?.projectId === projectId) {
    moved(factory, before);
    announceQuick(factory, before, (what) => first(keyOf(projectId, what)));
  }
  if (!before || before.projectId === projectId) limitReached(factory, before ?? null);
  const waiting = waitingDecisions(factory);
  for (const d of waiting) {
    // A new revision is a new question.
    if (!first(keyOf(projectId, `${d.id}:${d.revision}`))) continue;
    if (!agentsShown() && sayReady(factory, d, balloon(d))) continue;
    const question = plainNames(worded(d.question), factory);
    notifications().notify({
      level: "warning",
      key: balloon(d),
      title: d.task === null ? question : aboutTask(taskName(d.task, factory), question),
      body: whyOf(d, factory) || undefined,
      verbatim: true,
      balloon: !agentsShown(),
      actions: [
        {
          label: tx("Answer"),
          run: () =>
            void (d.task === null
              ? executeAction("factory.lead.open")
              : executeAction("factory.task.open", { task: d.task })),
        },
        ...(d.task !== null && goesOn(factory, d)
          ? [{ label: tx("Follow"), run: () => follow({ task: d.task! }) }]
          : []),
      ],
    });
  }
  // Answered here, elsewhere or withdrawn: the question is gone.
  if (before?.projectId === projectId)
    for (const d of waitingDecisions(before))
      if (!waiting.some((w) => w.id === d.id)) notifications().expire?.(balloon(d));

  const awayKey = "factory.leadAway";
  // Without a model of the account it waits for the person: the host and the board say that.
  if (!leadAway(factory) || leadNeedsModel(factory)) {
    if (before && leadAway(before)) notifications().expire?.(awayKey);
  } else if (first(keyOf(projectId, `away:${lead(factory)?.sinceMs ?? 0}`)))
    notifications().notify({
      level: "warning",
      key: awayKey,
      title: tx("The Lead is not answering"),
      body: tx("Work in progress continues. Nothing new starts until it is back."),
      verbatim: true,
      balloon: !agentsShown(),
      actions: [
        { label: tx("Show"), run: () => void executeAction("factory.lead.open") },
        ...(atWork(factory) ? [{ label: tx("Follow"), run: () => follow({ everyone: true }) }] : []),
      ],
    });
}

/** Opening a project brings its tabs and the Lead up first; what waits may be on screen by then. */
const SETTLE_MS = 2000;

export function startAnnouncing(): () => void {
  let settling: ReturnType<typeof setTimeout> | null = null;
  const settle = () => {
    if (settling) clearTimeout(settling);
    settling = setTimeout(() => {
      settling = null;
      const { factory } = useFactory.getState();
      if (factory) announce(factory, null);
    }, SETTLE_MS);
  };
  if (useFactory.getState().factory) settle();
  const off = useFactory.subscribe(({ factory }, { factory: before }) => {
    if (!factory || factory === before) return;
    if (before?.projectId !== factory.projectId) settle();
    else if (!settling) announce(factory, before);
  });
  return () => {
    if (settling) clearTimeout(settling);
    off();
  };
}

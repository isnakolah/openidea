/** Tells the person what waits for them, once each, also across restarts of the window. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { useFactory } from "../store";
import { lead, leadAway, waitingDecisions } from "./model";
import { leadShown } from "./panels";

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

export function announce(factory: FactorySnapshot, before: FactorySnapshot | null | undefined) {
  if (!factory.host.connected) return;
  const { projectId } = factory;
  const waiting = waitingDecisions(factory);
  // The question is on screen already when the Lead is.
  const seen = leadShown();
  for (const d of waiting) {
    // A new revision is a new question.
    if (!first(keyOf(projectId, `${d.id}:${d.revision}`))) continue;
    notifications().notify({
      level: "info",
      icon: "warning",
      key: balloon(d),
      title: d.task === null ? d.question : `#${d.task} ${d.question}`,
      body: d.why ?? d.recommendation ?? undefined,
      verbatim: true,
      sticky: true,
      balloon: !seen,
      actions: [
        { label: tx("Show the Question"), run: () => void executeAction("factory.lead.open") },
        ...(d.task === null
          ? []
          : [
              {
                label: tx`Open #${d.task}`,
                run: () => void executeAction("factory.task.open", { task: d.task }),
              },
            ]),
      ],
    });
  }
  // Answered here, elsewhere or withdrawn: the question is gone.
  if (before?.projectId === projectId)
    for (const d of waitingDecisions(before))
      if (!waiting.some((w) => w.id === d.id)) notifications().expire?.(balloon(d));

  const awayKey = "factory.leadAway";
  if (!leadAway(factory)) {
    if (before && leadAway(before)) notifications().expire?.(awayKey);
  } else if (first(keyOf(projectId, `away:${lead(factory)?.sinceMs ?? 0}`)))
    notifications().notify({
      level: "warning",
      key: awayKey,
      title: tx("The Lead is not answering"),
      body: tx("Work in progress continues. Nothing new starts until it is back."),
      verbatim: true,
      balloon: !seen,
      actions: [{ label: tx("Show"), run: () => void executeAction("factory.lead.open") }],
    });
}

/** The Lead shows the questions themselves: a balloon beside them would say it twice. */
export const questionsSeen = (waiting: readonly Decision[]) => {
  for (const d of waiting) notifications().expire?.(balloon(d));
};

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

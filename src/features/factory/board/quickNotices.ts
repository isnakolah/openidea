/** What a quick task tells once: it is ready while the Lead's window is away, it landed, it was dropped. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, LeadChange, TaskCard } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { repositoryId } from "../shared/repository";
import { HOME } from "../shared/repositoryTypes";
import { act, loadTask, onlyHere } from "../store";
import { focusCard } from "./menu";
import { openQuestion, quickAsk } from "./quickRun";

/** "Dropped #56 “Opening hours”", as the host records it. */
const DROPPED = /^Dropped #(\d+) “([\s\S]*)”$/;

function droppedBy({ what }: LeadChange): { task: number; title: string } | null {
  const [, task, title] = DROPPED.exec(what) ?? [];
  return task && title !== undefined ? { task: Number(task), title } : null;
}

/** Its Undo would do something. */
const stands = (c: LeadChange) => c.undoable && !c.undone && droppedBy(c) !== null;

const noticeOf = (change: LeadChange) => `factory.dropped.${change.id}`;

/** Asked back in this window: the keyboard goes to its card once the host has made its folder again. */
const returning = new Set<number>();

async function bringBack(change: LeadChange): Promise<void> {
  const { task } = droppedBy(change)!;
  returning.add(task);
  if (await act({ type: "undoChange", change: change.id })) return;
  returning.delete(task);
  // Pressed, it went; what did not work can be tried again.
  sayDropped(change);
}

function sayDropped(change: LeadChange): void {
  const { title } = droppedBy(change)!;
  notifications().notify({
    level: "info",
    key: noticeOf(change),
    title: tx`${title} is dropped.`,
    body: tx("Its branch and folder are gone."),
    verbatim: true,
    userInitiated: true,
    system: false,
    actions: [{ label: tx("Undo"), undo: true, run: onlyHere(() => void bringBack(change)) }],
  });
}

function dropped(factory: FactorySnapshot, before: FactorySnapshot): void {
  const stood = new Set(before.plan.changes.filter(stands).map((c) => c.id));
  const now = factory.plan.changes.filter(stands);
  for (const c of now) if (!stood.has(c.id)) sayDropped(c);
  for (const c of before.plan.changes)
    if (stood.has(c.id) && !now.some((n) => n.id === c.id)) notifications().expire?.(noticeOf(c));
  for (const { id } of factory.cards) if (returning.delete(id)) focusCard(id);
}

/** What ran on the merged result, in a line; `undefined` when nothing did. */
async function provenBy(task: number): Promise<string | undefined> {
  const landing = (await loadTask(task).catch(() => null))?.landing;
  const passed = landing?.suitePassed ?? 0;
  if (passed > 0) return passed === 1 ? tx("1 test passes.") : tx`${passed} tests pass.`;
  return landing?.built ? tx("It builds.") : undefined;
}

async function sayKept(factory: FactorySnapshot, card: TaskCard): Promise<void> {
  const { id, title, version } = card;
  if (version === null) return;
  const at = repositoryId(card);
  const earlier = factory.versions
    .filter((v) => v.number < version && (v.repository || HOME) === at)
    .reduce((newest, v) => Math.max(newest, v.number), 0);
  const body = await provenBy(id);
  notifications().notify({
    level: "info",
    tone: "ok",
    key: `factory.kept.${factory.projectId}.${id}`,
    title: tx`${title} landed as Version ${version}.`,
    body,
    verbatim: true,
    system: false,
    actions: earlier
      ? [
          {
            label: tx`Restore Version ${earlier}`,
            run: onlyHere(() => void executeAction("factory.manage.restore", { version: earlier })),
          },
        ]
      : undefined,
  });
}

/** `first`: whether this was never told, in any window. */
export function announceQuick(
  factory: FactorySnapshot,
  before: FactorySnapshot,
  first: (what: string) => boolean,
): void {
  dropped(factory, before);
  const quick = new Set(before.cards.filter((c) => c.quick && c.state !== "done").map((c) => c.id));
  for (const card of factory.cards)
    if (card.state === "done" && quick.has(card.id) && first(`kept:${card.id}`)) void sayKept(factory, card);
}

/** Ready while its question is out of sight: said as news, not as a warning. `false`: it is another question. */
export function sayReady(factory: FactorySnapshot, decision: Decision, key: string): boolean {
  const card = factory.cards.find((c) => c.id === decision.task);
  if (!card || quickAsk(decision, card) !== "result") return false;
  const { title } = card;
  notifications().notify({
    level: "info",
    key,
    title: tx`${title} is ready.`,
    body: tx("Nobody has tested it."),
    verbatim: true,
    actions: [{ label: tx("Keep It?"), run: onlyHere(() => void openQuestion(factory.projectId, decision.id)) }],
  });
  return true;
}

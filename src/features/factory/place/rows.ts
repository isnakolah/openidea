/** The factory in the Agents list: what needs the person, the Lead with the tasks under it, what is done. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, Member, Setup, TaskCard } from "@/platform/ipc";
import type { AgentMark, AgentRow } from "@/workbench/contributions";
import { isFixed, isHeld, lead, leadAway, waitingDecisions } from "../board/model";
import { clock, duration, now } from "../shared/format";
import { worded } from "../shared/hostWords";
import { plainNames, taskTitle } from "../shared/names";
import { kindOf } from "../shared/TaskStatus";
import { stateWord } from "../shared/ui";
import { LEAD_ROW } from "./leadRow";

export { LEAD_ROW };
export const taskRow = (task: number) => `task:${task}`;
/** A question about no task: it is answered in the Lead's conversation. */
const askRow = (decision: string) => `ask:${decision}`;

export const taskOfRow = (key: string): number | null => {
  const id = key.startsWith("task:") ? Number(key.slice(5)) : NaN;
  return Number.isInteger(id) ? id : null;
};
export const askOfRow = (key: string): string | null => (key.startsWith("ask:") ? key.slice(4) : null);
export const isLeadRow = (key: string) => key === LEAD_ROW || key.startsWith("ask:");

/** Who has the task in hand: a Tester while it is tested, else its Builder. */
export function holderOf(factory: Pick<FactorySnapshot, "members">, card: TaskCard): Member | undefined {
  const role = card.state === "testing" ? "tester" : card.state === "needsYou" ? "lead" : "builder";
  const here = factory.members.filter((m) => m.role === role && m.state !== "gone");
  return here.find((m) => m.task === card.id) ?? here.find((m) => card.people.includes(m.name));
}

/** The team is at it; a ticket that only shows how it stands in Jira is somebody else's work. */
export const isRunning = (card: TaskCard) => !card.mirror && (card.state === "building" || card.state === "testing");

/** Where the task is, as the board shows it. */
function stateOf(card: TaskCard): NonNullable<AgentRow["state"]> {
  const word = tx(stateWord(card.state));
  if (card.state !== "done" && card.checksFailed > 0)
    return { kind: "failed", word, about: tx`${word}, a check failed` };
  return { kind: kindOf(card.state), word };
}

/** Its person is with it now, so it moves; else it waits for its turn, for room or for an answer. */
const isMoving = (factory: FactorySnapshot, card: TaskCard): boolean => {
  const holder = holderOf(factory, card);
  return !factory.paused && !isHeld(card) && holder?.task === card.id && holder.state === "working";
};

function markOf(factory: FactorySnapshot, card: TaskCard): AgentMark {
  if (factory.paused) return "paused";
  if (isMoving(factory, card)) return "working";
  return holderOf(factory, card)?.state === "notAnswering" ? "failed" : "waiting";
}

function leadRow(factory: FactorySnapshot, running: readonly TaskCard[]): AgentRow {
  const who = lead(factory);
  const moving = running.filter((c) => isMoving(factory, c)).length;
  const waiting = running.length - moving;
  const worktrees = new Set(factory.members.flatMap((m) => (m.worktree && m.task !== null ? [m.worktree] : []))).size;
  const mark: AgentMark = leadAway(factory)
    ? "failed"
    : factory.paused
      ? "paused"
      : moving > 0 || who?.state === "working"
        ? "working"
        : "done";
  const count = running.length === 1 ? tx("1 task") : tx`${running.length} tasks`;
  const note = leadAway(factory)
    ? tx("not answering")
    : factory.paused
      ? tx("paused")
      : !running.length
        ? undefined
        : waiting > 0 && moving > 0
          ? tx`${count}, ${waiting} waiting`
          : worktrees > 1
            ? tx`${count}, ${worktrees} worktrees`
            : count;
  const said = factory.leadTalk.at(-1)?.atMs ?? null;
  return {
    key: LEAD_ROW,
    group: "now",
    mark,
    title: tx("Lead"),
    note,
    end: said === null ? undefined : clock(said),
  };
}

/** The only row before the start: the Lead, which reads the project. */
export const planningRow = ({ reading }: Setup): AgentRow => ({
  key: LEAD_ROW,
  group: "now",
  mark: reading ? "working" : "done",
  title: tx("Lead"),
  note: tx("only reads until you start"),
});

/** The rows of `factory`, as they stand at this moment. */
export function rowsOf(factory: FactorySnapshot): AgentRow[] {
  const waiting = isFixed(factory) ? [] : waitingDecisions(factory);
  const rows: AgentRow[] = [];
  const asking = new Set<number>();
  for (const d of waiting) {
    const card = factory.cards.find((c) => c.id === d.task);
    if (card && asking.has(card.id)) continue;
    if (card) asking.add(card.id);
    rows.push({
      key: card ? taskRow(card.id) : askRow(d.id),
      group: "needs",
      mark: "asks",
      title: card ? taskTitle(card) : plainNames(worded(d.question), factory),
      note: tx("asks you"),
      end: duration(now() - d.askedMs),
    });
  }
  const running = factory.cards.filter((c) => isRunning(c) && !asking.has(c.id)).sort((a, b) => a.id - b.id);
  if (lead(factory) || factory.external !== "inspect") rows.push(leadRow(factory, running));
  for (const card of running) {
    const mark = markOf(factory, card);
    rows.push({
      key: taskRow(card.id),
      parent: LEAD_ROW,
      group: "now",
      mark,
      title: taskTitle(card),
      end: mark === "waiting" ? tx("Waiting") : tx(stateWord(card.state)),
      state: stateOf(card),
    });
  }
  // Waiting for the person without a question of its own: a result to look at.
  for (const card of factory.cards.filter((c) => c.state === "needsYou" && !asking.has(c.id)))
    rows.push({
      key: taskRow(card.id),
      group: "needs",
      mark: "asks",
      title: taskTitle(card),
      note: tx("asks you"),
      end: duration(now() - card.sinceMs),
    });
  const done = factory.cards.filter((c) => c.state === "done").sort((a, b) => b.sinceMs - a.sinceMs);
  for (const card of done)
    rows.push({
      key: taskRow(card.id),
      group: "finished",
      mark: card.fresh ? "unread" : "done",
      title: taskTitle(card),
      end: card.version === null ? tx("Done") : tx`Version ${card.version}`,
      state: stateOf(card),
    });
  return rows;
}

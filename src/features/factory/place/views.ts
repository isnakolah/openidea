/** What the agents' tab can show of the Lead's work and of one task. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, Member, TaskCard, TaskDetail } from "@/platform/ipc";
import { executeAction, getAction } from "@/platform/actions";
import type { AgentView, EditorInput } from "@/workbench/contributions";
import { BOARD, PLAN, tabInput } from "../board/tabs";
import { DESIGN_KIND } from "../design/kind";
import { showInPlace } from "../task/surface";
import { tabKey, TASK_KIND, type TaskTab, type TaskView } from "../task/places";
import { holderOf, isRunning } from "./rows";

export const ALL_LIVE = "factory.live";

const BROWSER_KIND = "browser";

const of = (kind: string) => (input: EditorInput) => input.kind === kind;

/** `surface` is where the project's kind runs; the last view shows the product there. */
export function leadViews(surface: string | undefined): AgentView[] {
  const game = surface === "game" && getAction("game.place");
  const browser = surface !== "game" && getAction("browser.show");
  return [
    { id: "board", title: tx("Board"), input: tabInput(BOARD) },
    { id: "all", title: tx("All Live"), input: tabInput(ALL_LIVE) },
    { id: "plan", title: tx("Plan"), input: tabInput(PLAN) },
    {
      id: "design",
      title: tx("Design"),
      open: () => void executeAction("factory.design.open"),
      covers: of(DESIGN_KIND),
    },
    ...(game
      ? [
          {
            id: "game",
            title: tx("Game"),
            open: () => void executeAction("game.place", { task: null }),
            covers: of("game"),
          },
        ]
      : []),
    ...(browser
      ? [
          {
            id: "browser",
            title: tx("Browser"),
            open: () => void executeAction("browser.show"),
            covers: of(BROWSER_KIND),
          },
        ]
      : []),
  ];
}

export const taskInput = (tab: TaskTab): EditorInput => ({ kind: TASK_KIND, key: tabKey(tab), data: tab });

/** Whose session Live shows of a task: whoever has it in hand. */
export function liveOf(factory: FactorySnapshot, card: TaskCard): Member | undefined {
  const holder = isRunning(card) ? holderOf(factory, card) : undefined;
  return holder?.session && holder.task === card.id ? holder : undefined;
}

export interface TaskFacts {
  factory: FactorySnapshot;
  card: TaskCard;
  detail: TaskDetail | undefined;
}

export function taskViews({ factory, card, detail }: TaskFacts): AgentView[] {
  const { id } = card;
  const page = (view: TaskView, more: Partial<TaskTab> = {}) => taskInput({ task: id, view, ...more });
  const shows =
    (...views: TaskView[]) =>
    (input: EditorInput) =>
      input.kind === TASK_KIND && (input.data as TaskTab).task === id && views.includes((input.data as TaskTab).view);
  const live = liveOf(factory, card);
  // Nobody works on it any more: whoever watched them sees what it came to.
  const views: AgentView[] = [
    {
      id: "overview",
      title: tx("Overview"),
      input: page("place"),
      covers: live ? shows("proof") : shows("proof", "live"),
    },
  ];
  if (live) views.push({ id: "live", title: tx("Live"), input: page("live") });
  const { surface } = factory.kind;
  const made = card.candidate !== null || !!detail?.candidates.length;
  // What is made is played, by the team or by the person.
  if (surface && getAction(`${surface}.place`) && (isRunning(card) || made))
    views.push({
      id: "play",
      title: tx("Play"),
      open: () => void showInPlace(id),
      covers: (input) => input.kind === surface,
    });
  const proposed = [...factory.decisions, ...(detail?.decisions ?? [])].some(
    (d) => d.task === id && d.state === "waiting" && d.diff !== null,
  );
  if (made)
    views.push({
      id: "changes",
      title: tx("Changes"),
      input: page("changes", { letter: card.candidate ?? detail?.candidates.at(-1)?.letter, against: null }),
      covers: shows("changes"),
    });
  else if (live || proposed)
    views.push({ id: "changes", title: tx("Changes"), input: page("changes"), covers: shows("changes") });
  views.push({ id: "history", title: tx("History"), input: page("history"), covers: shows("history", "links") });
  return views;
}

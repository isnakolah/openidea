/** What there is to look at of the Lead's work, in the agents' tab, and of one task, in its own. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard, TaskDetail } from "@/platform/ipc";
import { executeAction, getAction } from "@/platform/actions";
import type { AgentView, EditorInput } from "@/workbench/contributions";
import { BOARD, PLAN, tabInput } from "../board/tabs";
import { workViewTitle } from "../board/workViews";
import { DESIGN_KIND } from "../design/kind";
import { showInPlace } from "../task/surface";
import { TASK_KIND, taskInput, type TaskTab } from "../task/places";
import { openTaskSubView, subViewTitle, taskSubViews } from "../task/taskViews";
import { isRunning } from "./rows";

const BROWSER_KIND = "browser";

const of = (kind: string) => (input: EditorInput) => input.kind === kind;

/** `surface` is where the project's kind runs; the last view shows the product there. */
export function leadViews(surface: string | undefined): AgentView[] {
  const game = surface === "game" && getAction("game.place");
  const browser = surface !== "game" && getAction("browser.show");
  return [
    // Back goes to the view that was left there.
    { id: "board", title: workViewTitle(), input: tabInput(BOARD) },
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

export interface TaskFacts {
  factory: FactorySnapshot;
  card: TaskCard;
  detail: TaskDetail | undefined;
}

export function taskViews({ factory, card, detail }: TaskFacts): AgentView[] {
  const { id } = card;
  const views: AgentView[] = [
    {
      id: "overview",
      title: tx("Overview"),
      input: taskInput({ task: id, view: "place" }),
      covers: (input) => input.kind === TASK_KIND && (input.data as TaskTab).task === id,
    },
  ];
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
  for (const view of taskSubViews())
    views.push({ id: view.id, title: subViewTitle(view.id), open: () => void openTaskSubView(id, view.id) });
  return views;
}

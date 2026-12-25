/** Where following starts: the board with the menu of a card open, and the page of the task. */
import { executeAction } from "@/platform/actions";
import type { TaskCard } from "@/platform/ipc";
import { workScenes } from "../board";
import type { Scene, Scenes } from "../current";
import { tellSteps } from "../follow";
import { at, member } from "../people";
import { LATE_TREE } from "../task-files";

const LATE = 52;
const FRAMES = 60;

const builder = member("builder", 5, {
  task: LATE,
  state: "working",
  activity: "Edits OrderService.cs",
  sinceMs: at("14:21"),
  worktree: LATE_TREE,
  branch: "fix/CRT-733-refuse-late-orders",
});

/** #52 while its Builder is on it. */
const inWork = (card: TaskCard): TaskCard => ({
  ...card,
  state: "building",
  waitsIn: null,
  line: "Edits OrderService.cs",
  people: [builder.name],
  candidate: null,
  checksPassed: 0,
  pullRequest: null,
  update: null,
});

/** Opens the menu of a card, once the board has drawn it. */
function openMenu(task: number, left = FRAMES): void {
  const more = document.querySelector<HTMLElement>(`[data-card="${task}"] [aria-haspopup="menu"]`);
  if (more) more.click();
  else if (left > 0) requestAnimationFrame(() => openMenu(task, left - 1));
}

function start(name: "Main" | "LightBoard", then: () => unknown): Scene {
  const board = workScenes[name]!();
  const factory = board.factory!;
  const late = board.tasks![LATE]!;
  return {
    ...board,
    factory: {
      ...factory,
      cards: factory.cards.map((c) => (c.id === LATE ? inWork(c) : c)),
      members: [...factory.members, builder],
      decisions: factory.decisions.filter((d) => d.task !== LATE),
    },
    tasks: { ...board.tasks, [LATE]: { ...late, card: inWork(late.card), people: [builder], decisions: [] } },
    open: async () => {
      tellSteps({ [LATE]: 5 });
      await board.open?.();
      await then();
    },
  };
}

const onTask = () => executeAction("factory.task.open", { task: LATE });

export const followStartScenes: Scenes = {
  FollowStart: () => start("Main", () => openMenu(LATE)),
  FollowStartLight: () => start("LightBoard", () => openMenu(LATE)),
  FollowStartTask: () => start("Main", onTask),
  FollowStartTaskLight: () => start("LightBoard", onTask),
};

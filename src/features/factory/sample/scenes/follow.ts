/** The Follow tab: the whole team, and CRT-733 from its first look to the review. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Member, TaskCard, TaskDetail, WaitingStart } from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { hold, showStep, useFollow } from "../../follow/store";
import { setNow } from "../../shared/format";
import { workScenes } from "../board";
import { currentScene, type Scene, type Scenes } from "../current";
import { tellNext, tellSteps } from "../follow";
import { offer, OLDER_ONLY } from "../models";
import { at, busy, member } from "../people";
import { leadChange } from "../table";
import { LATE_TREE } from "../task-files";
import { delivery, say } from "../task-parts";

const NOW = "15:06";
const LATE = 52;
const REFUSED = "claude-opus-5-6";

const inTree = { worktree: LATE_TREE, branch: "fix/CRT-733-refuse-late-orders" };
const builder = member("builder", 5, { ...busy(LATE, "Edits OrderService.cs", "14:58"), ...inTree });
const committer = member("committer", null, { ...busy(LATE, "Sorts the changes", "15:04"), ...inTree });
const tester = member("tester", 2, { ...busy(LATE, "Opens localhost:5174/checkout", "15:04"), ...inTree });
const reviewer = member("reviewer", 1, { ...busy(LATE, "Reviews OrderService.cs", "15:05"), ...inTree });

interface Told {
  /** How many steps of CRT-733 are told. */
  steps?: number;
  /** How many of each story, in place of `steps`. */
  stories?: Parameters<typeof tellSteps>[0];
  /** Who has it. */
  by?: Member;
  card?: Partial<TaskCard>;
  detail?: Partial<TaskDetail>;
  factory?: (factory: FactorySnapshot) => Partial<FactorySnapshot>;
  follow?: { task: number } | { everyone: true };
  scene?: Partial<Scene>;
  /** Once the tab shows its first step. */
  then?: () => void;
}

const until = async (is: () => boolean) => {
  for (let i = 0; i < 100 && !is(); i++)
    // oxlint-disable-next-line no-await-in-loop -- waits for the sample's own answer
    await new Promise((done) => setTimeout(done, 20));
};

function scene(theme: "dark" | "light", told: Told = {}): Scene {
  const { steps = 5, by = builder, follow = { task: LATE }, then } = told;
  const board = workScenes.Main!();
  const late = board.tasks![LATE]!;
  const inWork = (card: TaskCard): TaskCard => ({
    ...card,
    state: "building",
    waitsIn: null,
    line: by.activity ?? "",
    people: [by.name],
    candidate: null,
    checksPassed: 0,
    pullRequest: null,
    update: null,
    ...told.card,
  });
  const factory: FactorySnapshot = {
    ...board.factory!,
    cards: board.factory!.cards.map((c) => (c.id === LATE ? inWork(c) : c)),
    members: [...board.factory!.members.filter((m) => m.name !== by.name), by],
    decisions: board.factory!.decisions.filter((d) => d.task !== LATE),
  };
  return {
    factory: { ...factory, ...told.factory?.(factory) },
    tasks: {
      ...board.tasks,
      [LATE]: { ...late, card: inWork(late.card), people: [by], decisions: [], ...told.detail },
    },
    [theme]: true,
    ...told.scene,
    answers: {
      // Who gets the words has them at once.
      act(action) {
        return this.act!(
          action.type === "post" && action.task !== null
            ? { type: "askInTask", task: action.task, text: action.text, about: null, proof: [] }
            : action,
        );
      },
      ...told.scene?.answers,
    },
    open: async () => {
      setNow(at(NOW));
      tellSteps(told.stories ?? { [LATE]: steps });
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      await executeAction("factory.follow.open", follow);
      if (!then) return;
      await until(() => useFollow.getState().shown !== null);
      then();
    },
  };
}

const everyone = { follow: { everyone: true } } satisfies Told;
const testing = { by: tester, card: { state: "testing", candidate: "A" } } satisfies Told;

const edit: Told = {
  detail: {
    changes: [
      leadChange("one-place", at("15:01"), "Left the page as it is", "Both would have to agree on the hours.", {
        task: LATE,
      }),
    ],
  },
};

/** The box is there once the tab was drawn. */
function openBox(left = 60): void {
  const button = document.querySelector<HTMLElement>("[data-follow-write]");
  if (button) button.click();
  else if (left > 0) requestAnimationFrame(() => openBox(left - 1));
}

const waiting = (kind: WaitingStart["kind"], task: number, who: string | null, since: string): WaitingStart => ({
  kind,
  task,
  member: who,
  what: null,
  reason: "memory",
  text: "Waits for memory: 4 GB of 4 GB are taken",
  sinceMs: at(since),
  id: `start-${task}`,
  state: "held",
});

const idle = (m: Member): Member => ({ ...m, state: "idle", task: null, activity: null, sinceMs: null });

const allowsOther: Partial<Scene> = {
  models: [offer(OLDER_ONLY)],
  answers: {
    async act(action) {
      const receipt = await this.act!(action);
      const now = currentScene();
      if (action.type === "setModel" && now?.factory)
        now.factory = {
          ...now.factory,
          modelTrouble: [],
          members: now.factory.members.map((m) => (m.name === action.member ? { ...m, state: "working" } : m)),
        };
      return receipt;
    },
  },
};

export const followScenes: Scenes = {
  FollowTeam: () => scene("dark", everyone),
  FollowTeamLight: () => scene("light", everyone),
  FollowEdit: () => scene("dark", edit),
  FollowEditLight: () => scene("light", edit),
  FollowRun: () => scene("dark", { steps: 2 }),
  FollowTests: () => scene("dark", { steps: 7 }),
  FollowBehind: () =>
    scene("dark", {
      steps: 4,
      then: () => {
        hold();
        for (let i = 0; i < 3; i++) tellNext(LATE);
      },
    }),
  FollowCommitter: () => scene("dark", { steps: 8, by: committer }),
  FollowTester: () => scene("light", { steps: 10, ...testing }),
  FollowTesterDark: () => scene("dark", { steps: 10, ...testing }),
  FollowReviewer: () =>
    scene("dark", { steps: 14, by: reviewer, card: { state: "review", candidate: "B", checksPassed: 3 } }),
  FollowAsks: () => scene("dark", { follow: { task: 50 } }),
  FollowHeld: () =>
    scene("dark", {
      by: { ...builder, state: "paused" },
      detail: {
        messages: [
          say("held-1", "You", "15:05", "@Builder-5 Keep the text for a closed shop in one place.", {
            task: LATE,
            deliveries: [delivery("Builder-5", "Builder-5", "queued", "15:05")],
          }),
        ],
      },
      then: () => openBox(),
    }),
  FollowAway: () =>
    scene("light", {
      steps: 13,
      ...testing,
      then: () => {
        showStep(4);
        useFollow.setState({ seen: 4, seenMs: at(NOW) - 25 * 60_000 });
      },
    }),
  FollowWaits: () =>
    scene("dark", {
      factory: ({ usage }) => ({
        usage: {
          ...usage,
          queue: [
            waiting("check", 45, "Tester-1", "15:01"),
            waiting("build", 44, "Builder-3", "15:02"),
            waiting("check", LATE, builder.name, "15:04"),
          ],
        },
      }),
    }),
  FollowFailed: () =>
    scene("dark", {
      steps: 3,
      by: { ...builder, state: "notAnswering", model: REFUSED },
      factory: () => ({
        modelTrouble: [{ role: "builder", model: REFUSED, instead: null, sinceMs: at("15:05") }],
      }),
      scene: allowsOther,
    }),
  FollowNobody: () =>
    scene("light", {
      ...everyone,
      stories: { 52: 0, 50: 0, 49: 0, 48: 0, 45: 0, 44: 0, 43: 0, lead: 0 },
      factory: ({ cards, members }) => ({
        cards: cards.filter((c) => c.state === "planned" || c.state === "done"),
        members: members.filter((m) => m !== builder).map(idle),
        decisions: [],
      }),
    }),
  FollowNarrow: () => ({ ...scene("dark", { ...edit, steps: 7 }), width: 900 }),
};

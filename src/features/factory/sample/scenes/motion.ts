/**
 * What moves in the latest design, each scene where the person presses next: `/?factory=MotionStory` and
 * `/?factory=MotionBoard` go on by themselves once "Add It" was pressed.
 */
import type { Message, TaskComment, TaskDetail } from "@/platform/ipc";
import { reducedMotion } from "@/platform/motion";
import { showWait } from "../../board/waits";
import { openBox } from "../../place/context";
import { setNow } from "../../shared/format";
import { loadTask, refreshFactory, useFactory } from "../../store";
import { setActivity } from "../../task/activityState";
import { opensAt } from "../activity";
import { THIRD } from "../changes";
import { currentScene, type Scene, type Scenes } from "../current";
import { besideLead } from "../lead";
import { at } from "../people";
import { jiraAnswers, lateAt, lateTicketAt, TASK, TIMES, type Moment } from "../story";
import { delivery, say } from "../task-parts";
import { serveFiles } from "./changes";
import { boardScene, chatScene, lateScene } from "./onePage";

/** How long each step of the story stands. */
const STEP_MS = 900;
const STEPS: readonly Moment[] = ["tested", "approved", "merged", "moved"];

/** What the person wrote meanwhile stays; the story knows only its own. */
const withOwn = <T extends { id: string }>(next: readonly T[], was: readonly T[]): T[] => [
  ...next,
  ...was.filter((one) => !next.some((n) => n.id === one.id)),
];

const messagesOf = (next: TaskDetail, was: TaskDetail): Message[] =>
  withOwn(next.messages, was.messages).sort((a, b) => a.atMs - b.atMs);

const commentsOf = (next: TaskDetail, was: TaskDetail): TaskComment[] => {
  const before = was.comments ?? [];
  return withOwn(next.comments ?? [], before).map((c) => ({
    ...c,
    replies: withOwn(c.replies, before.find((b) => b.id === c.id)?.replies ?? []),
  }));
};

/** Puts #52 where the story has it at `moment`, in its place on the board. */
function goTo(scene: Scene, moment: Moment): void {
  const { factory, tasks } = scene;
  const was = tasks?.[TASK];
  if (!factory || !was) return;
  setNow(at(TIMES[moment]));
  const revision = factory.revision + 1;
  const next = lateAt(moment);
  const card = { ...next.card, revision };
  scene.tasks = {
    ...tasks,
    [TASK]: { ...next, card, messages: messagesOf(next, was), comments: commentsOf(next, was) },
  };
  scene.factory = {
    ...factory,
    revision,
    cards: factory.cards.map((c) => (c.id === TASK ? { ...card, order: c.order } : c)),
  };
  scene.tickets = { ...scene.tickets, "CRT-733": lateTicketAt(moment) };
  if (STEPS.includes(moment)) serveFiles(THIRD);
}

/** One step after the other, until another scene is shown. */
async function goOn(scene: Scene): Promise<void> {
  for (const moment of STEPS) {
    // oxlint-disable-next-line no-await-in-loop -- one step at a time is the story
    await new Promise((next) => setTimeout(next, reducedMotion() ? 0 : STEP_MS));
    if (currentScene() !== scene) return;
    goTo(scene, moment);
    // oxlint-disable-next-line no-await-in-loop -- as above
    await refreshFactory();
    // oxlint-disable-next-line no-await-in-loop -- as above
    if (useFactory.getState().details.has(TASK)) await loadTask(TASK);
  }
}

/** The answer of the design starts the story; every other action is the sample's own. */
const storyAnswers: NonNullable<Scene["answers"]> = {
  ...jiraAnswers,
  async act(action) {
    const isStart = action.type === "decide" && action.decision === opensAt.id && action.option === "add";
    if (isStart) setNow(at(TIMES.answered));
    const receipt = await this.act!(action);
    const scene = currentScene();
    if (isStart && scene) {
      goTo(scene, "answered");
      void goOn(scene);
    }
    return receipt;
  },
};

/** The question of the story is the open one in the Lead's window. */
const openQuestion = () => {
  const project = currentScene()?.factory?.projectId;
  if (project) showWait(project, opensAt.id);
};

const LEFT_BEFORE_FRIDAY = "What is left before Friday?";
const FOUR_LEFT =
  "Four things: #43 needs your go-ahead, #50 needs your permission, CRT-733 waits for one answer, and #49 is still being built. The rest can wait until next week.";

/** Changes the Lead's conversation as it is in `scene`, at a new revision. */
function putTalk(scene: Scene, change: (talk: Message[]) => Message[]): void {
  const { factory } = scene;
  if (factory) scene.factory = { ...factory, revision: factory.revision + 1, leadTalk: change(factory.leadTalk) };
}

const withDelivery = (id: string, of: Message["deliveries"]) => (talk: Message[]) =>
  talk.map((m) => (m.id === id ? { ...m, deliveries: of } : m));

/** The Lead reads what is asked in its box, writes for a moment and answers. */
const leadAnswers: NonNullable<Scene["answers"]> = {
  ...jiraAnswers,
  async act(action) {
    const receipt = await this.act!(action);
    const scene = currentScene();
    const asked = scene?.factory?.leadTalk.at(-1)?.id;
    if (action.type !== "askLead" || !scene || !asked) return receipt;
    const answer = `${asked}:answer`;
    putTalk(scene, withDelivery(asked, [delivery("Lead", "Lead", "pickedUp", TIMES.review)]));
    setTimeout(
      () => {
        if (currentScene() !== scene) return;
        putTalk(scene, (talk) => [
          ...withDelivery(asked, [delivery("Lead", "Lead", "answered", TIMES.review, { answer })])(talk),
          say(answer, "Lead", TIMES.review, FOUR_LEFT, { task: null, kind: "told", replyTo: asked }),
        ]);
        void refreshFactory();
      },
      reducedMotion() ? 0 : STEP_MS,
    );
    return receipt;
  },
};

const scenes: Scenes = {
  MotionAsk: () => boardScene({ answers: leadAnswers }, () => openBox(LEFT_BEFORE_FRIDAY)),
  MotionChat: chatScene,
  MotionAttach: () => lateScene("review", {}, () => setActivity(TASK, { tab: "comments" })),
  MotionStory: () => lateScene("review", { over: { answers: storyAnswers } }, openQuestion),
  MotionBoard: () => boardScene({ answers: storyAnswers }, openQuestion),
  MotionHand: () => boardScene(),
  MotionTicket: () => lateScene("review"),
  MotionLead: () => boardScene({ dark: false, light: true }),
};

export const motionScenes: Scenes = besideLead(scenes, Object.keys(scenes));

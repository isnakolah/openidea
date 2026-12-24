/**
 * One page for a task and its ticket, as the latest design has it: `/?factory=Task` and the others with its
 * chat, its ticket, its comments and its history, the pages of two tickets nobody handed over, the board, and
 * what the status bar tells.
 */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type {
  JiraDossier,
  LeadChange,
  Member,
  Message,
  TaskCard,
  TaskDetail,
  TicketNotes,
  TicketWork,
} from "@/platform/ipc";
import { reducedMotion } from "@/platform/motion";
import { AGENTS_WINDOW, notifications, toolWindowService, useWebRunConfigs } from "@/workbench/contributions";
import { frontNews, problemKey } from "@/workbench/newsModel";
import { useNotifications } from "@/workbench/notificationStore";
import { NO_FILTER } from "../../board/model";
import { setView } from "../../board/view";
import { factoryClient } from "../../client";
import { setNow } from "../../shared/format";
import { setColumnWidths } from "../../shared/tableColumns";
import { act, loadTask, setDraft } from "../../store";
import { attach, boxPlace, setActivity } from "../../task/activityState";
import { showExchange } from "../../task/exchange";
import { openOverviewForm } from "../../task/overviewState";
import { fromIda } from "../activity";
import { FIRST, orderPatches, THIRD } from "../changes";
import { currentScene, type Scene, type Scenes } from "../current";
import { besideLead } from "../lead";
import { inUse } from "../limits";
import { at, builder1, member, tester1 } from "../people";
import { press } from "../press";
import {
  ASKED,
  boardWith,
  flowRunsAt,
  jiraAnswers,
  lateAt,
  lateTexts,
  lateTicketAt,
  otherTickets,
  PLAIN,
  QUESTION,
  TASK,
  TIMES,
  withAnswer,
  withQuestion,
  type Moment,
} from "../story";
import { leadChange } from "../table";
import { treeOf } from "../task-files";
import { checksOf, delivery, detailOf, say } from "../task-parts";
import { putSessions, type SampleSession } from "../task-sessions";
import { cancelHanded, CANCEL_CRITERIA } from "../ticket";
import { aside53, alreadyTold, memoryAtLimit } from "../told";
import { serveFiles } from "./changes";
import { at52, BUILDS, page, serveUnfinished, TESTS, waitingList, written, type Page } from "./taskPage";

const COMMITTER = member("committer", null);
/** The page of the task, for `press`. */
const ON_PAGE = "[data-factory-task]";

const lit = (light: boolean): Partial<Scene> => ({ dark: !light, light });

/** Who is with the task at that moment, and what they did. */
const WITH: Partial<Record<Moment, { member: Member; did: Page["did"] }>> = {
  building: { member: at52(builder1, "14:06"), did: { since: "14:06", steps: BUILDS } },
  failed: { member: at52(tester1, "14:32"), did: { since: "14:32", steps: TESTS } },
};

const serve: Record<Moment, () => void> = {
  building: serveUnfinished,
  failed: () => serveFiles(FIRST),
  review: serveFiles,
  answered: serveFiles,
  tested: () => serveFiles(THIRD),
  approved: () => serveFiles(THIRD),
  merged: () => serveFiles(THIRD),
  moved: () => serveFiles(THIRD),
};

interface Shown {
  /** #52 with something more than it has at that moment. */
  detail?: TaskDetail;
  light?: boolean;
  over?: Partial<Scene>;
}

/** The page of #52 at `moment`; `then` once it is open. */
export function lateScene(
  moment: Moment,
  { detail = lateAt(moment), light = false, over }: Shown = {},
  then?: () => unknown,
): Scene {
  const scene = page({
    time: TIMES[moment],
    detail,
    ...WITH[moment],
    tickets: { "CRT-733": lateTicketAt(moment), ...otherTickets() },
    flowRuns: flowRunsAt(moment),
  });
  const factory = scene.factory!;
  return {
    ...scene,
    ...lit(light),
    factory: { ...factory, members: [...factory.members, COMMITTER] },
    texts: { ...orderPatches, ...lateTexts, ...(moment === "building" && { "52:work": written }) },
    answers: jiraAnswers,
    ...over,
    open: async () => {
      serve[moment]();
      await scene.open!();
      toolWindowService().show(AGENTS_WINDOW, false);
      await then?.();
    },
  };
}

/** The box writes to the team about Ida Holm's comment, with the question in it. */
function writeQuestion() {
  attach(TASK, { place: "comment", of: fromIda.id, who: fromIda.author, text: fromIda.text, source: "jira" });
  setActivity(TASK, { to: "team" });
  setDraft(boxPlace(TASK), QUESTION);
}

/** How long the Lead writes; no time at all where nothing may move. */
const writingMs = () => (reducedMotion() ? 0 : 900);

/** The question of the design gets the Lead's whole answer, with its plan and a reply for Ida Holm. */
const chatAnswers: NonNullable<Scene["answers"]> = {
  ...jiraAnswers,
  async act(action) {
    const receipt = await this.act!(action);
    const scene = currentScene();
    const asked = receipt.message;
    if (scene && asked && action.type === "askInTask" && action.text.trim() === QUESTION)
      setTimeout(() => {
        const now = scene.tasks?.[TASK];
        if (!now || currentScene() !== scene) return;
        scene.tasks![TASK] = withAnswer(now, asked);
        void loadTask(TASK);
      }, writingMs());
    return receipt;
  },
};
const OTHER_ANSWER = "It is on the list of this task. I tell you here when something changes.";

/** The box holds a question that is not sent yet; the Lead answers it, and what is written after it. */
export const chatScene = (): Scene =>
  lateScene(
    "review",
    { over: { answers: chatAnswers, replies: ({ text }) => (text.trim() === QUESTION ? null : OTHER_ANSWER) } },
    writeQuestion,
  );

const readTicket = () => press(`${ON_PAGE} section`, "Read the Whole Ticket");

const inPlainWords = (): TaskDetail => {
  const of = lateAt("review");
  const asked = "late:reword";
  const answer = `${asked}:answer`;
  return {
    ...of,
    messages: [
      ...of.messages,
      {
        ...say(asked, "You", "15:06", "Plainer words, this goes to the business.", {
          deliveries: [delivery("Lead", "Lead", "answered", "15:06", { answer })],
        }),
        task: TASK,
        about: {
          label: "The overview",
          task: TASK,
          ticket: null,
          file: null,
          quote: null,
          place: "overview",
          of: null,
        },
      },
      {
        ...say(answer, "Lead", "15:07", "Reworded. The facts are the same, and the old wording is one click away.", {
          replyTo: asked,
        }),
        task: TASK,
      },
    ],
    overview: { ...of.overview!, asked: [asked] },
  };
};

/** The other wording is written through the sample, which then has the one before it for Undo. */
function reworded(): Scene {
  const detail = inPlainWords();
  const scene = lateScene("review", { detail }, () => openOverviewForm(TASK));
  return {
    ...scene,
    open: async () => {
      setNow(at(TIMES.review));
      await factoryClient().act({ type: "overviewWrite", task: TASK, lines: PLAIN });
      const tasks = currentScene()?.tasks;
      const now = tasks?.[TASK];
      if (now?.overview) tasks![TASK] = { ...now, overview: { ...now.overview, tone: "plainer", reworded: true } };
      await scene.open!();
    },
  };
}

// ---------------------------------------------------------------------------
// What was decided for the task

const BRANCH = "feature/CRT-733-refuse-orders-after-closing-time";
const OTHER_BRANCH = "feature/CRT-733-opening-hours-on-the-shop-page";
const NOTED = "decided-noted";

/** A decision with the message that tells it. */
const decided = (
  id: string,
  by: "Lead" | "Factory",
  time: string,
  what: string,
  why: string,
  over: Partial<LeadChange> = {},
): { change: LeadChange; told: Message } => ({
  change: leadChange(id, at(time), what, why, { task: TASK, ...over }),
  told: { ...say(`${id}:told`, by, time, what, { kind: "change", change: id }), task: TASK },
});

const DECIDED = [
  decided(
    "decided-branch",
    "Factory",
    "14:07",
    `Linked CRT-733 to the branch \`${BRANCH}\` (its name has the key)`,
    `Ida Holm · ${BRANCH}`,
  ),
  decided(
    "decided-model",
    "Lead",
    "14:12",
    "Builder-1 uses claude-opus-5",
    "The hours cross midnight for two shops, which needs more thought.",
    {
      before: "claude-sonnet-5, medium",
      after: "claude-opus-5, high",
    },
  ),
  decided(
    "decided-talk",
    "Factory",
    "14:14",
    "Linked CRT-733 to the conversation “Opening hours, first look” (its branch names it)",
    "Claude Code · Opening hours, first look",
  ),
  decided(
    "decided-commits",
    "Factory",
    "14:15",
    "Linked CRT-733 to 2 commits (their messages name it)",
    "Ida Holm · Read the hours of a shop",
  ),
  decided(
    "decided-check",
    "Lead",
    "14:18",
    "Added a check to #52: An order at 21:59 is still accepted",
    "The minute before closing is easy to get wrong.",
  ),
  decided("decided-goal", "Lead", "14:20", "Changed #52: goal", "Ida Holm named the shops in the ticket.", {
    before: "Refuse late orders.",
    after: "Refuse late orders in every shop that has hours.",
  }),
  decided("decided-hand", "Lead", "14:22", "Builder-1 goes on with #52", "It knows the code."),
  decided(
    NOTED,
    "Factory",
    "14:33",
    `Linked CRT-733 to the branch \`${OTHER_BRANCH}\` (its name has the key)`,
    `Noor Bakr · ${OTHER_BRANCH}`,
  ),
];

/** Decisions of every sort: a few alone, one taken back, and six in a row that are counted. */
function decisionsScene(light: boolean): Scene {
  const of = lateAt("review");
  const step: LeadChange = leadChange(
    "decided-step",
    at("14:06"),
    "Moved CRT-733 from To Do to In Progress in Jira",
    "Work on it began.",
    {
      task: TASK,
      ticket: { key: "CRT-733", from: "To Do", to: "In Progress" },
    },
  );
  const began = {
    ...say("decided:began", "Builder-1", "14:10", "I read where an order is placed and start there."),
    task: TASK,
  };
  const detail: TaskDetail = {
    ...of,
    messages: [...of.messages, began, ...DECIDED.map((d) => d.told)].sort((a, b) => a.atMs - b.atMs),
    changes: [...of.changes, step, ...DECIDED.map((d) => d.change)],
    ticketMoves: of.ticketMoves?.map((m) => (m.to === "In Progress" ? { ...m, by: "lead" as const } : m)),
  };
  const scene = lateScene("review", { detail, light });
  const work = [
    found("branch", BRANCH, BRANCH, { branch: BRANCH, change: "decided-branch" }),
    found("branch", OTHER_BRANCH, OTHER_BRANCH, { branch: OTHER_BRANCH, who: "Noor Bakr", change: NOTED }),
  ];
  return {
    ...scene,
    factory: { ...scene.factory!, tickets: [notes("CRT-733", work)] },
    open: async () => {
      setNow(at(TIMES.review));
      // Taken back through the sample, which can then link it again.
      await factoryClient().act({ type: "undoChange", change: NOTED });
      await scene.open!();
    },
  };
}

const OWN_REPLY = "late:own-reply";

/** The person's own reply stands under Ida Holm's comment in Jira. */
const repliedInJira = (): TaskDetail => {
  const of = lateAt("review");
  const reply = {
    id: OWN_REPLY,
    author: "You",
    role: null,
    atMs: at("15:07"),
    text: "Good idea. It is being added, more today.",
    own: true,
  };
  return {
    ...of,
    comments: of.comments?.map((c) => (c.id === fromIda.id ? { ...c, replies: [...c.replies, reply] } : c)),
  };
};

const postedInJira = () =>
  notifications().notify({
    level: "info",
    tone: "ok",
    title: tx("Posted in Jira as you."),
    system: false,
    actions: [
      {
        label: "Undo",
        undo: true,
        run: () => void act({ type: "commentDelete", task: TASK, comment: fromIda.id, reply: OWN_REPLY }),
      },
    ],
  });

// ---------------------------------------------------------------------------
// Tickets the team does not have

/** CRT-820 and CRT-806 on the board of the design. */
const CANCEL_CARD = 60;
const REPORT_CARD = 62;
const REPORT_BRANCH = "feature/CRT-806-refund-report";
const REPORT_PULL = "https://dev.azure.com/example/project/_git/orders/pullrequest/8812";

const found = (kind: TicketWork["kind"], target: string, title: string, over: Partial<TicketWork>): TicketWork => ({
  kind,
  id: `${kind}:${target}`,
  target,
  title,
  who: "Ida Holm",
  provider: null,
  outside: false,
  branch: REPORT_BRANCH,
  worktree: null,
  url: null,
  state: null,
  count: 1,
  atMs: at("15:20", -1),
  why: "its name has the key",
  change: `found-${kind}`,
  ...over,
});

const notes = (key: string, work: TicketWork[]): TicketNotes => ({
  key,
  draft: null,
  draftingMs: null,
  touches: null,
  lookingMs: null,
  work,
});

/** What was found of the two tickets by itself, and is linked to them. */
const foundWork = (): TicketNotes[] => [
  notes("CRT-820", [
    found("conversation", "cancel-first-look", "Cancel an order, first look", {
      who: "Claude Code",
      provider: "claude",
      outside: true,
      branch: null,
      why: "you named CRT-820 in it",
    }),
  ]),
  notes("CRT-806", [
    found("conversation", "refund-columns", "Which columns the shops need", {
      who: "Claude Code",
      provider: "claude",
      state: "resting",
      atMs: at("14:30", -1),
      why: "its branch names it",
    }),
    found("conversation", "refund-sums", "Sum refunds per shop", {
      who: "Claude Code",
      provider: "claude",
      state: "resting",
      atMs: at("15:10", -1),
      why: "its branch names it",
    }),
    found("branch", REPORT_BRANCH, REPORT_BRANCH, {}),
    found("commits", "7d20c4e", "Sum refunds per shop and day", { count: 4, why: "their messages name CRT-806" }),
    found("pullRequest", "8812", "Refund report for shops", {
      url: REPORT_PULL,
      state: "draft",
      why: "its branch names it",
    }),
    found("pullRequest", "8655", "[CRT-806] Keep the reason of a refund", {
      url: REPORT_PULL.replace("8812", "8655"),
      state: "merged",
      branch: "feature/CRT-806-reasons",
      atMs: at("09:45", -5),
      why: "its branch names it",
    }),
  ]),
];

/** What the rows of the conversations lead to. */
export const TALKS: SampleSession[] = [
  {
    name: "Claude Code",
    id: "refund-columns",
    title: "Which columns the shops need",
    branch: REPORT_BRANCH,
    since: "14:10",
    own: true,
    steps: [
      { title: "The shops use five columns: day, order, reason, amount and who asked", command: "rg -n refund docs" },
    ],
  },
  {
    name: "Claude Code",
    id: "refund-sums",
    title: "Sum refunds per shop",
    branch: REPORT_BRANCH,
    since: "14:40",
    own: true,
    steps: [{ title: "Refunds are summed per shop and day now", command: "dotnet test --filter RefundReport" }],
  },
];

/** The board with both tickets read, and CRT-820 ready to be handed over. */
function withTickets(): Pick<Scene, "factory" | "tasks" | "tickets" | "handed" | "answers"> {
  const late = lateAt("review");
  const factory = boardWith(late, { tickets: foundWork() });
  const cardOf = (id: number): TaskCard => factory.cards.find((c) => c.id === id)!;
  const tickets: Record<string, JiraDossier> = { "CRT-733": lateTicketAt("review"), ...otherTickets() };
  return {
    factory,
    tasks: {
      [TASK]: late,
      [CANCEL_CARD]: detailOf(cardOf(CANCEL_CARD), { checks: checksOf(CANCEL_CRITERIA) }),
      [REPORT_CARD]: detailOf(cardOf(REPORT_CARD)),
    },
    tickets,
    handed: { [CANCEL_CARD]: () => cancelHanded(CANCEL_CARD) },
    answers: jiraAnswers,
  };
}

const ticketScene = (key: string, over: Partial<Scene> = {}, then?: () => unknown): Scene => ({
  ...withTickets(),
  dark: true,
  ...over,
  open: async () => {
    setNow(at(TIMES.review));
    await putSessions(TALKS);
    await executeAction("factory.board.open");
    await executeAction("factory.ticket.open", { key });
    toolWindowService().show(AGENTS_WINDOW, false);
    await then?.();
  },
});

/** The page of a ticket the person has just stopped following. */
const unfollowed = (light: boolean): Scene =>
  ticketScene("CRT-806", lit(light), () => press("[data-ticket]", "Stop Following"));

/** The question is answered, and the Lead has not written anew yet: the page says the state from its record. */
const justAnswered = (light: boolean): Scene =>
  lateScene("review", { light }, async () => {
    const asked = currentScene()?.tasks?.[TASK]?.decisions[0];
    if (!asked) return;
    await act({ type: "decide", decision: asked.id, revision: asked.revision, option: "add", note: null });
    await loadTask(TASK);
  });

/** All that was done for CRT-806 before anybody opened it here, with what is counted on one day open. */
function workScene(light: boolean): Scene {
  const scene = ticketScene("CRT-806");
  return {
    ...scene,
    ...lit(light),
    open: async () => {
      await scene.open!();
      await press("[data-ticket] li", "6 changes");
    },
  };
}

// ---------------------------------------------------------------------------
// The board, and the status bar

/** The board of the design, with what its cards open to; `then` once it is there. */
export function boardScene(over: Partial<Scene> = {}, then?: () => unknown): Scene {
  const scene: Scene = {
    ...withTickets(),
    beside: { 49: () => waitingList({}) },
    texts: { ...orderPatches, ...lateTexts },
    flowRuns: flowRunsAt("review"),
    dark: true,
    ...over,
  };
  return {
    ...scene,
    open: async () => {
      setNow(at(TIMES.review));
      serveFiles();
      setView(scene.factory!.projectId, {
        view: "board",
        filter: NO_FILTER,
        searching: false,
        doneOpen: false,
        adding: false,
      });
      await executeAction("factory.board.open");
      toolWindowService().show(AGENTS_WINDOW, false);
      await then?.();
    },
  };
}

const told = (title: string) => notifications().notify({ level: "info", title, sticky: true, system: false });

/** The board at the memory limit: the warning stands before what only informs. */
const warned = (light: boolean): Scene => {
  const { factory } = withTickets();
  return boardScene({ ...lit(light), factory: { ...factory!, ...inUse(factory!, true) } }, () => {
    told("CRT-741 was raised to High.");
    told("Ida Holm commented on CRT-733.");
    memoryAtLimit();
  });
};

const WAITING = 49;
const inQueue = (name: string, line: number, message: string) => ({
  path: `${treeOf("task-49")}/src/Waiting/${name}`,
  line: line - 1,
  col: 0,
  message,
  level: "error" as const,
});
const NO_FIRST = inQueue("WaitingList.cs", 31, "'Queue' has no member 'First'");
const NO_GUEST = inQueue(
  "WaitingListController.cs",
  18,
  "Cannot convert 'Guest' to 'GuestId' in the call that seats the next guest when a table frees up",
);

/** The page of #49, whose build failed. */
function failedBuild(alone: boolean): Scene {
  const detail = waitingList({});
  const { factory: at49, ...scene } = page({ time: TIMES.review, detail });
  const factory = { ...at49!, members: [...at49!.members, COMMITTER] };
  return {
    ...scene,
    factory,
    ...(alone && { width: 1000 }),
    open: async () => {
      if (alone) alreadyTold(currentScene()?.factory ?? factory);
      await scene.open!();
      if (alone) toolWindowService().hide(AGENTS_WINDOW);
      else {
        toolWindowService().show(AGENTS_WINDOW, false);
        memoryAtLimit();
      }
      notifications().notify({
        level: "error",
        key: `build.task-${WAITING}`,
        group: "run",
        title: tx("Build failed"),
        system: false,
        problems: alone ? [NO_FIRST, NO_GUEST] : [NO_FIRST],
      });
      // The second of the two is the one that is read.
      const newest = useNotifications.getState().items[0];
      if (alone && newest) frontNews(problemKey(newest.id, 1));
    },
  };
}

const scenes: Scenes = {
  Task: () => lateScene("review"),
  TaskReword: reworded,
  TaskChat: chatScene,
  TaskChatWriting: () =>
    lateScene("review", { detail: withQuestion(lateAt("review")) }, () => showExchange(TASK, ASKED)),
  TaskChatAnswer: () =>
    lateScene("review", { detail: withAnswer(withQuestion(lateAt("review"))) }, () => showExchange(TASK, ASKED)),
  TaskChatJira: () => lateScene("review", { detail: repliedInJira(), light: true }, postedInJira),
  TaskTicket: () => lateScene("review", {}, readTicket),
  TaskTable: () =>
    lateScene("review", {}, async () => {
      setColumnWidths("CRT-733.3:wide", [190, 80, 100, 90, 130, 520]);
      await readTicket();
      await press(`${ON_PAGE} section`, "Expand the Table");
    }),
  TaskComment: () =>
    lateScene("review", {}, async () => {
      setActivity(TASK, { tab: "comments", oldestFirst: true });
      await press(`${ON_PAGE} [data-type=comment]`, "Show All");
    }),
  TaskHistory: () => lateScene("review", {}, () => setActivity(TASK, { tab: "history" })),
  TaskHistoryJira: () => lateScene("review", {}, () => setActivity(TASK, { tab: "history", kinds: new Set(["jira"]) })),
  TaskDecisions: () => decisionsScene(false),
  TaskDecisionsLight: () => decisionsScene(true),
  TaskLight: () => lateScene("review", { light: true }, readTicket),
  TaskNarrow: () => lateScene("review", { over: { width: 900 } }),
  TaskNarrowDetails: () => lateScene("review", { over: { width: 900 } }, () => press(ON_PAGE, "Details")),
  TaskFailedNarrow: () => lateScene("failed", { over: { width: 1100 } }),
  TaskAnswered: () => justAnswered(false),
  TaskAnsweredLight: () => justAnswered(true),
  TicketNarrow: () => ticketScene("CRT-820", { ...lit(true), width: 900 }),
  TicketUnfollowed: () => unfollowed(false),
  TicketUnfollowedLight: () => unfollowed(true),
  TicketNew: () => ticketScene("CRT-820"),
  TicketFollowed: () => ticketScene("CRT-806"),
  TicketWork: () => workScene(false),
  TicketWorkLight: () => workScene(true),
  TaskBuilding: () => lateScene("building"),
  TaskFailed: () => lateScene("failed"),
  TaskDone: () =>
    lateScene("moved", { light: true }, () => {
      // The app of the main checkout, which holds the merged work, can be started.
      useWebRunConfigs.setState({
        configs: [{ id: "npm:dev", name: "dev", url: "http://localhost:5174/", running: false }],
      });
    }),
  FactoryBoard: () => boardScene(),
  Notice: () => boardScene({}, aside53),
  NoticeWarn: () => warned(false),
  NoticeError: () => failedBuild(false),
  NoticeLight: () => warned(true),
  NoticeNarrow: () => failedBuild(true),
};

export const onePageScenes: Scenes = besideLead(scenes, Object.keys(scenes));

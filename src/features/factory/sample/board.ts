/** The Work tab in the states of its design: a restaurant's ordering app. All of it is made up. */
import { executeAction } from "@/platform/actions";
import type {
  CardUpdate,
  FactorySnapshot,
  Member,
  Mirror,
  OutsideReading,
  PullRequest,
  Source,
  TaskCard,
  TaskState,
} from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { NO_FILTER } from "../board/model";
import { setView, type BoardView } from "../board/view";
import { setNow } from "../shared/format";
import { at, busy, lead, member } from "./people";
import type { Scene, Scenes } from "./scene";
import { card, columns, decision, landed, message, tableForTwo } from "./table";

const PROJECT = "orders";
const NOW = "15:06";

const update = (
  source: CardUpdate["source"],
  kind: CardUpdate["kind"],
  who: string | null,
  text: string,
  atMs: number,
): CardUpdate => ({ source, kind, who, text, atMs });

const pullRequest = (id: number, title: string, source: string, over: Partial<PullRequest> = {}): PullRequest => ({
  provider: "azureDevOps",
  id,
  url: `https://dev.azure.com/example/project/_git/orders/pullrequest/${id}`,
  title,
  source,
  target: "main",
  state: "open",
  approvals: 0,
  rejections: 0,
  checks: "build passed",
  threads: 0,
  candidate: "A",
  pushed: "4f1c2ab",
  mergeCommit: null,
  openedMs: at("14:20"),
  checkedMs: at("15:05"),
  ...over,
});

/** A ticket in Jira that nobody handed to the team. */
function ticket(
  id: number,
  title: string,
  state: TaskState,
  mirror: Partial<Mirror> & { key: string },
  over: Partial<TaskCard>,
): TaskCard {
  const whole: Mirror = {
    kind: "assigned",
    status: "To Do",
    category: "new",
    issueType: "Story",
    assignee: "Dana",
    updated: "2026-12-22T13:06:00.000+0000",
    pullRequests: [],
    gone: false,
    ...mirror,
  };
  return card(id, {
    title,
    state,
    line: `${whole.status} in Jira`,
    priority: "normal",
    external: {
      provider: "Jira",
      label: whole.key,
      url: `https://jira.example.org/browse/${whole.key}`,
      state: whole.status,
      pending: null,
    },
    mirror: whole,
    ...over,
  });
}

const source = (id: string, title: string, over: Partial<Source> = {}): Source => ({
  id,
  title,
  detail: "",
  state: "done",
  read: 31,
  total: 31,
  lastMs: at("15:05"),
  changes: [],
  ...over,
});

const questions = [
  decision("d50", "Allow a change to a payment rule?", at("15:04"), {
    task: 50,
    kind: "protected",
    why: "A deposit is held when the table is booked, not when the guest arrives. Payment rules are yours to decide.",
    recommendation: "Allow it for #50 only.",
    options: [
      { id: "allow", label: "Allow for #50 Only", detail: null, recommended: true },
      { id: "decline", label: "Decline", detail: null, recommended: false },
    ],
    blocks: [50],
  }),
  decision("d52", "Add opensAt to the refusal?", at("15:02"), {
    task: 52,
    kind: "choice",
    why: "Ida Holm asked in Jira for the next opening time. That adds a field to the response of POST /orders, and changes to the API are yours to decide.",
    options: [
      { id: "add", label: "Add It", detail: null, recommended: true },
      { id: "keepAsItIs", label: "Keep As Is", detail: null, recommended: false },
    ],
    blocks: [52],
  }),
  decision("d43", "Open its pull request?", at("14:57"), {
    task: 43,
    kind: "pullRequest",
    why: "Four of four checks pass. The pull request would go to the booking team.",
    options: [
      { id: "open", label: "Open Pull Request", detail: null, recommended: true },
      { id: "stop", label: "Not Yet", detail: null, recommended: false },
    ],
    blocks: [43],
  }),
];

const atWork = (role: "builder" | "tester" | "reviewer", number: number, task: number, doing: string, since: string) =>
  member(role, number, {
    ...busy(task, doing, since),
    worktree: `/dev/orders.worktrees/${task}`,
    branch: `factory/${task}`,
  });

const members: Member[] = [
  lead,
  atWork("builder", 1, 49, "Writing the queue rules", "14:48"),
  member("builder", 2, { task: 50, state: "waiting" }),
  atWork("builder", 3, 44, "Letting the floor plan zoom", "15:02"),
  atWork("builder", 4, 48, "Fixing 2 review comments", "14:54"),
  atWork("tester", 1, 45, "Loading it on a slow connection", "14:35"),
  member("reviewer", 1),
];

const done = (id: number, title: string, version: number, pr: number, whenMs: number, over: Partial<TaskCard> = {}) =>
  landed(id, version, null, whenMs, {
    title,
    priority: "normal",
    people: [],
    pullRequest: pullRequest(pr, title, `feature/${id}`, { state: "merged", mergeCommit: "8c1f0aa" }),
    ...over,
  });

const cards: TaskCard[] = [
  card(53, {
    title: "Staff view of the day",
    line: "Starts when a Builder is free",
    size: "medium",
    priority: "normal",
    checksTotal: 3,
    next: true,
  }),
  card(47, {
    title: "Email confirmation",
    line: "After #52",
    size: "small",
    checksTotal: 3,
    ticket: "CRT-719",
    order: 1,
    after: [52],
  }),
  card(50, {
    title: "Card deposits",
    state: "needsYou",
    line: "Waits for you before it touches payments",
    priority: "normal",
    people: ["Builder-2"],
    checksTotal: 4,
    checksPassed: 2,
    sinceMs: at("15:04"),
  }),
  card(49, {
    title: "Waiting list",
    state: "building",
    line: "Writing the queue rules",
    people: ["Builder-1"],
    checksTotal: 4,
    checksPassed: 1,
    sinceMs: at("14:48"),
  }),
  card(45, {
    title: "Photo menu",
    state: "testing",
    line: "Loading it on a slow connection",
    size: "medium",
    priority: "high",
    people: ["Tester-1"],
    checksTotal: 5,
    checksPassed: 3,
    ticket: "CRT-741",
    candidate: "A",
    sinceMs: at("14:35"),
  }),
  card(44, {
    title: "Zoom on phones",
    state: "testing",
    line: "1 check failed, sent back to the Builder",
    priority: "normal",
    size: "small",
    people: ["Builder-3"],
    checksTotal: 4,
    checksPassed: 2,
    checksFailed: 1,
    returns: 1,
    candidate: "A",
    order: 1,
    sinceMs: at("15:02"),
  }),
  card(52, {
    title: "Refuse orders after closing",
    state: "needsYou",
    waitsIn: "review",
    line: "In review, one note is open",
    size: "small",
    priority: "high",
    checksTotal: 3,
    checksPassed: 3,
    ticket: "CRT-733",
    candidate: "A",
    sinceMs: at("15:02"),
    pullRequest: pullRequest(8768, "Refuse orders after closing", "fix/CRT-733-refuse-after-closing", { threads: 2 }),
    update: update(
      "Jira",
      "comment",
      "Ida Holm",
      "Can the message tell guests when the shop opens again?",
      at("15:04"),
    ),
  }),
  card(43, {
    title: "Table plan",
    state: "needsYou",
    waitsIn: "review",
    line: "Ready, the pull request is not open yet",
    checksTotal: 4,
    checksPassed: 4,
    candidate: "A",
    order: 1,
    sinceMs: at("14:57"),
  }),
  card(48, {
    title: "Narrow-screen fixes",
    state: "review",
    line: "Fixing 2 review comments",
    people: ["Builder-4"],
    size: "small",
    checksTotal: 3,
    checksPassed: 3,
    order: 2,
    sinceMs: at("14:54"),
    pullRequest: pullRequest(8761, "Narrow-screen fixes", "feature/narrow-screen-fixes", { rejections: 1 }),
  }),
  ticket(
    60,
    "Guests can cancel an order",
    "planned",
    { key: "CRT-820" },
    {
      priority: "high",
      update: update(
        "Jira",
        "comment",
        "Noor Bakr",
        "Support gets about ten of these calls a week. Before cooking starts would already cover most of them.",
        at("13:06"),
      ),
    },
  ),
  ticket(
    61,
    "Refund report for shops",
    "building",
    {
      key: "CRT-806",
      kind: "following",
      status: "In Progress",
      category: "indeterminate",
      issueType: "Task",
      assignee: "Ida Holm",
    },
    { update: update("Jira", "edited", "Ida Holm", "edited the description", at("15:00", -1)) },
  ),
  done(46, "Mobile checkout", 7, 8755, at("10:12"), {
    size: "medium",
    fresh: true,
    update: update("Azure DevOps", "merged", null, "Pull request 8755 was merged", at("10:12")),
  }),
  done(41, "Book a table", 6, 8749, at("16:20", -1)),
  done(40, "Menu page", 5, 8742, at("11:05", -1)),
  done(38, "Home page", 4, 8731, at("15:05", -2)),
  done(36, "Sign in with a phone number", 3, 8726, at("11:30", -2)),
  done(35, "Opening hours editor", 2, 8719, at("17:10", -4)),
  done(33, "Shop page", 1, 8712, at("10:40", -5)),
];

const read: OutsideReading = { reading: false, lastMs: at("15:05"), problem: null };

function orders(over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const f = tableForTwo();
  return {
    ...f,
    projectId: PROJECT,
    title: "orders",
    delegation: { ...f.delegation, autoLand: false, landing: { type: "pullRequest", target: null } },
    columns: columns({ building: 4, testing: 2, needsYou: 4 }),
    flow: { ...f.flow, doneToday: 1, sentBack: 1, stuck: [] },
    cards,
    setAside: [
      card(51, {
        title: "Polish",
        line: "Set aside by you on 20 Dec.",
        hold: { reason: "setAside", text: "Not needed for the first release", sinceMs: at("12:00", -2) },
      }),
    ],
    members,
    decisions: questions,
    sources: [source("jira", "Jira"), source("azure", "Azure DevOps")],
    outside: read,
    earlierBriefings: [],
    leadTalk: [
      message("b1", "Lead", at("15:04"), "What waits for you stays on top of the message box until you answer it.", {
        kind: "told",
      }),
      message("b2", "You", at("15:05"), "what is holding up the staff view?"),
      message("b3", "Lead", at("15:05"), "#53 waits for a free Builder. #49 is closest to done, about 20 minutes.", {
        kind: "told",
        replyTo: "b2",
      }),
    ],
    ...over,
  };
}

/** The board as a scene leaves it; what a view keeps from one opening to the next is set anew. */
function scene(factory: FactorySnapshot, view: Partial<BoardView> = {}, over: Partial<Scene> = {}): Scene {
  setNow(at(NOW));
  return {
    factory,
    ...over,
    open: async () => {
      setView(PROJECT, { view: "board", filter: NO_FILTER, searching: false, doneOpen: false, adding: false, ...view });
      await executeAction("factory.board.open");
      toolWindowService().show(AGENTS_WINDOW, false);
    },
  };
}

const dark = { dark: true };

const nothing = (): Partial<FactorySnapshot> => ({
  cards: [],
  setAside: [],
  decisions: [],
  versions: [],
  members: members.map((m) => (m.role === "lead" ? m : { ...m, state: "idle", task: null, activity: null })),
  flow: { state: "idle", doneToday: 0, sentBack: 0, typicalMs: null, stuck: [] },
});

const own = [49, 45, 53];

export const workScenes: Scenes = {
  Main: () => scene(orders(), {}, dark),
  LightBoard: () => scene(orders()),
  BoardDone: () => scene(orders(), { doneOpen: true }, dark),
  BoardUpdates: () => scene(orders(), { filter: { ...NO_FILTER, updates: true } }, dark),
  Empty: () => scene(orders(nothing()), {}, dark),
  Loading: () =>
    scene(
      orders({
        cards: cards.filter((c) => own.includes(c.id)),
        decisions: [],
        setAside: [],
        sources: [source("jira", "Jira", { state: "reading", read: 14, lastMs: null })],
        outside: { reading: true, lastMs: null, problem: null },
      }),
      {},
      dark,
    ),
  NoMatch: () => scene(orders(), { searching: true, filter: { ...NO_FILTER, text: "loyalty" } }, dark),
  Paused: () => scene(orders({ paused: true, pausedReason: null })),
};

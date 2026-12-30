/** Two tasks as the person follows them: #52 "Refuse orders after closing" and #50 "Card deposits". */
import type {
  Candidate,
  Decision,
  FactorySnapshot,
  LeadChange,
  Message,
  PullRequest,
  TaskCard,
  TaskComment,
  TaskDetail,
  TaskFlow,
  TaskMove,
} from "@/platform/ipc";
import { comment, draftOf } from "./comments";
import { at, builder1, builder2, lead, member, tester1 } from "./people";
import { byPullRequest, card, decision, tableForTwo } from "./table";
import { LATE_TREE } from "./task-files";
import { candidate, checksOf, delivery, detailOf, event, proof, say } from "./task-parts";

export const LATE = "fix/ORD-733-refuse-late-orders";
export const SERVICE = "src/Orders/OrderService.cs";
const SHOULD = "tests/Orders/OrderServiceShould.cs";
const PULL = "https://dev.azure.com/example/orders/_git/orders/pullrequest/8768";

/** The commit the work on #52 began from. */
export const BASE = "9e04c1d7";

const planned: Message[] = [
  say("a1", "You", "14:02", "Orders placed after a shop closes should be refused."),
  say("a2", "Lead", "14:03", "Planned as #52 with three checks. It starts when a Builder is free."),
  event("a3", "14:03", "Linked ORD-733 automatically. It reports the same fault on `POST /orders`.", {
    change: "linked",
  }),
  say("a4", "Lead", "14:05", "@Builder build it in `OrderService`. Keep the response as it is.", {
    deliveries: [delivery("Builder-1", "Builder-1", "pickedUp", "14:05")],
  }),
  event("a5", "14:05", `Worktree \`ORD-733\` made on \`${LATE}\`. This tab works in it.`),
];

const handedOver = (picked: boolean): Message =>
  say("a6", "Builder-1", "14:31", "Orders after closing are refused now. @Tester it is ready.", {
    kind: "handoff",
    candidate: "A",
    trail: {
      session: "sample-builder",
      summary: "worked 26 min, edited 2 files, ran 311 tests",
      durationMs: 26 * 60_000,
    },
    proof: [proof("suite-a", "log", "dotnet test", "311 passed")],
    deliveries: [
      picked
        ? delivery("Tester-1", "Tester-1", "pickedUp", "14:32")
        : delivery("Tester-1", "Tester-1", "queued", "14:31"),
    ],
  });

const sentBack = (waits: boolean): Message =>
  say(
    "a7",
    "Tester-1",
    "14:36",
    "@Builder an order at exactly closing time still goes through. See step 4 of the flow.",
    {
      kind: "result",
      candidate: "A",
      deliveries: [
        waits
          ? delivery("Builder-1", "Builder-1", "queued", "14:36", {
              reason: "The Builder finishes a step on #49 first",
            })
          : delivery("Builder-1", "Builder-1", "pickedUp", "14:37"),
      ],
    },
  );

const passed: Message[] = [
  say(
    "a8",
    "Builder-1",
    "14:44",
    "It compared with `>`, so 22:00 exactly got through. It is `>=` now. @Tester again please.",
    {
      kind: "handoff",
      candidate: "B",
      trail: {
        session: "sample-builder",
        summary: "worked 7 min, debugged step 4, edited 1 file",
        durationMs: 7 * 60_000,
      },
      deliveries: [delivery("Tester-1", "Tester-1", "pickedUp", "14:45")],
    },
  ),
  say("a9", "Tester-1", "14:51", "All three checks pass.", {
    kind: "result",
    candidate: "B",
    proof: [
      proof("suite-b", "log", "Tests", "312 passed"),
      proof("flow-b", "log", "Flow", "6 of 6 steps"),
      proof("coverage-b", "measurement", "Coverage", "100% of changed lines"),
    ],
  }),
  say("a10", "Lead", "14:52", "Pull request 8768 is open. @Reviewer please read it.", {
    deliveries: [delivery("Reviewer", "Reviewer", "pickedUp", "14:53")],
  }),
  say("a11", "Reviewer", "14:58", "Simple, and nothing extra. One question on a line, not blocking."),
];

const moves: TaskMove[] = [
  { state: "planned", atMs: at("14:02") },
  { state: "building", atMs: at("14:05") },
  { state: "testing", atMs: at("14:32") },
  { state: "review", atMs: at("14:52") },
];

const linked: LeadChange = {
  id: "linked",
  task: 52,
  what: "Linked ORD-733",
  why: "It reports the same fault.",
  wouldAsk: null,
  before: null,
  after: "ORD-733",
  atMs: at("14:03"),
  undoable: true,
  undone: false,
};

const CHECKS = [
  "An order after closing is refused",
  "An order at closing time exactly is refused",
  "Open shops still accept orders",
];

export const opensAt: Decision = decision("opens-at", "Add `opensAt` to the refusal?", at("15:03"), {
  kind: "choice",
  task: 52,
  why: "Ida asks for the next opening time. It adds a field to `POST /orders`, and changes to the API are yours to decide.",
  options: [
    { id: "add", label: "Add It", detail: null, recommended: true },
    { id: "keepAsItIs", label: "Keep As Is", detail: null, recommended: false },
  ],
  blocks: [52],
});

export const noteOnNow = comment(
  "note:now",
  "teamReview",
  "Reviewer",
  at("14:58"),
  "Is the `now` variable needed? Nothing else here goes beyond the task.",
  {
    role: "reviewer",
    path: SERVICE,
    line: 56,
    blocking: false,
    state: "answered",
    replies: [
      {
        id: "note:now:1",
        author: "Builder-1",
        role: "builder",
        atMs: at("15:00"),
        text: "Yes. The line that accepts the order uses the same reading of the clock.",
        own: false,
      },
    ],
  },
);

export const fromNoor = comment(
  "pr:8768:12:1",
  "pullRequest",
  "Noor Bakr",
  at("15:00"),
  "Please add a case for a shop that closes after midnight.",
  { path: SHOULD, line: 100, url: `${PULL}?discussionId=12` },
);

/** As a tool of the Git host writes it: signs escaped, a table, nested points, and longer than a card shows. */
export const fromCheck = comment(
  "pr:8768:13:1",
  "pullRequest",
  "Order Checks",
  at("15:01"),
  [
    "**Make \\`Place\\` say why it refuses** ([orders:S1172](https://example.test/rules/S1172))\r\n",
    "The refusal is built from \\<reason\\> and \\<opens\\_at\\>; use `\\<reason\\>` in the log as it is. See https://example.test/late_orders.\r\n",
    "- [ ] Read the time once\r\n  - in `Place`\r\n  - not in `Accept`\r\n- [x] Keep 3 \\* 2 tries\r\n",
    "| Shop | Closes |\r\n| --- | --- |\r\n| Trattoria Nove | 22:00 |\r\n| Bar Lumen \\| late | 01:00 |\r\n",
    "> Guests read this &amp; nothing else.\r\n",
    "![the refusal](https://example.test/refusal.png)",
  ].join("\r\n"),
  { path: SHOULD, line: 88, url: `${PULL}?discussionId=13` },
);

/** Short: it is whole, and mentions somebody whose login is an e-mail address. */
export const fromIdaToNoor = comment(
  "jira:90214",
  "jira",
  "Ida Holm",
  at("15:03"),
  "@noor.bakr@example.test: does this go with ORD-741 (or ORD-719)?",
  { url: "https://jira.example.org/browse/ORD-733?focusedCommentId=90214#comment-90214" },
);

export const fromIda = comment(
  "jira:90210",
  "jira",
  "Ida Holm",
  at("15:02"),
  "Can the message tell guests when the shop opens again?",
  {
    url: "https://jira.example.org/browse/ORD-733?focusedCommentId=90210#comment-90210",
    state: "waitsForYou",
    doing: "The Lead picked it up and asks you.",
    decision: opensAt.id,
  },
);

/** The team's draft for one comment, and the person's own for the other, which the Lead doubts. */
export const draftForNoor: Partial<TaskComment> = {
  state: "replyWaits",
  sentMs: at("15:04"),
  doing: "The Tester has the work.",
  draft: draftOf("Agreed. The Tester is adding a case for a shop that closes at 01:00.", {
    by: "Lead",
    role: "lead",
    atMs: at("15:05"),
    checked: null,
  }),
};
export const draftForIda: Partial<TaskComment> = {
  state: "replyWaits",
  draft: draftOf("Yes, the message will say when the shop opens again.", {
    atMs: at("15:05"),
    checked: {
      by: "Lead",
      fine: false,
      note: "the refusal has no opening time today, so this promises something that is not decided yet.",
    },
  }),
};

export const OWN_WORDS =
  "thx ida, deciding today if refusal says when shop opens again, will answer here. the closing time edge is fixed in pr 8768";
export const CLEARER =
  "Thanks, Ida. I am deciding today whether the refusal also says when the shop opens again, and I will answer here.\n\nThe order placed exactly at closing time is fixed in pull request 8768.";

export const pullRequest: PullRequest = {
  provider: "azureDevOps",
  id: 8768,
  url: PULL,
  title: "Refuse orders after closing",
  source: LATE,
  target: "main",
  state: "open",
  approvals: 0,
  rejections: 0,
  checks: "Validation passed",
  threads: 1,
  candidate: "B",
  pushed: "7c1e04d",
  mergeCommit: null,
  openedMs: at("14:52"),
  checkedMs: at("15:02"),
};

const card52 = (over: Partial<TaskCard>) =>
  card(52, {
    title: "Refuse orders after closing",
    size: "small",
    priority: "high",
    ticket: "ORD-733",
    checksTotal: 3,
    people: ["Lead"],
    ...over,
  });

const detail52 = (over: Partial<TaskDetail>, on: Partial<TaskCard>) =>
  detailOf(card52(on), {
    goal: "An order placed when the shop is closed is refused, and the guest is told so.",
    ticket: {
      key: "ORD-733",
      title: "Late orders are accepted after closing",
      kind: "Bug",
      url: "https://jira.example.org/browse/ORD-733",
    },
    changes: [linked],
    workspace: { state: "ready", path: LATE_TREE, branch: LATE, note: null, running: null },
    ...over,
  });

const tried = (letter: string, commit: string, time: string, state: Candidate["state"]) =>
  candidate(letter, 1, commit, "Builder-1", time, 3, 27, 2, { base: BASE, branch: LATE, state });

/** #52 at 15:07: in review, with a note of the Reviewer, two comments from outside and one question. */
export const lateOrders = (comments: TaskComment[] = [noteOnNow, fromNoor, fromIda]): TaskDetail =>
  detail52(
    {
      messages: [...planned, handedOver(true), sentBack(false), ...passed],
      moves,
      comments,
      decisions: [opensAt],
      checks: checksOf(CHECKS, ["passed", "passed", "passed"], "B"),
      candidates: [tried("A", "2b90f3c", "14:31", "replaced"), tried("B", "7c1e04d", "14:44", "passed")],
    },
    { state: "needsYou", candidate: "B", checksPassed: 3, sinceMs: at("15:03"), pullRequest },
  );

const STEPS = [
  "Sign in as a guest",
  "While the shop is open",
  "After closing",
  "At closing time",
  "The guest sees it",
  "Clean up",
];

/** The Tester's flow, which stopped where an order at closing time went through. */
const placingAnOrder: TaskFlow = {
  file: "http/flows/place-an-order.http",
  path: null,
  title: "Place an order",
  checks: ["check-2"],
  steps: STEPS.map((title, i) => ({
    request: i,
    line: i * 6 + 3,
    title,
    method: "POST",
    url: "{{host}}/orders",
    state: i < 3 ? "passed" : i === 3 ? "failed" : "notRun",
    status: i < 4 ? 201 : null,
    ms: i < 4 ? 40 : null,
  })),
  run: {
    digest: "flow-a",
    candidate: "A",
    by: "Tester-1",
    atMs: at("14:36"),
    env: null,
    passed: false,
    totalMs: 160,
    stale: false,
    stop: null,
  },
};

/** #52 at 14:37: the Tester sent it back, and the Builder has something else in hand. */
export const lateOrdersFailed = (): TaskDetail =>
  detail52(
    {
      messages: [...planned, handedOver(true), sentBack(true)],
      moves: moves.slice(0, 3),
      checks: checksOf(CHECKS, ["passed", "failed"], "A", { 1: { expected: "409 Conflict", note: "201 Created" } }),
      candidates: [tried("A", "2b90f3c", "14:31", "returned")],
      flows: [placingAnOrder],
    },
    { state: "testing", candidate: "A", checksPassed: 1, checksFailed: 1, sinceMs: at("14:32"), people: ["Tester-1"] },
  );

export const deposit: Decision = decision("deposit", "Allow a change to a payment rule?", at("12:44"), {
  task: 50,
  why: "A deposit is held when the table is booked, not when the guest arrives. Payment rules are yours to decide.",
  options: [
    { id: "allow", label: "Allow for #50 Only", detail: null, recommended: true },
    { id: "decline", label: "Decline", detail: null, recommended: false },
  ],
  blocks: [50],
});

/** What the person said to the Lead while #52 was open, as the team of #50 reads it. */
const handed = Object.assign(
  say("b9", "Lead", "15:07", "@Builder cash stays as it is.", {
    deliveries: [delivery("Builder-2", "Builder-2", "pickedUp", "15:07")],
  }),
  { through: { message: "talk-1", task: 52 } },
);

/** #50, which waits for a permission. `passedOn`: the Lead brought it the person's words. */
export const deposits = (passedOn = false): TaskDetail =>
  detailOf(
    card(50, {
      title: "Card deposits",
      state: "needsYou",
      priority: "normal",
      checksTotal: 4,
      checksPassed: 2,
      people: ["Builder-2"],
      sinceMs: at("12:44"),
    }),
    {
      goal: "Shops can ask for a deposit so that no-shows cost less.",
      decisions: [deposit],
      checks: checksOf(
        [
          "A deposit is held when the table is booked",
          "It is released if the shop cancels",
          "A declined card keeps the table for 10 minutes",
          "The receipt shows the deposit",
        ],
        ["passed", "passed"],
        "A",
      ),
      moves: [
        { state: "planned", atMs: at("09:40") },
        { state: "building", atMs: at("11:20") },
        { state: "needsYou", atMs: at("12:44") },
      ],
      messages: [
        say("b1", "Lead", "09:40", "Planned as #50. Shops can ask for a deposit so that no-shows cost less."),
        say("b2", "Lead", "11:20", "@Builder this one is yours.", {
          deliveries: [delivery("Builder-2", "Builder-2", "pickedUp", "11:20")],
        }),
        say(
          "b3",
          "Builder-2",
          "12:42",
          "@Lead the deposit has to be held at booking. That changes a payment rule, so I stopped before touching it.",
          { deliveries: [delivery("Lead", "Lead", "pickedUp", "12:43")] },
        ),
        ...(passedOn ? [handed] : []),
      ],
    },
  );

/** The project both belong to, with one member of each role. */
export function orders(tasks: readonly TaskDetail[], over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const base = tableForTwo();
  const builder = tasks.some((t) => t.card.people.includes("Builder-2")) ? builder2 : builder1;
  return {
    ...base,
    projectId: "orders",
    title: "orders",
    delegation: byPullRequest(base),
    cards: tasks.map((t) => t.card),
    setAside: [],
    members: [
      { ...lead, state: "idle", activity: null },
      { ...builder, state: "idle", task: null, activity: null },
      { ...tester1, state: "idle", task: null, activity: null },
      member("reviewer", null),
    ],
    decisions: tasks.flatMap((t) => t.decisions).filter((d) => d.state === "waiting"),
    ...over,
  };
}

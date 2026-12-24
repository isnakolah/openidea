/**
 * What happens to #52, CRT-733, from the afternoon it is built to its merge: one set of facts, so that
 * every page of the design agrees on numbers, names and times. `lateAt` is the task at one of its moments.
 */
import type {
  AdoThread,
  FactoryFlowRun,
  FactorySnapshot,
  JiraActivity,
  JiraDossier,
  JiraUser,
  LeadChange,
  Message,
  OverviewLine,
  Round,
  TaskCard,
  TaskComment,
  TaskDetail,
  TaskFlow,
  TaskMove,
  TicketMove,
  TicketWorkHistory,
  WorkCommit,
} from "@/platform/ipc";
import { BASE, fromIda, fromNoor, LATE, lateOrders, noteOnNow, opensAt, pullRequest } from "./activity";
import { orders } from "./board";
import { THIRD } from "./changes";
import { comment, draftOf } from "./comments";
import type { Scene } from "./current";
import { flowScenes } from "./flows";
import { at } from "./people";
import { leadChange } from "./table";
import { candidate, checksOf, delivery, proof, say } from "./task-parts";
import {
  CANCEL,
  CANCEL_CRITERIA,
  commentIn,
  DANA,
  dossier,
  file,
  IDA,
  IN_PROGRESS,
  iso,
  issue,
  NOOR,
  REPORT,
  SITE,
  TO_DO,
} from "./ticket";
import { failedUsageDetail, lateUse } from "./usage";
import { tested, used } from "./scenes/taskPage";

export const TASK = 52;

// ---------------------------------------------------------------------------
// The tickets

const REVIEW = { name: "Review", category: "indeterminate" };
const TESTING = { name: "Testing", category: "indeterminate" };
/** Where the workflow of the project lets a ticket go from each status. */
const NEXT: Record<string, { name: string; category: string }> = {
  "To Do": IN_PROGRESS,
  "In Progress": REVIEW,
  Review: TESTING,
  Testing: { name: "Done", category: "done" },
};
const goingOn = ({ name }: { name: string }) => {
  const to = NEXT[name];
  return to ? [{ id: "11", name: to.name, to }] : [];
};

/** The day the ticket was written, Friday 12 December. */
const FRIDAY = -10;

const LATE_TEXT = `Trattoria Nove closes at 22:00. Last Friday three orders came in after that and were accepted. The kitchen had gone home, and the guests waited for food that never came.

### What happens today

The order page reads the opening hours **when it loads**, not when the guest pays. A page opened at 21:55 still takes an order at 22:20, and \`POST /orders\` answers \`201 Created\`.

Orders after closing, last four weeks

| Shop | Closes | Late orders | Refunded | Calls to support | What the guest saw |
| --- | ---: | ---: | ---: | ---: | --- |
| Trattoria Nove | 22:00 | 3 | 3 | 4 | Order accepted, then a refund email the next morning |
| Bar Lumen | 01:00 | 5 | 2 | 6 | Order accepted. Three guests came to a closed door |
| Casa Verde | 21:30 | 1 | 1 | 1 | Order accepted, the shop called the guest back |
| Kitchen 14, lunch only | 15:00 | 2 | 2 | 2 | Order accepted, refunded the same day |

### What we want

- The order is checked against the opening hours at the moment it is placed.
- A refused order is not charged.
- The guest is told that the shop is closed, in the app and in the answer of \`POST /orders\`.

### Out of scope

- Orders placed ahead for the next day.
- Changing how a shop sets its opening hours.

### How to see it

1. Set the opening hours of a test shop to close in two minutes.
2. Open its order page and wait until it has closed.
3. Place the order. It is accepted today.

\`\`\`
POST /orders
201 Created   expected 409 Conflict
\`\`\``;

const SEEN_ON_FRIDAY = `What support saw on Friday night, so the fix covers all of it.

### The three orders

| Placed | Shop closed | Guest | Paid | What happened |
| ---: | ---: | --- | ---: | --- |
| 22:07 | 22:00 | Table app | €38.50 | Refunded on Saturday morning |
| 22:19 | 22:00 | Phone | €21.00 | Guest came to collect, door closed |
| 22:41 | 22:00 | Phone | €64.20 | Refunded after a call to support |

### What I would check

1. An order at exactly 22:00. Is that still open, or closed?
2. A shop that closes after midnight, like Bar Lumen.
3. A page that was opened before closing and paid after.

**Not checked by us:** whether the card is charged before the refusal.`;

const CANCEL_TEXT = `Guests sometimes order twice by mistake, or the plans change. Today they have to call the shop.

Let a guest cancel an order from the order page **until the kitchen starts cooking**. After that the shop decides.

### What a guest can do today

Cancelling an order today

| Order | Guest can cancel | Refund | Calls a week |
| --- | --- | --- | ---: |
| Placed, not accepted | In the app | Full | 2 |
| Accepted, nothing cooked | By phone only | Full | 6 |
| Partly cooked | By phone only | The shop decides | 3 |
| Ready or on its way | No | None | 1 |

### Out of scope

- Changing an order instead of cancelling it.
- Refunds for orders that were delivered.`;

const linkTo = (relation: string, key: string, summary: string, status: { name: string; category: string }) => ({
  relation,
  key,
  summary,
  status,
  url: `${SITE}/browse/${key}`,
});

const ON_FRIDAY = "90102";

/** CRT-733 as Jira has it in `status`, read a minute ago. */
const lateTicket = (status = IN_PROGRESS, readAt = "15:06"): JiraDossier =>
  dossier(
    issue("CRT-733", "Late orders are accepted after closing", {
      type: "Bug",
      status,
      epic: { key: "CRT-700", summary: "Ordering works at any hour", url: `${SITE}/browse/CRT-700` },
      description: LATE_TEXT,
      acceptance: ["An order after closing is refused", "An order at closing time exactly is refused"],
      transitions: goingOn(status),
      created: iso("09:14", FRIDAY),
      updated: iso("15:02"),
    }),
    {
      comments: [
        commentIn(ON_FRIDAY, "CRT-733", NOOR, iso("11:40", FRIDAY), SEEN_ON_FRIDAY),
        commentIn("90210", "CRT-733", IDA, iso("15:02"), fromIda.text),
      ],
      links: [linkTo("relates to", "CRT-741", "Menu needs photos of the dishes", IN_PROGRESS)],
      attachments: [
        file("911", "friday-orders.csv", 6_000, iso("09:20", FRIDAY)),
        file("912", "closed-door.png", 212_000, iso("09:21", FRIDAY)),
      ],
      readMs: at(readAt),
    },
  );

/** CRT-820, which nobody has begun, and CRT-806, which Ida Holm works on. */
export const otherTickets = (): Record<string, JiraDossier> => ({
  "CRT-820": dossier(
    issue("CRT-820", CANCEL, {
      description: CANCEL_TEXT,
      acceptance: CANCEL_CRITERIA,
      transitions: goingOn(TO_DO),
    }),
    {
      comments: [
        commentIn(
          "8201",
          "CRT-820",
          NOOR,
          iso("13:06"),
          "Support gets about ten of these calls a week. Before cooking starts would already cover most of them.",
        ),
      ],
      links: [linkTo("blocks", "CRT-806", REPORT, IN_PROGRESS)],
      readMs: at("15:06"),
    },
  ),
  "CRT-806": dossier(
    issue("CRT-806", REPORT, {
      type: "Task",
      status: IN_PROGRESS,
      priority: "Medium",
      assignee: IDA,
      reporter: DANA,
      description: "Shops ask for one list of the refunds of a month, with the reason for each.",
      acceptance: ["One row per refund", "It can be downloaded as CSV"],
      transitions: goingOn(IN_PROGRESS),
      updated: iso("15:40", -1),
    }),
    {
      comments: [
        commentIn(
          "8060",
          "CRT-806",
          IDA,
          iso("15:40", -1),
          "First draft is up. The reason column is empty for refunds older than March.",
        ),
      ],
      links: [linkTo("is blocked by", "CRT-820", CANCEL, TO_DO)],
      readMs: at("15:06"),
    },
  ),
});

const inJira = (
  key: string,
  kind: JiraActivity["kind"],
  author: JiraUser,
  time: string,
  over: Partial<JiraActivity> = {},
): JiraActivity => ({
  kind,
  author: author.displayName,
  at: time,
  from: null,
  to: null,
  text: null,
  url: `${SITE}/browse/${key}`,
  ...over,
});

const HISTORY: Record<string, JiraActivity[]> = {
  "CRT-733": [
    inJira("CRT-733", "created", IDA, iso("09:14", FRIDAY)),
    inJira("CRT-733", "priority", NOOR, iso("11:42", FRIDAY), { from: "Medium", to: "High" }),
    inJira("CRT-733", "assignee", IDA, iso("08:50", -1), { to: DANA.displayName }),
  ],
  "CRT-820": [inJira("CRT-820", "created", IDA, iso("09:10", -6))],
  "CRT-806": [
    inJira("CRT-806", "created", DANA, iso("09:10", -30)),
    inJira("CRT-806", "assignee", DANA, iso("09:12", -30), { to: DANA.displayName }),
    inJira("CRT-806", "sprint", NOOR, iso("10:00", -29), { to: "Sprint 29" }),
    inJira("CRT-806", "sprint", NOOR, iso("10:05", -15), { from: "Sprint 29", to: "Sprint 29, Sprint 30" }),
    inJira("CRT-806", "assignee", DANA, iso("08:40", -8), { from: DANA.displayName, to: IDA.displayName }),
    inJira("CRT-806", "status", IDA, iso("08:55", -8), { from: "To Do", to: "In Progress" }),
    inJira("CRT-806", "priority", NOOR, iso("08:58", -8), { from: "Low", to: "Medium" }),
    inJira("CRT-806", "criteria", NOOR, iso("09:04", -8)),
    inJira("CRT-806", "fixVersion", NOOR, iso("09:06", -8), { to: "2.4" }),
    inJira("CRT-806", "link", NOOR, iso("09:08", -8), { to: "CRT-820" }),
    inJira("CRT-806", "sprint", NOOR, iso("09:30", -1), { from: "Sprint 29, Sprint 30", to: "Sprint 31" }),
  ],
};

const REPORT_BRANCH = "feature/CRT-806-refund-report";
const pull = (id: number) => `https://dev.azure.com/example/project/_git/orders/pullrequest/${id}`;
const identity = (name: string) => ({ id: name.toLowerCase().replace(" ", "."), displayName: name, uniqueName: "" });

const did = (commit: string, subject: string, time: string, days: number, who = "Ida Holm"): WorkCommit => ({
  commit,
  subject,
  who,
  own: who === "Dana",
  atMs: at(time, days),
  branch: REPORT_BRANCH,
});

const threadOn = (
  id: number,
  pr: number,
  status: AdoThread["status"],
  line: number,
  said: [who: string, time: string, days: number, text: string][],
): AdoThread => ({
  id,
  status,
  anchor: {
    path: "src/reports/refunds.ts",
    right: { line, col: 0, endLine: line, endCol: 24 },
    left: null,
  } as AdoThread["anchor"],
  comments: said.map(([who, time, days, content], i) => ({
    id: i + 1,
    parentId: i,
    author: identity(who),
    content,
    kind: "text",
    publishedAt: iso(time, days),
    updatedAt: iso(time, days),
  })),
  system: false,
  publishedAt: iso(said[0]![1], said[0]![2]),
  updatedAt: iso(said.at(-1)![1], said.at(-1)![2]),
  iterations: null,
  webUrl: `${pull(pr)}?discussionId=${id}`,
});

/** What was built for CRT-806 before anybody opened its page: an old pull request, and the one that is a draft. */
const WORK: Record<string, TicketWorkHistory> = {
  "CRT-806": {
    me: "Dana",
    missing: null,
    commits: [
      did("7d20c4e1", "Sum refunds per shop and day", "15:20", -1),
      did("51ab90f2", "Leave out what a guest cancelled", "14:48", -1),
      did("c08e77a3", "Write the report as CSV", "11:05", -1),
      did("9be4d016", "Name the columns as the shops do", "10:32", -1, "Dana"),
      did("2f6a11c7", "Keep the reason of a refund", "16:10", -7),
    ],
    pullRequests: [
      {
        host: "azureDevOps",
        mergedBy: null,
        pr: {
          id: 8655,
          title: "[CRT-806] Keep the reason of a refund",
          author: identity("Ida Holm"),
          sourceBranch: "feature/CRT-806-reasons",
          targetBranch: "main",
          status: "completed",
          isDraft: false,
          mergeStatus: null,
          createdAt: iso("16:20", -7),
          closedAt: iso("09:45", -5),
          reviewers: [],
          labels: [],
          webUrl: pull(8655),
        } as TicketWorkHistory["pullRequests"][number]["pr"],
        votes: [
          { who: "Noor Bakr", vote: -5, atMs: at("10:15", -6) },
          { who: "Dana", vote: 10, atMs: at("14:02", -6) },
          { who: "Noor Bakr", vote: 10, atMs: at("09:41", -5) },
        ],
        threads: [
          threadOn(31, 8655, "fixed", 57, [
            ["Noor Bakr", "10:14", -6, "A refund without a reason stops the import. Can `reason` be empty?"],
            ["Ida Holm", "11:30", -6, "Yes, it is empty for the ones from before March now."],
          ]),
          threadOn(33, 8655, "wontFix", 88, [
            [
              "Noor Bakr",
              "10:20",
              -6,
              [
                "Six things about how the reason is kept:",
                "- The list of reasons is in the code. A shop that wants its own has to wait for a release, so I would rather read it from the settings of the shop.",
                "- `other` hides what really happened. Can the guest's own words be kept beside it, shortened to one line?",
                "- When an order is refunded in two parts, only the reason of the last part stays. The report then says something else than the receipt.",
                "- The names of the reasons are English everywhere. The shops abroad see them too, on the receipt and in the letter to the guest.",
                "- A refund that a guest asked for and one that the shop made look the same in the table. One more column would tell them apart.",
                "- The export writes the reason as its number. Whoever opens the file has no list to read the number from.",
                "None of this has to stop the merge. If it is too much for now, please write it down in a ticket of its own, so that it is not forgotten.",
              ].join("\n\n"),
            ],
            ["Ida Holm", "11:42", -6, "The third is fixed here, the others are for later."],
          ]),
        ],
      },
      {
        host: "azureDevOps",
        mergedBy: null,
        pr: {
          id: 8812,
          title: "[CRT-806] Refund report for shops",
          author: identity("Ida Holm"),
          sourceBranch: REPORT_BRANCH,
          targetBranch: "main",
          status: "active",
          isDraft: true,
          mergeStatus: null,
          createdAt: iso("15:25", -1),
          closedAt: null,
          reviewers: [],
          labels: [],
          webUrl: pull(8812),
        } as TicketWorkHistory["pullRequests"][number]["pr"],
        votes: [],
        threads: [
          threadOn(44, 8812, "active", 23, [
            ["Noor Bakr", "15:35", -1, "Should a refund count for the day of the order or of the refund?"],
          ]),
        ],
      },
    ],
  },
};

/** What Jira kept of these tickets, for the History of their pages. */
export const jiraAnswers: NonNullable<Scene["answers"]> = {
  ticketHistory: async (key) => HISTORY[key] ?? [],
  ticketWorkHistory: async (key) => WORK[key] ?? { commits: [], pullRequests: [], me: null, missing: null },
};

// ---------------------------------------------------------------------------
// The task

export type Moment = "building" | "failed" | "review" | "answered" | "tested" | "approved" | "merged" | "moved";
const ORDER: readonly Moment[] = ["building", "failed", "review", "answered", "tested", "approved", "merged", "moved"];
export const TIMES: Record<Moment, string> = {
  building: "14:20",
  failed: "14:37",
  review: "15:07",
  answered: "15:10",
  tested: "15:17",
  approved: "15:24",
  merged: "15:31",
  moved: "15:33",
};
/** Whether `moment` is `than` or later. */
const since = (moment: Moment, than: Moment) => ORDER.indexOf(moment) >= ORDER.indexOf(than);

const MESSAGES: Message[] = [
  say(
    "late:lead",
    "Lead",
    "14:05",
    "Plan: check the hours when the order is placed, in `OrderService.cs`. The ticket’s two criteria become checks, and I added one: a refused order is not charged.",
  ),
  say(
    "late:built",
    "Builder-1",
    "14:31",
    "Added the check where the order is placed. A closed shop now answers `409` with the reason `shop_closed`.",
    { proof: [proof("late-a", "diff", "OrderService.cs", "+4 −1")] },
  ),
  say(
    "late:back",
    "Tester-1",
    "14:36",
    "Step 4 got `201`, expected `409`: an order at exactly 22:00 is still accepted. Sent back to @Builder.",
    { proof: [proof("late-flow-a", "log", "Flow place-an-order", "failed at step 4")] },
  ),
  say(
    "late:again",
    "Builder-1",
    "14:44",
    "Changed `>` to `>=` in `IsOpenAt`. Closing time itself now counts as closed.",
    { proof: [proof("late-b", "diff", "OrderService.cs", "+1 −1")] },
  ),
  say("late:passed", "Tester-1", "14:51", "All three checks pass.", {
    proof: [
      proof("late-flow-b", "log", "Flow place-an-order", "6 of 6 steps"),
      proof("late-tests-b", "log", "Tests", "14 of 14"),
    ],
  }),
  say("late:opens", "Builder-1", "15:16", "Added `opensAt` to the refusal, with the shop’s next opening time.", {
    proof: [proof("late-c", "diff", "OrderService.cs", "+3 −3")],
  }),
];

/** The proof behind the messages and the checks, by digest. */
export const lateTexts: Record<string, string> = {
  "late-order": `POST /orders\n\n409 Conflict\n{ "reason": "shop_closed" }\n`,
  "late-opens": `POST /orders\n\n409 Conflict\n{ "reason": "shop_closed", "opensAt": "11:00" }\n`,
  "late-a": `@@ -56,5 +56,8 @@
         var shop = shops.Get(order.ShopId);
+        var now = clock.Now;
+        if (now > shop.ClosesAt)
+            return Refuse("Shop is closed");
         if (shop.IsAway)
             return Refuse("Shop is away");
 
-        return Accept(order, clock.Now);
+        return Accept(order, now);
`,
  "late-b": `@@ -57,3 +57,3 @@
         var now = clock.Now;
-        if (now > shop.ClosesAt)
+        if (now >= shop.ClosesAt)
             return Refuse("Shop is closed");
`,
  "late-c": `@@ -59,1 +59,1 @@
-            return Refuse("Shop is closed");
+            return Refuse("Shop is closed", shop.OpensAt);
@@ -83,2 +83,2 @@
-    private static Result<Order> Refuse(string reason)
-        => Result<Order>.Refused(reason);
+    private static Result<Order> Refuse(string reason, TimeOnly? opensAt = null)
+        => Result<Order>.Refused(reason, opensAt);
`,
  "late-planned": "The refusal says: Closed. Opens tomorrow at 11:00.\nNo field is added to POST /orders.\n",
  "late-flow-a":
    "1 Sign in as a guest        passed\n2 While the shop is open    passed\n3 After closing             passed\n4 At closing time           failed, got 201, expected 409\n",
  "late-flow-b":
    "1 Sign in as a guest        passed\n2 While the shop is open    passed\n3 After closing             passed\n4 At closing time           passed\n5 The guest sees it         passed\n6 Clean up                  passed\n",
  "late-tests-b": "Passed!  - Failed: 0, Passed: 14, Skipped: 0, Total: 14\n",
};

const MOVES: TaskMove[] = [
  { state: "planned", atMs: at("14:04") },
  { state: "building", atMs: at("14:06") },
  { state: "testing", atMs: at("14:32") },
  { state: "review", atMs: at("14:52") },
  { state: "done", atMs: at("15:31") },
];

const TICKET_MOVES: TicketMove[] = [
  { from: "To Do", to: "In Progress", by: "you", who: null, atMs: at("14:06") },
  { from: "In Progress", to: "Testing", by: "you", who: null, atMs: at("15:33") },
];

const linked: LeadChange = leadChange(
  "linked",
  at("14:04"),
  "Linked CRT-733 (the plan names it)",
  "It reports the same fault.",
  { task: TASK, after: "CRT-733" },
);

const round = (number: number, asked: string, time: string, readyAt: string): Round => ({
  number,
  askedMs: at(time),
  readyMs: at(readyAt),
  asked: [asked],
  changed: [],
  rechecked: [],
  costUsd: null,
  quick: false,
});
const ROUNDS: Round[] = [
  round(1, "Refuse orders after closing", "14:05", "14:31"),
  round(2, "Refuse an order at closing time exactly", "14:36", "14:44"),
  round(3, "Say when the shop opens again", "15:10", "15:16"),
];

const CHECKS = [
  "An order after closing is refused",
  "An order at closing time exactly is refused",
  "Open shops still accept orders",
];
const SAYS_WHEN = "The refusal says when the shop opens again";

/** What Noor Bakr wrote in the ticket before the team had it. */
const onFriday = comment(`jira:${ON_FRIDAY}`, "jira", "Noor Bakr", at("11:40", FRIDAY), SEEN_ON_FRIDAY, {
  url: `${SITE}/browse/CRT-733?focusedCommentId=${ON_FRIDAY}#comment-${ON_FRIDAY}`,
  state: "earlier",
});

const approval = comment(
  "pr:8768:14:1",
  "pullRequest",
  "Noor Bakr",
  at("15:24"),
  "Approved. Thanks for the midnight case.",
  { url: `${pullRequest.url}?discussionId=14`, thread: "resolved", state: "closed" },
);

/** What Ida Holm asks in the ticket while nobody has taken it up. */
const asks: TaskComment = { ...fromIda, atMs: at("14:12"), state: "new", doing: null, decision: null };

function commentsAt(moment: Moment): TaskComment[] {
  if (!since(moment, "review")) return [onFriday, asks];
  const ida: TaskComment = !since(moment, "answered")
    ? fromIda
    : since(moment, "approved")
      ? { ...fromIda, state: "answered", doing: null }
      : { ...fromIda, state: "atWork", sentMs: at("15:10"), doing: "The Builder adds it." };
  if (!since(moment, "approved")) return [onFriday, noteOnNow, fromNoor, ida];
  return [onFriday, noteOnNow, { ...fromNoor, thread: "resolved", state: "closed" }, ida, approval];
}

const says = (mark: OverviewLine["mark"], text: string): OverviewLine => ({ mark, text });
const PLACED = "The hours are now checked when the order is placed, not when the page loads.";
const SLIPPED = "An order at exactly closing time slipped through. Fixed after the Tester’s flow caught it.";
const OPENS = "A closed shop refuses the order, charges nothing and says when it opens again.";

const OVERVIEWS: Record<Moment, OverviewLine[]> = {
  building: [
    says(
      "waits",
      "The Builder is adding the check of the opening hours where the order is placed, in `OrderService.cs`.",
    ),
  ],
  failed: [
    says("passed", PLACED),
    says(
      "failed",
      "An order at exactly 22:00 is still accepted. The Tester’s flow caught it and sent it back to the Builder.",
    ),
  ],
  review: [
    says("passed", PLACED),
    says("passed", SLIPPED),
    says("you", "Ida Holm asks for the next opening time in the refusal. It changes the API, so it waits for you."),
  ],
  answered: [
    says("passed", PLACED),
    says("passed", SLIPPED),
    says("none", "The next opening time is being added to the refusal, as you answered."),
  ],
  tested: [
    says("passed", PLACED),
    says("passed", SLIPPED),
    says("none", "The refusal says when the shop opens again. The Tester tries it now."),
  ],
  approved: [says("passed", OPENS), says("none", "Noor Bakr approved the pull request. It is merged next.")],
  merged: [says("passed", OPENS), says("passed", "Merged as version 8.")],
  moved: [says("passed", OPENS), says("passed", "Merged as version 8. CRT-733 is in Testing in Jira.")],
};

/** The same three lines for somebody who does not read code. */
export const PLAIN: OverviewLine[] = [
  says("passed", "Guests can no longer order once the shop has closed."),
  says("passed", "One gap was left at the closing minute itself. The Tester found it and it is closed now."),
  says(
    "you",
    "Ida Holm wants the message to say when the shop opens again. Other programs read that message, so you decide.",
  ),
];

const CARDS: Record<Moment, Partial<TaskCard>> = {
  building: {
    state: "building",
    line: "Writing the check of the opening hours",
    people: ["Builder-1"],
    sinceMs: at("14:06"),
    costUsd: 0.78,
  },
  failed: {
    state: "testing",
    line: "1 check failed, sent back to the Builder",
    people: ["Tester-1"],
    candidate: "A",
    checksPassed: 1,
    checksFailed: 1,
    sinceMs: at("14:32"),
    costUsd: 1.56,
  },
  review: {
    state: "needsYou",
    waitsIn: "review",
    line: "In review, one note is open",
    people: ["Lead"],
    candidate: "B",
    checksPassed: 3,
    sinceMs: at("15:03"),
    costUsd: 2.6,
  },
  answered: {
    state: "building",
    line: "Adding opensAt to the refusal",
    people: ["Builder-1"],
    candidate: "B",
    checksPassed: 3,
    sinceMs: at("15:10"),
    costUsd: 2.6,
  },
  tested: {
    state: "testing",
    line: "Testing the new field",
    people: ["Tester-1"],
    candidate: "C",
    checksPassed: 3,
    sinceMs: at("15:16"),
    costUsd: 2.78,
  },
  approved: {
    state: "review",
    line: "Approved, the merge is next",
    candidate: "C",
    checksPassed: 4,
    sinceMs: at("15:21"),
    costUsd: 2.91,
  },
  merged: { state: "done", candidate: "C", checksPassed: 4, version: 8, sinceMs: at("15:31"), costUsd: 2.91 },
  moved: { state: "done", candidate: "C", checksPassed: 4, version: 8, sinceMs: at("15:31"), costUsd: 2.91 },
};

function pullRequestAt(moment: Moment): TaskCard["pullRequest"] {
  if (!since(moment, "review")) return null;
  const isThird = since(moment, "tested");
  const isApproved = since(moment, "approved");
  return {
    ...pullRequest,
    approvals: isApproved ? 2 : 1,
    required: 2,
    build: moment === "tested" ? "running" : "passed",
    buildUrl: "https://builds.example.test/orders/4117",
    checks: moment === "tested" ? "Validation runs" : "Validation passed",
    threads: isApproved ? 0 : 1,
    candidate: isThird ? "C" : "B",
    pushed: isThird ? THIRD : pullRequest.pushed,
    state: since(moment, "merged") ? "merged" : "open",
    mergeCommit: since(moment, "merged") ? "e5a7710" : null,
    checkedMs: at(moment === "review" ? "15:06" : TIMES[moment]),
  };
}

function checksAt(moment: Moment, of: TaskDetail) {
  if (moment === "building") return checksOf(CHECKS);
  if (moment === "failed")
    return checksOf(CHECKS, ["passed", "failed"], "A", {
      0: { test: "OrderServiceShould.RefuseAfterClosing", by: "Tester-1", atMs: at("14:36") },
      1: { expected: "409 Conflict", note: "201 Created", by: "Tester-1", atMs: at("14:36") },
    });
  const three = tested({ ...of, checks: checksOf(CHECKS, ["passed", "passed", "passed"], "B") });
  if (moment === "review") return three;
  const passed = since(moment, "approved");
  const [fourth] = checksOf([SAYS_WHEN]);
  return [
    ...three.map((c) => (since(moment, "tested") ? { ...c, candidate: "C" } : c)),
    {
      ...fourth!,
      id: "check-4",
      ...(passed && {
        state: "passed" as const,
        candidate: "C",
        test: "OrderServiceShould.SayWhenItOpens",
        by: "Tester-1",
        atMs: at("15:21"),
        proof: [proof("late-opens", "log", "The refusal", "POST /orders answers with opensAt")],
      }),
    },
  ];
}

const tries = (moment: Moment) => {
  const on = { base: BASE, branch: LATE };
  const first = candidate("A", 1, "2b90f3c", "Builder-1", "14:31", 3, 27, 2, {
    ...on,
    state: "returned",
    note: "An order at closing time exactly still goes through.",
  });
  const second = candidate("B", 2, "7c1e04d", "Builder-1", "14:44", 3, 27, 2, {
    ...on,
    state: since(moment, "tested") ? "replaced" : "passed",
  });
  const third = candidate("C", 3, THIRD, "Builder-1", "15:16", 4, 33, 4, {
    ...on,
    state: since(moment, "merged") ? "integrated" : moment === "tested" ? "testing" : "passed",
  });
  if (moment === "building") return [];
  if (moment === "failed") return [first];
  return since(moment, "tested") ? [first, second, third] : [first, second];
};

const flowScene = (moment: Moment): Scene | null =>
  moment === "building" ? null : moment === "failed" ? flowScenes.Flow!() : flowScenes.FlowLight!();

function flowsAt(moment: Moment): TaskFlow[] {
  const flows = flowScene(moment)?.tasks?.[TASK]?.flows ?? [];
  if (!since(moment, "approved")) return flows;
  return flows.map((f) => ({ ...f, run: f.run && { ...f.run, candidate: "C", atMs: at("15:21") } }));
}

/** The recorded run behind the flow at that moment. */
export const flowRunsAt = (moment: Moment): Record<string, FactoryFlowRun> => flowScene(moment)?.flowRuns ?? {};

function usageAt(moment: Moment) {
  if (moment === "building") return used(failedUsageDetail().usage!, 7, 8_000, 0.78);
  if (moment === "failed") return failedUsageDetail().usage;
  return since(moment, "approved") ? used(lateUse(), 22, 49_000, 2.91) : lateUse();
}

/** #52 at `moment`. */
export function lateAt(moment: Moment): TaskDetail {
  const now = at(TIMES[moment]);
  const until = <T extends { atMs: number }>(all: readonly T[]) => all.filter((one) => one.atMs <= now);
  const of = lateOrders(commentsAt(moment));
  const checks = checksAt(moment, of);
  const isDone = since(moment, "merged");
  return {
    ...of,
    card: {
      ...of.card,
      people: [],
      candidate: null,
      checksPassed: 0,
      waitsIn: null,
      ...CARDS[moment],
      checksTotal: checks.length,
      returns: moment === "building" ? 0 : 1,
      pullRequest: pullRequestAt(moment),
      update:
        moment === "review"
          ? { source: "Jira", kind: "comment", who: "Ida Holm", text: fromIda.text, atMs: at("15:02") }
          : null,
      revision: ORDER.indexOf(moment) + 1,
    },
    messages: until(MESSAGES).map((m) => ({ ...m, task: TASK })),
    moves: until(MOVES),
    ticketMoves: until(TICKET_MOVES),
    workspaceMs: at("14:06"),
    changes: [linked],
    checks,
    candidates: tries(moment),
    rounds: ROUNDS.filter((r) => r.askedMs <= now),
    flows: flowsAt(moment),
    decisions: !since(moment, "review")
      ? []
      : since(moment, "answered")
        ? [{ ...opensAt, state: "answered", answer: "add", answeredMs: at("15:10") }]
        : [opensAt],
    overview: {
      lines: OVERVIEWS[moment],
      tone: null,
      reworded: false,
      atMs: moment === "review" ? at("15:03") : now,
      asked: [],
      pending: false,
      canUndo: false,
    },
    usage: usageAt(moment),
    ...(isDone && {
      timeMs: 86 * 60_000,
      landing: {
        version: 8,
        commit: "e5a7710",
        branch: "main",
        atMs: at("15:31"),
        candidate: "C",
        rechecked: 4,
        suitePassed: null,
        suiteTotal: null,
        recoveryKept: true,
      },
      workspace: { state: "reclaimed" as const, path: null, branch: LATE, note: null, running: null },
    }),
  };
}

/** CRT-733 as Jira has it at `moment`. */
export const lateTicketAt = (moment: Moment) =>
  moment === "moved"
    ? lateTicket(TESTING, TIMES.moved)
    : lateTicket(IN_PROGRESS, moment === "review" ? "15:06" : TIMES[moment]);

/** The board of the design with `detail` in the place of its #52. */
export function boardWith(detail: TaskDetail, over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const board = orders();
  const { id } = detail.card;
  return {
    ...board,
    cards: board.cards.map((c) => (c.id === id ? { ...detail.card, order: c.order } : c)),
    decisions: board.decisions.flatMap((d) =>
      d.task === id ? detail.decisions.filter((own) => own.state === "waiting") : [d],
    ),
    ...over,
  };
}

// ---------------------------------------------------------------------------
// The person's question under the task

export const QUESTION = "Can we do it without changing the API?";
const ANSWER =
  "Yes, and without changing the API: the refusal text itself can say when the shop opens again. @Builder takes it, about 10 minutes, and the three checks run again. I drafted the answer to Ida Holm.";
const REPLY =
  "Yes. From the next version the refusal says when the shop opens again, for example: Closed. Opens tomorrow at 11:00.";
export const ASKED = "late:asked";

/** `detail` with the person's question about Ida Holm's comment, which the Lead reads. */
export const withQuestion = (detail: TaskDetail): TaskDetail => ({
  ...detail,
  messages: [
    ...detail.messages,
    {
      ...say(ASKED, "You", "15:07", QUESTION, { deliveries: [delivery("Lead", "Lead", "pickedUp", "15:07")] }),
      task: TASK,
      about: {
        label: "CRT-733",
        task: TASK,
        ticket: null,
        file: null,
        quote: { label: "Ida Holm", text: fromIda.text, task: TASK },
        place: "comment",
        of: fromIda.id,
      },
    },
  ],
});

/** `detail` once the Lead has answered the message `asked`, with a reply for Ida Holm to post. */
export function withAnswer(detail: TaskDetail, asked = ASKED): TaskDetail {
  const id = `${asked}:answer`;
  const answer = say(id, "Lead", "15:07", ANSWER, {
    replyTo: asked,
    proof: [proof("late-planned", "diff", "OrderService.cs", "planned")],
  });
  const messages = detail.messages.map((m) =>
    m.id === asked
      ? { ...m, deliveries: m.deliveries.map((d) => ({ ...d, state: "answered" as const, answer: id })) }
      : m,
  );
  const draft = draftOf(REPLY, { by: "Lead", role: "lead", atMs: at("15:07"), checked: null });
  return {
    ...detail,
    messages: [...messages, { ...answer, task: TASK }],
    comments: detail.comments?.map((c) => (c.id === fromIda.id ? { ...c, state: "replyWaits", draft } : c)),
  };
}

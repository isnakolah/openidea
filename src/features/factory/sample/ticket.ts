/** The page of a Jira ticket, as the design's Ticket screens show it. */
import { executeAction } from "@/platform/actions";
import type {
  JiraComment,
  JiraDossier,
  JiraIssue,
  JiraUser,
  Message,
  Mirror,
  MirrorPullRequest,
  TaskCard,
  TaskDetail,
  TicketNotes,
  TicketWork,
} from "@/platform/ipc";
import { now, setNow } from "../shared/format";
import { fromIda, fromNoor, lateOrders } from "./activity";
import { orders } from "./board";
import { comment as taskComment } from "./comments";
import { at } from "./people";
import type { Scene, Scenes } from "./current";
import { card, message, tableForTwo } from "./table";
import { checksOf, detailOf } from "./task-parts";

const SITE = "https://jira.example.org";
const NOW = "15:05";
const iso = (time: string, days = 0) => new Date(at(time, days)).toISOString();
const person = (name: string, displayName: string): JiraUser => ({ name, displayName, email: null });
const DANA = person("dana", "Dana");
const IDA = person("ida.holm", "Ida Holm");
const NOOR = person("noor.bakr", "Noor Bakr");

const TO_DO = { name: "To Do", category: "new" };
const IN_PROGRESS = { name: "In Progress", category: "indeterminate" };
const IN_REVIEW = { name: "In Review", category: "indeterminate" };
const DONE = { name: "Done", category: "done" };

function issue(key: string, summary: string, over: Partial<JiraIssue>): JiraIssue {
  return {
    key,
    id: key,
    url: `${SITE}/browse/${key}`,
    summary,
    type: "Story",
    status: TO_DO,
    priority: "High",
    components: [],
    labels: [],
    assignee: DANA,
    reporter: IDA,
    parent: null,
    epic: null,
    sprint: "Sprint 31",
    description: null,
    descriptionWiki: null,
    descriptionLossy: [],
    whatAndWhy: null,
    acceptance: [],
    questions: [],
    sections: [],
    transitions: [IN_PROGRESS, IN_REVIEW, DONE].map((to, i) => ({ id: String(11 + i), name: to.name, to })),
    created: iso("09:10", -6),
    updated: iso("13:05"),
    ...over,
  };
}

const comment = (id: string, key: string, author: JiraUser, created: string, markdown: string): JiraComment => ({
  id,
  author,
  created,
  updated: created,
  markdown,
  mentions: [],
  url: `${SITE}/browse/${key}?focusedCommentId=${id}#comment-${id}`,
});

const dossier = (of: JiraIssue, over: Partial<JiraDossier> = {}): JiraDossier => ({
  issue: of,
  comments: [],
  links: [],
  webLinks: [],
  attachments: [],
  me: "dana",
  readMs: at("15:04"),
  offline: null,
  ...over,
});

const file = (id: string, filename: string, size: number) => ({
  id,
  filename,
  mimeType: null,
  size,
  url: `${SITE}/secure/attachment/${id}/${filename}`,
  created: iso("16:20", -1),
  author: "Ida Holm",
});

const LONG_COMMENT = `Partly started orders are the hard case. If the starter is cooked and the main is not, who decides? This is what support sees today.

### What happens now

| Order | Guest can cancel | Refund | Calls a week |
| --- | --- | --- | --- |
| Placed, not accepted | In the app | Full | 2 |
| Accepted, nothing cooked | By phone only | Full | 6 |
| Partly cooked | By phone only | The shop decides | 3 |
| Ready or on its way | No | None | 1 |

### What I suggest

1. Let the guest cancel in the app until the kitchen accepts.
2. After that, show the shop's phone number and the order number.
3. For a partly cooked order, refund the dishes that were not started.

> A guest who cancels in the first two minutes should never have to call.
>
> Support review, March

Today the app answers a late cancel like this, which tells the guest nothing:

\`\`\`
POST /orders/1042/cancel
409 Conflict
{ "reason": "kitchen_started" }
\`\`\`

![cancel-flow.png](cancel-flow.png)
![support-calls-march.xlsx](support-calls-march.xlsx)`;

const CANCEL = "Guests can cancel an order";
const CANCEL_CRITERIA = [
  "A guest cancels before cooking starts",
  "The shop sees the cancellation at once",
  "A cancelled order is refunded in full",
  "An order being cooked cannot be cancelled",
];
const REPORT = "Refund report for shops";
const REPORT_CRITERIA = [
  "One row per refund",
  "It can be downloaded as CSV",
  "`GET /shops/{id}/refunds` leaves out what a guest cancelled under CRT-820 before it was paid",
];
const LATE = "Late orders are accepted after closing";
const LATE_CRITERIA = ["An order after closing is refused", "The guest is told the shop is closed"];

const tickets = (): Record<string, JiraDossier> => ({
  "CRT-820": dossier(
    issue("CRT-820", CANCEL, {
      description:
        "Guests sometimes order twice by mistake, or the plans change. Today they have to call the shop.\n\nLet a guest cancel an order from the order page until the kitchen starts cooking. After that the shop decides.",
      acceptance: CANCEL_CRITERIA,
    }),
    {
      comments: [
        comment("8200", "CRT-820", IDA, iso("16:22", -1), LONG_COMMENT),
        comment(
          "8201",
          "CRT-820",
          NOOR,
          iso("13:05"),
          "Support gets about ten of these calls a week. Before cooking starts would already cover most of them.",
        ),
      ],
      links: [
        { relation: "blocks", key: "CRT-806", summary: REPORT, status: IN_PROGRESS, url: `${SITE}/browse/CRT-806` },
      ],
      attachments: [file("901", "cancel-flow.png", 184_000), file("902", "support-calls-march.xlsx", 42_000)],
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
      acceptance: REPORT_CRITERIA,
      updated: iso("15:40", -1),
    }),
    {
      comments: [
        comment(
          "8060",
          "CRT-806",
          IDA,
          iso("15:40", -1),
          "First draft is up. The reason column is empty for refunds older than March.",
        ),
      ],
      links: [
        { relation: "is blocked by", key: "CRT-820", summary: CANCEL, status: TO_DO, url: `${SITE}/browse/CRT-820` },
      ],
    },
  ),
  "CRT-733": dossier(
    issue("CRT-733", LATE, {
      type: "Bug",
      status: IN_PROGRESS,
      description:
        "Trattoria Nove closes at 22:00. Last Friday three orders came in after that and were accepted. The kitchen had gone home.",
      acceptance: LATE_CRITERIA,
      updated: iso("15:00"),
    }),
    {
      comments: [
        comment("90210", "CRT-733", IDA, iso("15:02"), "Can the message tell guests when the shop opens again?"),
      ],
      readMs: at(NOW),
    },
  ),
});

const REPORT_BRANCH = "feature/CRT-806-refund-report";
const REPORT_PR: MirrorPullRequest = {
  id: 8812,
  title: "[CRT-806] Refund report for shops",
  url: "https://dev.azure.com/example/project/_git/repo/pullrequest/8812",
  status: "active",
  draft: true,
  source: REPORT_BRANCH,
  target: "main",
  approvals: 0,
};

const notes = (key: string, endpoints: [string, string, number][], files: string[]): TicketNotes => ({
  key,
  draft: null,
  draftingMs: null,
  touches: { endpoints: endpoints.map(([method, path, flows]) => ({ method, path, flows })), files, atMs: at("13:10") },
  lookingMs: null,
});

/** What Ida Holm and an agent did on CRT-806, linked by the Lead. */
function reportWork(): TicketWork[] {
  const work = (kind: TicketWork["kind"], target: string, title: string, over: Partial<TicketWork>): TicketWork => ({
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
    atMs: at("14:20"),
    why: "its branch names it",
    change: `found-${kind}`,
    ...over,
  });
  return [
    work("conversation", "refund-report", "Fill the reason of older refunds", {
      who: "Claude Code",
      provider: "claude",
      worktree: "/work/orders-CRT-806",
      state: "working",
      atMs: at("15:03"),
      why: "its worktree is named after it",
    }),
    work("branch", REPORT_BRANCH, REPORT_BRANCH, { why: "its name has the key" }),
    work("commits", "7d20c4e", "[CRT-806] List the refunds of a month", { count: 3, why: "the message names it" }),
    work("pullRequest", "8812", REPORT_PR.title, { url: REPORT_PR.url, state: "draft" }),
  ];
}

function ticketCard(id: number, key: string, title: string, over: Partial<Mirror> = {}): TaskCard {
  const mirror: Mirror = {
    kind: "assigned",
    key,
    status: "To Do",
    category: "new",
    issueType: "Story",
    assignee: "Dana",
    updated: iso("13:05"),
    pullRequests: [],
    gone: false,
    ...over,
  };
  return card(id, {
    title,
    state: mirror.category === "new" ? "planned" : "building",
    line: `${mirror.status} in Jira`,
    people: [],
    external: { provider: "Jira", label: key, url: `${SITE}/browse/${key}`, state: mirror.status, pending: null },
    mirror,
  });
}

const cancelCard = () => ticketCard(57, "CRT-820", CANCEL);
const reportCard = () =>
  ticketCard(58, "CRT-806", REPORT, {
    kind: "following",
    status: "In Progress",
    category: "indeterminate",
    issueType: "Task",
    assignee: "Ida Holm",
    pullRequests: [REPORT_PR],
  });
/** The team's task for CRT-733, which waits for one answer. Its last check is the ticket's second criterion. */
function late(): TaskDetail {
  const asked = {
    ...fromIda,
    doing: "The Lead picked it up. It changes the API, so it asks you: add opensAt to the refusal?",
    decision: "d52",
  };
  const of = lateOrders([fromNoor, asked]);
  const checks = of.checks.map((c, i) => (i === 2 ? { ...c, text: LATE_CRITERIA[1]! } : c));
  return { ...of, checks, decisions: orders().decisions.filter((d) => d.task === 52) };
}

/** The task the team made of CRT-820, and what Ida Holm and Noor Bakr wrote in the ticket. */
const cancelHanded = (): Partial<TaskDetail> => {
  const moment = now();
  const line = (id: string, author: string, text: string, over: Partial<Message> = {}) =>
    message(id, author, moment, text, { task: 57, ...over });
  return {
    goal: "A guest can cancel an order until the kitchen starts on it.",
    moves: [{ state: "planned", atMs: moment }],
    messages: [
      line("c1", "You", "Take this one."),
      line(
        "c2",
        "Lead",
        "I made its four acceptance criteria into checks. Before it is built I will ask you about partly started orders.",
      ),
      line("c3", "Factory", "Linked CRT-820. Jira shows it as yours, in progress.", { kind: "notice" }),
    ],
    comments: tickets()["CRT-820"]!.comments.map((c) =>
      taskComment(`jira:${c.id}`, "jira", c.author!.displayName, Date.parse(c.created!), c.markdown, { url: c.url }),
    ),
  };
};

function ticketScene(key: string, over: Partial<Scene> = {}): Scene {
  setNow(at(NOW));
  const base = tableForTwo();
  const task52 = late();
  const own = [cancelCard(), reportCard()];
  return {
    factory: {
      ...base,
      host: { ...base.host, asOfMs: at(NOW) },
      cards: [...base.cards.filter((c) => c.id !== 52), task52.card, ...own],
      decisions: [...base.decisions, ...task52.decisions],
      tickets: [
        notes(
          "CRT-820",
          [
            ["DELETE", "/orders/{id}", 0],
            ["GET", "/orders/{id}", 2],
          ],
          ["src/Orders/OrderService.cs", "src/Orders/OrdersController.cs", "src/Payments/RefundService.cs"],
        ),
        {
          ...notes("CRT-806", [["GET", "/shops/{id}/refunds", 1]], ["src/Payments/RefundReport.cs"]),
          work: reportWork(),
        },
        notes("CRT-733", [["POST", "/orders", 1]], ["src/Orders/OrderService.cs"]),
      ],
    },
    tasks: {
      57: detailOf(own[0]!, { checks: checksOf(CANCEL_CRITERIA) }),
      58: detailOf(own[1]!),
      52: task52,
    },
    tickets: tickets(),
    handed: { 57: cancelHanded },
    leadDrafts: {
      "CRT-820":
        "Summary so far: a guest can cancel until the kitchen starts on any dish, and partly started orders stay with the shop. I am handing this to the team with those four criteria.",
    },
    dark: true,
    open: async () => {
      await executeAction("factory.board.open");
      await executeAction("factory.ticket.open", { key });
    },
    ...over,
  };
}

const drafted = (): Scene => {
  const scene = ticketScene("CRT-820");
  const text = scene.leadDrafts!["CRT-820"]!;
  const factory = scene.factory!;
  return {
    ...scene,
    factory: {
      ...factory,
      tickets: factory.tickets!.map((t) => (t.key === "CRT-820" ? { ...t, draft: { text, atMs: at("15:04") } } : t)),
    },
  };
};

const offline = (): Scene => {
  const scene = ticketScene("CRT-820");
  for (const t of Object.values(scene.tickets!)) t.readMs = at("14:40");
  return { ...scene, jiraDown: "Could not connect to jira.example.org." };
};

const opened = (key: string, then: () => Promise<void>): Scene => {
  const scene = ticketScene(key);
  return {
    ...scene,
    open: async () => {
      await scene.open!();
      await then();
    },
  };
};

/** Opens the first comment that is folded, once the ticket was read. */
async function unfold() {
  for (let i = 0; i < 40; i++) {
    const fold = document.querySelector<HTMLElement>(
      "[data-ticket] li button[aria-expanded=false]:not([aria-haspopup])",
    );
    if (fold) return fold.click();
    // oxlint-disable-next-line no-await-in-loop -- waits for the page
    await new Promise((done) => setTimeout(done, 50));
  }
}

export const ticketScenes: Scenes = {
  Ticket: () => ticketScene("CRT-820"),
  TicketLong: () => opened("CRT-820", unfold),
  TicketHanded: () => opened("CRT-820", () => executeAction("factory.ticket.handOver", { task: 57 }).then(() => {})),
  TicketDraft: drafted,
  TicketLinked: () => ticketScene("CRT-733"),
  TicketFollow: () => ticketScene("CRT-806", { dark: false }),
  TicketOffline: offline,
};

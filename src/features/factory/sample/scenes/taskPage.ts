/** The page of one task at each step of its life, and where it stands still: `/?factory=Task` and the others. */
import type {
  Decision,
  FactorySnapshot,
  JiraDossier,
  JiraIssue,
  Message,
  PullRequest,
  Round,
  TaskCard,
  TaskCheck,
  TaskDetail,
  TaskWorkspace,
} from "@/platform/ipc";
import { at, builder1, busy, lead, reviewer, tester1 } from "../people";
import type { Scene, Scenes } from "../scene";
import { card, decision, tableForTwo } from "../table";
import { candidate, checksOf, delivery, detailOf, event, grant, proof, say } from "../task-parts";
import { placed } from "../task42";
import { place } from "./task";

const JIRA = "https://jira.example.com";
const LATE = "fix/CRT-733-refuse-late-orders";
const SERVICE = "src/Orders/OrderService.cs";

/** A ticket as Jira has it. `to`: the statuses its workflow lets it go to. */
const issue = (key: string, over: Partial<JiraIssue>, to: string[] = []): JiraIssue => ({
  key,
  id: key,
  url: `${JIRA}/browse/${key}`,
  summary: "",
  type: "Story",
  status: { name: "To Do", category: "new" },
  priority: "Medium",
  components: [],
  labels: [],
  assignee: null,
  reporter: null,
  parent: null,
  epic: null,
  description: null,
  descriptionWiki: null,
  descriptionLossy: [],
  whatAndWhy: null,
  acceptance: [],
  questions: [],
  sections: [],
  transitions: to.map((name, i) => ({ id: `${i + 1}`, name, to: { name, category: "indeterminate" } })),
  created: null,
  updated: null,
  ...over,
});

const person = (displayName: string) => ({ name: null, displayName, email: null });

/** The ticket as its page reads it: nothing but the ticket itself. */
const inJira = (read: JiraIssue): JiraDossier => ({
  issue: read,
  comments: [],
  links: [],
  webLinks: [],
  attachments: [],
  me: null,
  readMs: at("14:20"),
  offline: null,
});

const crt733 = (status: string, to: string[] = []) =>
  issue(
    "CRT-733",
    {
      summary: "Late orders are accepted after closing",
      type: "Bug",
      status: { name: status, category: status === "To Do" ? "new" : "indeterminate" },
      priority: "High",
      reporter: person("Ida Holm"),
      description:
        "Trattoria Nove closes at 22:00. Last Friday three orders came in after that and were accepted. The kitchen had gone home.",
      acceptance: ["An order after closing is refused", "The guest is told the shop is closed"],
    },
    to,
  );

/** A folder of its own beside the project, as the workflow names it. */
const worktree = (folder: string, branch: string): TaskWorkspace => ({
  state: "ready",
  path: `/dev/orders.worktrees/${folder}`,
  branch,
  note: null,
  running: null,
});

const round = (asked: string, askedAt: string): Round => ({
  number: 1,
  askedMs: at(askedAt),
  readyMs: null,
  asked: [asked],
  changed: [],
  rechecked: [],
  costUsd: null,
  quick: false,
});

const pull = (over: Partial<PullRequest> = {}): PullRequest => ({
  provider: "azureDevOps",
  id: 8768,
  url: "https://dev.azure.com/example/orders/_git/orders/pullrequest/8768",
  title: "[CRT-733] Refuse orders after closing",
  source: LATE,
  target: "main",
  state: "open",
  approvals: 0,
  rejections: 0,
  checks: "checks passed",
  threads: 1,
  candidate: "B",
  pushed: "7c1e04d",
  mergeCommit: null,
  openedMs: at("14:52"),
  checkedMs: at("15:02"),
  ...over,
});

const CHECKS = [
  "An order after closing is refused",
  "An order at closing time exactly is refused",
  "Open shops still accept orders",
];

const planned: Message[] = [
  say("p1", "You", "14:02", "Orders placed after a shop closes should be refused."),
  say("p2", "Lead", "14:03", "Planned as #52 with three checks. It starts when a Builder is free."),
];
const begun: Message[] = [
  ...planned,
  event("p3", "14:05", "**Moved to Building**"),
  say("p4", "Lead", "14:05", "@Builder build it in `OrderService`. Keep the response as it is.", {
    deliveries: [delivery("Builder-1", "Builder-1", "pickedUp", "14:05")],
  }),
];
const handedOver: Message[] = [
  ...begun,
  say("p5", "Builder-1", "14:31", "Orders after closing are refused now. @Tester it is ready.", {
    kind: "handoff",
    candidate: "A",
    deliveries: [delivery("Tester-1", "Tester-1", "pickedUp", "14:32")],
  }),
  event("p6", "14:32", "**Moved to Testing**", { candidate: "A" }),
];
const sentBack = say("p7", "Tester-1", "14:36", "@Builder an order at exactly closing time still goes through.", {
  kind: "result",
  candidate: "A",
});
const passed: Message[] = [
  ...handedOver,
  sentBack,
  say("p8", "Builder-1", "14:45", "It compares with the closing time itself now. @Tester please try again.", {
    kind: "handoff",
    candidate: "B",
  }),
  say("p9", "Tester-1", "14:51", "All three checks pass.", { kind: "result", candidate: "B" }),
  event("p10", "14:52", "**Moved to In Review**", { candidate: "B" }),
  say("p11", "Lead", "14:52", "Pull request 8768 is open. @Reviewer please read it.", {
    deliveries: [delivery("Reviewer", "Reviewer", "pickedUp", "14:53")],
  }),
  say("p12", "Reviewer", "14:58", "Simple, and nothing extra. One question on a line, not blocking."),
];

const tryA = candidate("A", 1, "2b90f3c", "Builder-1", "14:31", 3, 27, 2);
const tryB = candidate("B", 1, "7c1e04d", "Builder-1", "14:45", 3, 27, 2);

/** Task #52 on its way: what `of` says over what is always true of it. */
function late(
  time: string,
  status: string,
  of: Partial<TaskDetail> & { on?: Partial<TaskCard> },
  over: Partial<FactorySnapshot> = {},
): Scene {
  const { on, ...detail } = of;
  const checks = detail.checks ?? checksOf(CHECKS);
  const count = (state: TaskCheck["state"]) => checks.filter((c) => c.state === state).length;
  const scene = place({
    time,
    detail: detailOf(
      card(52, {
        title: "Refuse orders after closing",
        size: "small",
        ticket: "CRT-733",
        checksTotal: checks.length,
        checksPassed: count("passed"),
        checksFailed: count("failed"),
        ...on,
      }),
      {
        goal: "An order placed when the shop is closed is refused, and the guest is told so.",
        ticket: {
          key: "CRT-733",
          title: "Late orders are accepted after closing",
          kind: "Bug",
          url: `${JIRA}/browse/CRT-733`,
        },
        people: [lead],
        checks,
        ...detail,
      },
    ),
    over: {
      decisions: [],
      delegation: { ...tableForTwo().delegation, landing: { type: "pullRequest", target: null } },
      ...over,
    },
  });
  const to: Record<string, string[]> = { "To Do": ["In Progress"], "In Progress": ["Review"], Review: ["Testing"] };
  return { ...scene, tickets: { "CRT-733": inJira(crt733(status, to[status])) } };
}

const builder = placed(builder1, LATE, busy(52, "Refuse orders after closing", "14:05"));
const tester = placed(tester1, LATE, busy(52, "Refuse orders after closing", "14:32"));

const opensAt: Decision = decision("d52", "Add `opensAt` to the refusal?", at("15:03"), {
  kind: "choice",
  task: 52,
  why: "Ida Holm asks for the next opening time. It adds a field to `POST /orders`, and changes to the API are yours to decide.",
  options: [
    { id: "add", label: "Add it", detail: null, recommended: true },
    { id: "keep", label: "Keep as is", detail: null, recommended: false },
  ],
});

const WAITING = [
  "A full shop offers the waiting list",
  "The first in line is told when a table frees up",
  "A guest can leave the list",
  "Nobody is told twice",
];
const QUEUE = "src/Waiting/QueueRules.cs";

/** Task #49 in Building since 11:20, with one check that passed in its first try. */
const waitingList = (of: Partial<TaskDetail>, on: Partial<TaskCard> = {}): TaskDetail =>
  detailOf(
    card(49, {
      title: "Waiting list",
      state: "building",
      line: "Writing the queue rules",
      people: ["Builder-1"],
      sinceMs: at("11:20"),
      checksTotal: 4,
      checksPassed: 1,
      candidate: "A",
      costUsd: 2.2,
      ...on,
    }),
    {
      goal: "When a shop is full, guests can wait in line and are told when a table is free.",
      people: [lead, placed(builder1, "task/task-49", busy(49, "Writing the queue rules", "11:20"))],
      checks: checksOf(WAITING, ["passed"], "A"),
      candidates: [candidate("A", 1, "91d3c5e", "Builder-1", "12:10", 2, 64, 3, { state: "returned" })],
      rounds: [round("The waiting list", "11:20")],
      workspace: worktree("task-49", "task/task-49"),
      ...of,
      messages: [
        say("w1", "Lead", "09:40", "Planned as #49. When a shop is full, guests can wait in line."),
        event("w2", "11:20", "**Moved to Building**"),
        say("w3", "Lead", "11:20", "@Builder this one is yours.", {
          deliveries: [delivery("Builder-1", "Builder-1", "pickedUp", "11:20")],
        }),
        say("w4", "Tester-1", "12:20", "A full shop offers the list. The rest is not built yet.", {
          kind: "result",
          candidate: "A",
        }),
        ...(of.messages ?? []),
      ],
    },
  );

const mergeAsked: Decision = decision(
  "merge-49-A-1",
  "The same lines were changed on main too. Which ones stay?",
  at("12:44"),
  {
    kind: "stuck",
    task: 49,
    why: `main moved on while #49 was built, and both changed the same lines in \`${QUEUE}\`. Open the merge in the task to choose line by line, or let the Builder do it.`,
    options: [
      {
        id: "builder",
        label: "Let the Builder do it",
        detail: "It brings both together and hands it over again.",
        recommended: true,
      },
      {
        id: "merged",
        label: "I merged it",
        detail: "In the task's own files. It is checked again before it lands.",
        recommended: false,
      },
    ],
  },
);

const DEPOSIT = "src/Payments/DepositRules.cs";
const depositAsked: Decision = decision("grant-deposit", "Allow a change to a payment rule?", at("12:44"), {
  task: 50,
  why: "A deposit is held when the table is booked, not when the guest arrives. Payment rules are yours to decide.",
  impact: ["Only for this task.", "Other work goes on while this waits."],
  options: [
    { id: "allow", label: "Allow for this task", detail: null, recommended: false },
    { id: "decline", label: "Decline", detail: "The task goes on without it.", recommended: false },
  ],
  blocks: [50],
});

export const taskPageScenes: Scenes = {
  TaskPlanned: () => late("14:04", "To Do", { messages: planned }),
  TaskBuilding: () =>
    late("14:20", "In Progress", {
      on: { state: "building", people: ["Builder-1"], sinceMs: at("14:05"), costUsd: 0.78, line: `Writing ${SERVICE}` },
      people: [lead, builder],
      rounds: [round("Refuse orders after closing", "14:05")],
      workspace: worktree("CRT-733", LATE),
      messages: begun,
    }),
  TaskFailed: () =>
    late("14:37", "In Progress", {
      on: { state: "testing", people: ["Tester-1"], sinceMs: at("14:32"), costUsd: 1.56, candidate: "A" },
      people: [lead, tester],
      rounds: [round("Refuse orders after closing", "14:05")],
      candidates: [tryA],
      checks: checksOf(CHECKS, ["passed", "failed"], "A", {
        0: { test: "OrderServiceShould.RefuseAfterClosing" },
        1: { note: "Got 201, expected 409. Sent back to the Builder", expected: "409 Conflict" },
      }),
      workspace: worktree("CRT-733", LATE),
      messages: [...handedOver, sentBack],
    }),
  Task: () =>
    late(
      "15:06",
      "In Progress",
      {
        on: {
          state: "needsYou",
          people: ["Reviewer"],
          sinceMs: at("15:03"),
          costUsd: 2.6,
          candidate: "B",
          pullRequest: pull(),
        },
        people: [lead, builder1, tester1, reviewer],
        rounds: [round("Refuse orders after closing", "14:05")],
        candidates: [
          { ...tryA, state: "replaced" },
          { ...tryB, state: "passed" },
        ],
        checks: checksOf(CHECKS, ["passed", "passed", "passed"], "B", {
          0: {
            test: "OrderServiceShould.RefuseAfterClosing",
            proof: [proof("late-order", "log", "The refused order", "POST /orders answers 409")],
          },
          1: { test: "OrderServiceShould.RefuseAtClosingTime" },
        }),
        workspace: worktree("CRT-733", LATE),
        messages: passed,
      },
      { decisions: [opensAt] },
    ),
  TaskDone: () =>
    late("15:31", "Review", {
      on: {
        state: "done",
        sinceMs: at("15:30"),
        costUsd: 2.91,
        candidate: "C",
        version: 8,
        returns: 1,
        pullRequest: pull({ state: "merged", threads: 0, candidate: "C", mergeCommit: "e5a7710", pushed: "c40d9aa" }),
      },
      people: [lead, builder1, tester1, reviewer],
      rounds: [round("Refuse orders after closing", "14:05")],
      candidates: [
        { ...tryA, state: "replaced" },
        { ...tryB, state: "replaced" },
        candidate("C", 1, "c40d9aa", "Builder-1", "15:14", 4, 33, 4, { state: "integrated" }),
      ],
      checks: checksOf(
        [...CHECKS, "The refusal says when the shop opens again"],
        ["passed", "passed", "passed", "passed"],
        "C",
      ),
      timeMs: 88 * 60_000,
      landing: {
        version: 8,
        commit: "e5a7710",
        branch: "main",
        atMs: at("15:30"),
        candidate: "C",
        rechecked: 4,
        suitePassed: null,
        suiteTotal: null,
        recoveryKept: true,
      },
      workspace: { state: "reclaimed", path: null, branch: LATE, note: null, running: null },
      messages: [
        ...passed,
        say("p13", "Tester-1", "15:21", "All four checks pass.", { kind: "result", candidate: "C" }),
        event("p14", "15:30", "**Merged into main** · e5a7710", { kind: "landed", candidate: "C" }),
        say("p15", "Lead", "15:30", "Merged as Version 8. It took 1 h 28 min and was sent back once."),
      ],
    }),
  Permission: () =>
    place({
      time: "12:46",
      detail: detailOf(
        card(50, {
          title: "Card deposits",
          state: "needsYou",
          people: ["Builder-1"],
          sinceMs: at("12:44"),
          checksTotal: 4,
          checksPassed: 2,
          candidate: "A",
          costUsd: 2.2,
        }),
        {
          goal: "Shops can ask for a deposit so that no-shows cost less.",
          people: [lead, placed(builder1, "task/task-50", { state: "waiting", task: 50 })],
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
          candidates: [candidate("A", 1, "3af8e10", "Builder-1", "12:20", 3, 41, 6, { state: "returned" })],
          rounds: [round("Card deposits", "11:20")],
          grants: [grant("deposit", 50, "Builder-1", DEPOSIT, "The deposit has to be held at booking.", "12:43")],
          workspace: worktree("task-50", "task/task-50"),
          messages: [
            say("c1", "Lead", "09:40", "Planned as #50. Shops can ask for a deposit so that no-shows cost less."),
            event("c2", "11:20", "**Moved to Building**"),
            say(
              "c3",
              "Builder-1",
              "12:42",
              "@Lead the deposit has to be held at booking. That changes a payment rule, so I stopped before touching it.",
              { deliveries: [delivery("Lead", "Lead", "pickedUp", "12:43")] },
            ),
            say("c4", "Lead", "12:44", "@You allow a change to a payment rule?", { decision: "grant-deposit" }),
          ],
        },
      ),
      over: { decisions: [depositAsked] },
    }),
  Stuck: () =>
    place({
      time: "12:44",
      detail: waitingList({ silence: { member: "Builder-1", sinceMs: at("12:38"), restarts: 0 } }),
      over: { decisions: [] },
    }),
  Merge: () =>
    place({
      time: "12:46",
      detail: waitingList(
        {
          conflict: { branch: "main", files: [QUEUE], atMs: at("12:26"), withPerson: true },
          messages: [
            say("w5", "Lead", "12:44", "@You the same lines were changed on main too. Which ones stay?", {
              decision: mergeAsked.id,
            }),
          ],
        },
        { state: "needsYou", sinceMs: at("12:44") },
      ),
      over: { decisions: [mergeAsked] },
    }),
  TicketHanded: () => {
    const scene = place({
      time: "15:07",
      detail: detailOf(
        card(57, {
          title: "Guests can cancel an order",
          line: "The Lead is writing its checks",
          ticket: "CRT-820",
          checksTotal: 4,
          fresh: true,
        }),
        {
          goal: "A guest can cancel an order until the kitchen starts on it.",
          ticket: {
            key: "CRT-820",
            title: "Guests can cancel an order",
            kind: "Story",
            url: `${JIRA}/browse/CRT-820`,
          },
          people: [lead],
          checks: checksOf([
            "A guest cancels before cooking starts",
            "The shop sees the cancellation at once",
            "A cancelled order is refunded in full",
            "An order being cooked cannot be cancelled",
          ]),
          messages: [
            say("h1", "You", "15:06", "Take this one."),
            say(
              "h2",
              "Lead",
              "15:07",
              "I made its four acceptance criteria into checks. Before it is built I will ask you about partly started orders.",
            ),
          ],
        },
      ),
      over: { decisions: [] },
    });
    return {
      ...scene,
      tickets: {
        "CRT-820": inJira(
          issue("CRT-820", {
            summary: "Guests can cancel an order",
            reporter: person("Noor Bakr"),
            description:
              "Guests call the shop when they change their mind. Let them cancel by themselves until cooking starts.",
            acceptance: ["A guest cancels before cooking starts", "A cancelled order is refunded in full"],
          }),
        ),
      },
    };
  },
};

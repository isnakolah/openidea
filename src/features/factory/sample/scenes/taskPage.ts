/**
 * The page of one task at each step of its life, and where it stands still: `/?factory=Task` and the
 * others. #52 is the task the other pages show too; what is said on it stands in `../activity`.
 */
import { executeAction } from "@/platform/actions";
import { setInvokeRoute } from "@/platform/tauriCore";
import type {
  Decision,
  FactoryFlowRun,
  JiraDossier,
  JiraIssue,
  Member,
  Round,
  TaskCard,
  TaskComment,
  TaskDetail,
  TaskUse,
  TaskWorkspace,
} from "@/platform/ipc";
import { useWebRunConfigs } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import {
  BASE,
  deposits,
  fromIda,
  LATE,
  lateOrders,
  lateOrdersFailed,
  noteOnNow,
  fromNoor,
  orders,
  SERVICE,
} from "../activity";
import { orderFile, orderFileAt, orderPatches } from "../changes";
import { flowScenes } from "../flows";
import { at, builder1, busy, tester1 } from "../people";
import type { Scene, Scenes } from "../current";
import { card, decision } from "../table";
import { LATE_TREE, putFiles, treeOf } from "../task-files";
import { candidate, checksOf, delivery, detailOf, event, proof, say } from "../task-parts";
import { putSessions, type SampleStep } from "../task-sessions";
import { sessionOf } from "../task42";
import { failedUsageDetail, lateUse } from "../usage";

const JIRA = "https://jira.example.org";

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
      sprint: "Sprint 31",
      description:
        "Trattoria Nove closes at 22:00. Last Friday three orders came in after that and were accepted. The kitchen had gone home.",
      acceptance: ["An order after closing is refused", "The guest is told the shop is closed"],
    },
    to,
  );

/** A folder of its own beside the project, as the workflow names it. */
const worktree = (folder: string, branch: string): TaskWorkspace => ({
  state: "ready",
  path: treeOf(folder),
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

export interface Page {
  time: string;
  detail: TaskDetail;
  /** Who is with the task now. */
  member?: Member;
  /** What they did so far, to watch it live. */
  did?: { since: string; steps: SampleStep[] };
  tickets?: Record<string, JiraDossier>;
  flowRuns?: Record<string, FactoryFlowRun>;
}

/** The work with `detail` on it, opened on its page. */
export function page({ time, detail, member, did, ...rest }: Page): Scene {
  const task = detail.card.id;
  const project = orders([detail]);
  setNow(at(time));
  return {
    factory: {
      ...project,
      host: { ...project.host, asOfMs: at(time) },
      members: project.members.map((m) => (m.name === member?.name ? { ...m, ...member } : m)),
    },
    tasks: { [task]: detail },
    beside: { 49: () => waitingList({}), 50: cardDeposits },
    texts: orderPatches,
    dark: true,
    ...rest,
    open: async () => {
      setNow(at(time));
      putFiles({ [SERVICE]: orderFile });
      if (member?.session && did) {
        const { name, session } = member;
        await putSessions([
          { ...did, name, id: session, task, title: detail.card.title, branch: detail.workspace.branch ?? "" },
        ]);
      }
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task });
    },
  };
}

const NEXT: Record<string, string[]> = {
  "To Do": ["In Progress"],
  "In Progress": ["Review"],
  Review: ["Testing"],
};
const TESTED = "OrderServiceShould.RefuseAfterClosing";
const AT_CLOSING = "OrderServiceShould.RefuseAtClosingTime";

/** Ida Holm asks in the ticket, and nobody has taken it up yet. */
const asks: TaskComment = { ...fromIda, state: "new", doing: null, decision: null };

/** #52, with the ticket in `status`. The flows are those of its Flows view. */
function late(
  time: string,
  status: string,
  of: TaskDetail,
  {
    on,
    member,
    did,
    flow,
    ...over
  }: Partial<TaskDetail> & { on?: Partial<TaskCard>; member?: Member; did?: Page["did"]; flow?: Scene },
): Scene {
  return page({
    time,
    member,
    did,
    detail: {
      ...of,
      workspace: worktree("CRT-733", LATE),
      rounds: [round("Refuse orders after closing", "14:05")],
      ...over,
      flows: flow?.tasks?.[52]?.flows ?? [],
      card: { ...of.card, size: "small", ...on },
    },
    flowRuns: flow?.flowRuns,
    tickets: { "CRT-733": inJira(crt733(status, NEXT[status])) },
  });
}

// By 14:20 the Builder has the check, and the line that accepts the order still reads the clock again.
const unfinished = (text: string) => text.replace("return Accept(order, now);", "return Accept(order, clock.Now);");

/** What is written by then: the first of the files it hands over as try A. */
export const written = orderPatches["52:A"]!.split(/^(?=diff --git )/m)[0]!.replace(
  /^-(.*return Accept\(order, clock\.Now\);)\n\+.*\n/m,
  " $1\n",
);

/** `SERVICE` where the work started and as it is in the worktree, for the diff viewer. */
export function serveUnfinished() {
  putFiles({ [SERVICE]: unfinished(orderFile.replace("now >= shop", "now > shop")) }, LATE_TREE);
  setInvokeRoute((command, args) =>
    command === "vcs_file_at" && (args as { path?: string }).path?.endsWith(SERVICE)
      ? Promise.resolve(orderFileAt(SERVICE, BASE))
      : null,
  );
}

/** What the first `turns` turns of `of` used, with `more` tokens in the last of them. */
export function used(of: TaskUse, turns: number, more: number, usd: number): TaskUse {
  const order = of.sessions.flatMap((s) => s.turns.map((t) => t.startedMs)).sort((a, b) => a - b);
  const last = order[turns - 1]!;
  const sessions = of.sessions
    .map((s) => ({
      ...s,
      turns: s.turns
        .filter((t) => t.startedMs <= last)
        .map((t) =>
          t.startedMs === last && t.tokens ? { ...t, tokens: { ...t.tokens, fresh: t.tokens.fresh + more } } : t,
        ),
    }))
    .filter((s) => s.turns.length);
  return { ...of, sessions, costUsd: usd };
}

export const at52 = (member: Member, since: string): Member => ({
  ...member,
  ...busy(52, "Refuse orders after closing", since),
  session: sessionOf(member.name),
});

/** What the Builder did by 14:20, and the Tester by 14:37. */
export const BUILDS: SampleStep[] = [
  { title: "Read how an order is accepted", command: "rg ClosesAt src" },
  {
    title: "Refuse an order after closing",
    file: SERVICE,
    line: 57,
    was: "    if (shop.IsAway)\n",
    wrote: `    var now = clock.Now;\n    if (now > shop.ClosesAt)\n        return Refuse("Shop is closed");\n    if (shop.IsAway)\n`,
    running: true,
  },
];
export const TESTS: SampleStep[] = [
  { title: "Order after closing", command: "dotnet test --filter RefuseAfterClosing" },
  { title: "Order at closing time exactly", command: "dotnet test --filter RefuseAtClosingTime" },
];

const WAITING = [
  "A full shop offers the waiting list",
  "The first in line is told when a table frees up",
  "A guest can leave the list",
  "Nobody is told twice",
];

/** Task #49 in Building since 11:20, with one check that passed. */
export const waitingList = (of: Partial<TaskDetail>, on: Partial<TaskCard> = {}): TaskDetail =>
  detailOf(
    card(49, {
      title: "Waiting list",
      state: "building",
      line: "Writing the queue rules",
      people: ["Builder-1"],
      sinceMs: at("11:20"),
      checksTotal: 4,
      checksPassed: 1,
      costUsd: 2.2,
      ...on,
    }),
    {
      goal: "When a shop is full, guests can wait in line and are told when a table is free.",
      checks: checksOf(WAITING, ["passed"], "A"),
      rounds: [round("The waiting list", "11:20")],
      workspace: worktree("task-49", "task/task-49"),
      moves: [
        { state: "planned", atMs: at("09:40") },
        { state: "building", atMs: at("11:20") },
      ],
      messages: [
        say(
          "w1",
          "Lead",
          "09:40",
          "Planned as #49. When a shop is full, guests can wait in line and are told when a table is free.",
        ),
        say("w2", "Lead", "11:20", "@Builder this one is yours.", {
          deliveries: [delivery("Builder-1", "Builder-1", "pickedUp", "11:20")],
        }),
      ],
      ...of,
    },
  );

const mergeAsked: Decision = decision("merge-49-A-1", "Main changed the same line. Which one stays?", at("12:44"), {
  kind: "stuck",
  task: 49,
  why: "Ida Holm changed line 41 of `QueueRules.cs` on main 20 minutes ago. The task changes it too.",
  options: [
    {
      id: "open",
      label: "Open the Merge",
      detail: "You choose line by line, in the task's own files.",
      recommended: true,
    },
    {
      id: "takeBranch",
      label: "Take Main",
      detail: "The Builder keeps what main has, wherever both changed the same lines.",
      recommended: false,
    },
    {
      id: "takeTask",
      label: "Take the Task's",
      detail: "The Builder keeps what the task has, wherever both changed the same lines.",
      recommended: false,
    },
  ],
  blocks: [49],
});

export const taskPageScenes: Scenes = {
  TaskPlanned: () => {
    const of = lateOrdersFailed();
    return late("14:04", "To Do", of, {
      on: { state: "planned", people: [], candidate: null, checksPassed: 0, checksFailed: 0, sinceMs: at("14:02") },
      messages: of.messages.slice(0, 3),
      moves: of.moves!.slice(0, 1),
      checks: checksOf(of.checks.map((c) => c.text)),
      candidates: [],
      rounds: [],
      comments: [{ ...asks, atMs: at("14:03") }],
      workspace: { ...worktree("CRT-733", LATE), state: "none", path: null, branch: null },
    });
  },
  TaskBuilding: () => {
    const of = lateOrdersFailed();
    const scene = late("14:20", "In Progress", of, {
      on: {
        state: "building",
        people: ["Builder-1"],
        candidate: null,
        checksPassed: 0,
        checksFailed: 0,
        sinceMs: at("14:05"),
        costUsd: 0.78,
      },
      member: { ...at52(builder1, "14:05"), activity: `Writing ${SERVICE}` },
      did: {
        since: "14:05",
        steps: BUILDS,
      },
      messages: of.messages.slice(0, 5),
      moves: of.moves!.slice(0, 2),
      checks: checksOf(of.checks.map((c) => c.text)),
      candidates: [],
      comments: [{ ...asks, atMs: at("14:12") }],
      usage: used(failedUsageDetail().usage!, 7, 8_000, 0.78),
    });
    return {
      ...scene,
      texts: { ...orderPatches, "52:work": written },
      open: async () => {
        serveUnfinished();
        await scene.open?.();
      },
    };
  },
  TaskFailed: () => {
    const of = lateOrdersFailed();
    return late("14:37", "In Progress", of, {
      on: { costUsd: 1.56 },
      member: at52(tester1, "14:32"),
      did: {
        since: "14:32",
        steps: TESTS,
      },
      flow: flowScenes.Flow!(),
      checks: of.checks.map((c, i) => (i === 0 ? { ...c, test: TESTED } : c)),
      comments: [{ ...asks, atMs: at("14:37") }],
      usage: failedUsageDetail().usage,
    });
  },
  Task: () => {
    const of = lateOrders();
    return late("15:06", "In Progress", of, {
      on: { costUsd: 2.6 },
      flow: flowScenes.FlowLight!(),
      checks: tested(of),
      usage: lateUse(),
    });
  },
  TaskDone: () => {
    const of = lateOrders([
      noteOnNow,
      { ...fromNoor, thread: "resolved", state: "closed" },
      { ...fromIda, state: "answered", doing: null },
    ]);
    const checks = [
      ...tested(of),
      ...checksOf(["The refusal says when the shop opens again"], ["passed"], "C", {
        0: { test: "OrderServiceShould.SayWhenItOpens" },
      }).map((c) => ({ ...c, id: "check-4", by: "Tester-1", atMs: at("15:21") })),
    ];
    const { pullRequest } = of.card;
    const scene = late("15:31", "Review", of, {
      on: {
        state: "done",
        people: [],
        sinceMs: at("15:30"),
        costUsd: 2.91,
        candidate: "C",
        version: 8,
        returns: 1,
        checksTotal: 4,
        checksPassed: 4,
        pullRequest: {
          ...pullRequest!,
          state: "merged",
          threads: 0,
          candidate: "C",
          mergeCommit: "e5a7710",
          pushed: "c40d9aa",
        },
      },
      flow: flowScenes.FlowLight!(),
      decisions: of.decisions.map((d) => ({ ...d, state: "answered", answer: "add", answeredMs: at("15:07") })),
      checks: checks.map((c) => ({ ...c, candidate: "C" })),
      candidates: [
        ...of.candidates.map((c) => ({ ...c, state: "replaced" as const })),
        candidate("C", 1, "c40d9aa", "Builder-1", "15:14", 4, 33, 4, { state: "integrated" }),
      ],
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
      moves: [...of.moves!, { state: "done", atMs: at("15:30") }],
      usage: used(lateUse(), 22, 49_000, 2.91),
      messages: [
        ...of.messages,
        say("a12", "Builder-1", "15:14", "The refusal carries `opensAt` now. @Tester again please.", {
          kind: "handoff",
          candidate: "C",
        }),
        say("a13", "Tester-1", "15:21", "All four checks pass.", { kind: "result", candidate: "C" }),
        event("a14", "15:30", "Pull request 8768 was merged in Azure DevOps. The card moved to Done by itself."),
        say(
          "a15",
          "Lead",
          "15:30",
          "Merged as Version 8. It took 1 h 28 min and was sent back once. CRT-733 is closed and Ida has her answer.",
        ),
        event("a16", "15:31", "Worktree `CRT-733` removed, 1.3 GB freed. The branch is merged."),
      ],
    });
    return {
      ...scene,
      open: async () => {
        // The app of the main checkout, which holds the merged work, can be started.
        useWebRunConfigs.setState({
          configs: [{ id: "npm:dev", name: "dev", url: "http://localhost:5174/", running: false }],
        });
        await scene.open?.();
      },
    };
  },
  Permission: () => page({ time: "12:46", detail: cardDeposits() }),
  Stuck: () =>
    page({
      time: "12:44",
      member: {
        ...builder1,
        ...busy(49, "Writing the queue rules", "12:38"),
        state: "notAnswering",
        session: sessionOf("Builder-1"),
      },
      did: {
        since: "11:20",
        steps: [
          { title: "Read how a table frees up", command: "rg FreedAt src" },
          {
            title: "Write the queue rules",
            file: "src/Waiting/QueueRules.cs",
            line: 41,
            wrote: "    public Guest? Next(Shop shop) => shop.Waiting.MinBy(guest => guest.JoinedAt);\n",
            running: true,
          },
        ],
      },
      detail: waitingList({ silence: { member: "Builder-1", sinceMs: at("12:38"), restarts: 0 } }),
    }),
  Merge: () =>
    page({
      time: "12:46",
      detail: waitingList(
        {
          conflict: { branch: "main", files: ["src/Waiting/QueueRules.cs"], atMs: at("12:26"), withPerson: true },
          decisions: [mergeAsked],
        },
        { state: "needsYou", sinceMs: at("12:44") },
      ),
    }),
};

/** #50, stopped before it changes a payment rule. */
function cardDeposits(): TaskDetail {
  const of = deposits();
  return {
    ...of,
    card: { ...of.card, costUsd: 2.2 },
    rounds: [round("Card deposits", "11:20")],
    workspace: worktree("task-50", "task/task-50"),
  };
}

/** The checks of #52 with the tests that prove them, as the Tester found them at 14:51. */
export function tested({ checks }: TaskDetail) {
  const answer = proof("late-order", "log", "The refused order", "POST /orders answers 409");
  return checks.map((c, i) => ({
    ...c,
    test: [TESTED, AT_CLOSING][i],
    by: "Tester-1",
    atMs: at("14:51"),
    proof: i === 0 ? [answer] : [],
  }));
}

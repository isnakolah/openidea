/**
 * The shared story of a factory that works in several repositories: `orders` is home, and a task may lie in one of the
 * others. All of it is made up. Scenes take it and add to it.
 */
import type { FactorySnapshot, JiraDossier, Member, TaskCard, TaskDetail } from "@/platform/ipc";
import { HOME, type InRepository, type RepositoryId, type RepositorySummary } from "../shared/repositoryTypes";
import type { Brief, BriefRow, WithBrief } from "../task/brief/types";
import type { InParts } from "../task/parts/types";
import { orders } from "./board";
import { at, busy, member } from "./people";
import { repository } from "./repositories";
import { draftedReview, REVIEW } from "./review";
import { card } from "./table";
import { checksOf, detailOf } from "./task-parts";
import {
  CANCEL as CANCEL_TITLE,
  CANCEL_CRITERIA,
  cancelHanded,
  dossier,
  IDA,
  IN_PROGRESS,
  issue,
  NOOR,
  SITE,
  TO_DO,
} from "./ticket";

type Placed = TaskCard & InRepository & InParts;

/** Tasks of the story by their number. */
export const CANCEL = 57;
export const REFUND = 58;
export const DEPOSIT = 59;
export const EVENT = 61;
export const CANCEL_UNTIL = 62;
export const TAKE_OFF = 63;
export const KITCHEN = 64;
export const EMAIL = 47;
/** Two cards of the orders board that make room for the story's numbers. */
const MOVED: Readonly<Record<number, number>> = { 60: CANCEL, 62: 66, [REVIEW]: 67 };

export const TREES: Readonly<Record<number, { path: string; branch: string }>> = {
  [REFUND]: { path: "/dev/payments.worktrees/CRT-840", branch: "fix/CRT-840-receipt-currency" },
  [KITCHEN]: { path: "/dev/kitchen-screen.worktrees/CRT-851", branch: "feature/CRT-851-type-size" },
  [EVENT]: { path: "/dev/shared-contracts.worktrees/CRT-831", branch: "feature/CRT-831-order-cancelled" },
};

export function repositories(): RepositorySummary[] {
  const npm = { ...repository("kitchen-screen").terms, build: "npm run build", tests: "npm test" };
  const own = repository(HOME).terms;
  return [
    repository(HOME, {
      name: "orders",
      home: true,
      root: "/dev/orders",
      worktrees: "/dev/orders.worktrees",
      remote: "https://dev.azure.com/example/project/_git/orders",
      terms: {
        ...own,
        build: "dotnet build orders.sln",
        tests: "dotnet test tests/Orders.Tests",
        builders: 3,
        testers: 2,
      },
      buildersNow: 4,
      testersNow: 1,
    }),
    repository("payments", { cloned: true, buildersNow: 1 }),
    repository("shared-contracts"),
    repository("kitchen-screen", { terms: npm, testersNow: 1 }),
    // Only read so far: nobody works there.
    repository("notify", { work: "readOnly" }),
    repository("loyalty", { work: "readOnly", root: null, worktrees: null, landing: { type: "unknown" } }),
    repository("menu", { work: "readOnly", root: null, worktrees: null, landing: { type: "unknown" } }),
  ];
}

const placed = (id: number, where: RepositoryId | null, over: Partial<TaskCard> & InParts): Placed => ({
  ...card(id, { priority: "normal", size: "small", ...over }),
  repository: where,
});

export const refundCard = (over: Partial<TaskCard> = {}): Placed =>
  placed(REFUND, "payments", {
    title: "Right currency on refund receipts",
    ticket: "CRT-840",
    state: "building",
    line: "Changing the receipt",
    people: ["Builder-5"],
    checksTotal: 2,
    order: -1,
    sinceMs: at("14:57"),
    ...over,
  });

export const kitchenCard = (over: Partial<TaskCard> = {}): Placed =>
  placed(KITCHEN, "kitchen-screen", {
    title: "Bigger type on the kitchen list",
    ticket: "CRT-851",
    state: "testing",
    line: "Looking at it on the real screen size",
    people: ["Tester-2"],
    checksTotal: 2,
    checksPassed: 1,
    candidate: "A",
    order: -1,
    sinceMs: at("15:00"),
    ...over,
  });

export const depositCard = (over: Partial<TaskCard> = {}): Placed =>
  placed(DEPOSIT, null, {
    title: "Total is wrong with a deposit",
    ticket: "CRT-846",
    state: "building",
    line: "Looking at the order page",
    checksTotal: 1,
    sinceMs: at("14:52"),
    ...over,
  });

/** What CRT-820 is split into: the other two start once the event has landed. */
export const cancelParts = (): Placed[] => [
  placed(EVENT, "shared-contracts", {
    title: "An event for a cancelled order",
    ticket: "CRT-831",
    partOf: CANCEL,
    state: "building",
    line: "Adding OrderCancelled",
    people: ["Builder-6"],
    order: -2,
    checksTotal: 2,
    sinceMs: at("15:04"),
  }),
  placed(CANCEL_UNTIL, null, {
    title: "Cancel until the kitchen starts",
    ticket: "CRT-832",
    partOf: CANCEL,
    order: 10,
    size: "medium",
    checksTotal: 3,
    after: [EVENT],
  }),
  placed(TAKE_OFF, "kitchen-screen", {
    title: "Take a cancelled order off the screen",
    ticket: "CRT-833",
    partOf: CANCEL,
    order: 11,
    checksTotal: 1,
    after: [EVENT],
  }),
];

/** CRT-820 once its brief was approved. */
export const cancelParent = (over: Partial<TaskCard> & InParts = {}): Placed =>
  placed(CANCEL, null, {
    title: CANCEL_TITLE,
    ticket: "CRT-820",
    external: {
      provider: "Jira",
      label: "CRT-820",
      url: `${SITE}/browse/CRT-820`,
      state: IN_PROGRESS.name,
      pending: null,
    },
    state: "building",
    line: "3 sub-tasks, shared-contracts first",
    priority: "high",
    size: "large",
    order: -3,
    sinceMs: at("15:04"),
    parts: { total: 3, done: 0, building: 1 },
    ...over,
  });

const working = (
  role: "builder" | "tester",
  number: number,
  task: number,
  doing: string,
  since: string,
  where: RepositoryId,
) => {
  const tree = TREES[task]!;
  const one: Member & InRepository = {
    ...member(role, number, { ...busy(task, doing, since), worktree: tree.path, branch: tree.branch }),
    repository: where,
  };
  return one;
};

/** The orders board with work in three other repositories. */
export function reposOrders(over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const base = orders();
  const cards = base.cards.map(
    (c): Placed => ({
      ...c,
      id: MOVED[c.id] ?? c.id,
      ...(c.id === EMAIL && { repository: "notify" }),
    }),
  );
  const several = {
    ...base,
    cards: [...cards, refundCard(), kitchenCard()],
    members: [
      ...base.members,
      working("builder", 5, REFUND, "Changing the receipt", "14:57", "payments"),
      working("tester", 2, KITCHEN, "Looking at it on the real screen size", "15:00", "kitchen-screen"),
    ],
    repositories: repositories(),
    ...over,
  };
  return several;
}

/** The same board after CRT-820 was split: the first of its three sub-tasks is being built. */
export function splitOrders(parent: Partial<TaskCard> & InParts = {}): FactorySnapshot {
  const base = reposOrders();
  return {
    ...base,
    cards: [...base.cards.map((c) => (c.id === CANCEL ? cancelParent(parent) : c)), ...cancelParts()],
    members: [...base.members, working("builder", 6, EVENT, "Adding OrderCancelled", "15:04", "shared-contracts")],
  };
}

/** The colleague's pull request under the number it has here. */
export function reposReview(): TaskDetail {
  const detail = draftedReview();
  return { ...detail, card: { ...detail.card, id: MOVED[REVIEW]!, order: 3 } };
}

const linked = (key: string, title: string, kind: string) => ({ key, title, kind, url: `${SITE}/browse/${key}` });

/** The pages of the two tasks that are worked on elsewhere. */
export const reposTasks = (): Record<number, TaskDetail> => ({
  [REFUND]: detailOf(refundCard(), {
    ticket: linked("CRT-840", "Right currency on refund receipts", "Bug"),
    goal: "A guest who pays in another currency sees it on the receipt of a refund.",
    checks: checksOf(["A receipt has the currency of the card", "Older receipts stay as they are"]),
    workspace: { state: "ready", ...TREES[REFUND]!, note: null, running: null },
  }),
  [KITCHEN]: detailOf(kitchenCard(), {
    ticket: linked("CRT-851", "Bigger type on the kitchen list", "Story"),
    goal: "Cooks read the list from where they stand.",
    checks: checksOf(["Dishes read well from two metres", "Eight orders fit on one screen"], ["passed"], "A"),
    workspace: { state: "ready", ...TREES[KITCHEN]!, note: null, running: null },
  }),
});

const briefRow = (repository: RepositoryId, verdict: BriefRow["verdict"], text: string, title?: string): BriefRow => ({
  repository,
  name: repository === HOME ? "orders" : repository,
  verdict,
  text,
  title: title ?? null,
  goal: null,
  evidence: [],
  needed: false,
  without: false,
  byYou: false,
});

/** What the Architect found for CRT-820, approved at 15:04. */
export const cancelBrief = (over: Partial<Brief> = {}): Brief => ({
  state: "approved",
  rows: [
    briefRow("shared-contracts", "changes", "A new event, `OrderCancelled`", "An event for a cancelled order"),
    briefRow(
      HOME,
      "changes",
      "`DELETE /orders/{id}`, refused once the kitchen has started",
      "Cancel until the kitchen starts",
    ),
    briefRow(
      "kitchen-screen",
      "changes",
      "Takes the cancelled order off the screen",
      "Take a cancelled order off the screen",
    ),
    briefRow("payments", "reuse", "`POST /refunds` pays back in full already"),
    briefRow("customer-data", "unread", "It may list past orders. Nothing here depends on it"),
  ],
  questions: [],
  landing: "inOrder",
  steps: [
    { repository: "shared-contracts", after: [], text: "The other two use its event" },
    { repository: HOME, after: ["shared-contracts"], text: "" },
    { repository: "kitchen-screen", after: ["shared-contracts"], text: "" },
  ],
  why: "The other two use the event of shared-contracts.",
  kept: [],
  read: 7,
  tookMs: 180_000,
  atMs: at("14:12"),
  approvedMs: at("15:04"),
  trouble: null,
  revision: 2,
  ...over,
});

/** The pages of CRT-820 and its sub-tasks. */
export function splitTasks(): Record<number, TaskDetail> {
  const [event, until, off] = cancelParts() as [Placed, Placed, Placed];
  const none = { state: "none" as const, path: null, branch: null, note: null, running: null };
  const part = (card: Placed, goal: string, checks: string[]) =>
    detailOf(card, {
      ticket: linked(card.ticket!, card.title, "Sub-task"),
      goal,
      checks: checksOf(checks),
      workspace: TREES[card.id] ? { ...none, state: "ready", ...TREES[card.id]! } : none,
      moves: [
        { state: "planned", atMs: at("15:04") },
        ...(card.state === "building" ? [{ state: "building" as const, atMs: at("15:04") }] : []),
      ],
    });
  const above: TaskDetail & WithBrief & { parts: number[] } = {
    ...detailOf(cancelParent(), {
      ...cancelHanded(CANCEL),
      ticket: linked("CRT-820", CANCEL_TITLE, "Story"),
      checks: checksOf(CANCEL_CRITERIA),
      moves: [
        { state: "planned", atMs: at("14:08") },
        { state: "building", atMs: at("15:04") },
      ],
    }),
    brief: cancelBrief(),
    parts: [EVENT, CANCEL_UNTIL, TAKE_OFF],
  };
  return {
    [CANCEL]: above,
    [EVENT]: part(event, "Every repository hears of a cancelled order the same way.", [
      "The event has the order and the time",
      "Older readers go on without it",
    ]),
    [CANCEL_UNTIL]: part(until, "A guest cancels on the order page until cooking starts.", [
      "A guest cancels before cooking starts",
      "An order being cooked cannot be cancelled",
      "A cancelled order is refunded in full",
    ]),
    [TAKE_OFF]: part(off, "The kitchen does not cook what nobody wants.", ["It leaves the screen at once"]),
  };
}

/** What Jira has of the three sub-tasks. */
export function splitTickets(): Record<string, JiraDossier> {
  const parent = { key: "CRT-820", summary: CANCEL_TITLE, url: `${SITE}/browse/CRT-820` };
  return Object.fromEntries(
    cancelParts().map(({ ticket, title, state }) => [
      ticket!,
      dossier(
        issue(ticket!, title, {
          type: "Sub-task",
          status: state === "building" ? IN_PROGRESS : TO_DO,
          priority: "Medium",
          parent,
        }),
      ),
    ]),
  );
}

export const SAM = { name: "sam.okoro", displayName: "Sam Okoro", email: null };

export const reposTickets = (): Record<string, JiraDossier> => ({
  "CRT-840": dossier(
    issue("CRT-840", "Right currency on refund receipts", {
      type: "Bug",
      status: IN_PROGRESS,
      priority: "Medium",
      reporter: NOOR,
      description: "A guest paid in Swiss francs. The receipt of the refund says euros. The amount is right.",
    }),
  ),
  "CRT-846": dossier(
    issue("CRT-846", "Total is wrong with a deposit", {
      type: "Bug",
      status: IN_PROGRESS,
      priority: "Medium",
      reporter: IDA,
      description:
        "The order page shows 32.00 to pay. With the deposit of 10.00 taken off once it should be 42.00.",
    }),
  ),
  "CRT-851": dossier(
    issue("CRT-851", "Bigger type on the kitchen list", {
      status: IN_PROGRESS,
      priority: "Medium",
      reporter: SAM,
      description: "The list is read from two metres away.",
    }),
  ),
});

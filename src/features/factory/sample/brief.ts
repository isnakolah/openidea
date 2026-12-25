/** The briefs of the story: what the Architect found for a ticket, and what the host would do with an answer to it. */
import type {
  Decision,
  FactoryAction,
  FactorySnapshot,
  TaskCard,
  TaskDetail,
} from "@/platform/ipc";
import { now } from "../shared/format";
import type { NetworkAction } from "../shared/networkTypes";
import {
  HOME,
  type InRepository,
  type RepositoryId,
  type WithRepositories,
} from "../shared/repositoryTypes";
import {
  canApprove,
  changing,
  chosenIn,
  isBrief,
  openIn,
} from "../task/brief/model";
import type {
  Brief,
  BriefAction,
  BriefChange,
  BriefEvidence,
  BriefQuestion,
  BriefRow,
  Verdict,
  WithBrief,
} from "../task/brief/types";
import type { InParts } from "../task/parts/types";
import type { Scene } from "./current";
import { place } from "./network";
import { at } from "./people";
import { CANCEL, splitOrders, splitTasks, splitTickets } from "./repos";
import { decision } from "./table";

type Placed = TaskCard & InRepository & InParts;
type Detailed = TaskDetail & WithBrief;

const found = (
  path: string,
  line: number,
  text: string,
  repository: RepositoryId | null = null,
): BriefEvidence => ({
  kind: "file",
  text,
  repository,
  at: place(path, line),
  ticket: null,
  task: null,
});
const said = (
  ticket: string,
  text: string,
  kind: "jira" | "past" = "jira",
): BriefEvidence => ({
  kind,
  text,
  repository: null,
  at: null,
  ticket,
  task: null,
});

export const row = (
  repository: RepositoryId,
  verdict: Verdict,
  text: string,
  evidence: BriefEvidence[] = [],
  over: Partial<BriefRow> = {},
): BriefRow => ({
  repository,
  name: repository === HOME ? "orders" : repository,
  verdict,
  text,
  title: null,
  goal: null,
  evidence,
  needed: false,
  without: false,
  byYou: false,
  ...over,
});

const REFUND_FAILS: BriefQuestion = {
  id: "refund-fails",
  text: "If the refund fails, is the order still cancelled?",
  options: [
    {
      id: "yes",
      label: "Yes, Retry the Refund",
      detail: null,
      recommended: true,
    },
    { id: "no", label: "No", detail: null, recommended: false },
  ],
  answer: null,
};

/** CRT-820: three repositories change, and nothing is in the way. */
export const cancelling = (over: Partial<Brief> = {}): Brief => ({
  state: "waits",
  rows: [
    row(
      "shared-contracts",
      "changes",
      "A new event, `OrderCancelled`",
      [
        found("src/Contracts/OrderEvents.cs", 12, "Where the order events are"),
        said("CRT-820", "“The shop sees the cancellation at once”"),
      ],
      {
        title: "Add an OrderCancelled event",
        goal: "### Context\nOther services learn from an event that an order was cancelled.\n\n### What to do\n- Add `OrderCancelled` beside the other order events, with the order and the time\n\n### Acceptance criteria\n- The package has the event\n- The events that exist are unchanged",
      },
    ),
    row(
      HOME,
      "changes",
      "`DELETE /orders/{id}`, refused once the kitchen has started",
      [
        found(
          "src/Orders.Api/OrdersController.cs",
          58,
          "Orders are placed here, none can be cancelled",
        ),
        found(
          "src/Orders.Domain/Order.cs",
          33,
          "`KitchenStartedAt` is known already",
        ),
      ],
      {
        title: "Let the shop cancel an order",
        goal: "### Context\nA guest may change their mind until the kitchen starts.\n\n### What to do\n- Add `DELETE /orders/{id}`\n- Publish `OrderCancelled`\n\n### Acceptance criteria\n- An order is refused once the kitchen has started\n- A cancelled order is paid back once",
      },
    ),
    row(
      "kitchen-screen",
      "changes",
      "Takes the cancelled order off the screen",
      [
        found(
          "src/state/openOrders.ts",
          27,
          "Adds on `OrderPlaced`, never removes",
        ),
        said("CRT-820", "“The shop sees the cancellation at once”"),
      ],
      {
        title: "Take a cancelled order off the kitchen screen",
        goal: "### Context\nCooks work from the list of open orders.\n\n### What to do\n- Take the order off the list on `OrderCancelled`\n\n### Acceptance criteria\n- The order is gone without a reload",
      },
    ),
    row("notify", "affected", "Would still send “Your order is ready”", [
      found(
        "src/Handlers/OrderReady.cs",
        19,
        "Sends without asking whether the order stands",
      ),
    ]),
    row("payments", "reuse", "`POST /refunds` pays back in full already", [
      found(
        "src/Payments.Api/RefundsController.cs",
        18,
        "Takes an order and an amount",
      ),
      said("CRT-611", "Built for refused orders, last month", "past"),
    ]),
    row(
      "customer-data",
      "unread",
      "It may list past orders. Nothing here depends on it",
      [
        found(
          "src/Orders.Api/CustomersClient.cs",
          14,
          "The only call to it: `GET /customers/{id}`",
          HOME,
        ),
      ],
    ),
    row(
      "infra-config",
      "notAffected",
      "The queue and the addresses are there",
      [found("queues/orders-events.yaml", 3, "Any order event may use it")],
    ),
  ],
  questions: [REFUND_FAILS],
  landing: "inOrder",
  steps: [
    {
      repository: "shared-contracts",
      after: [],
      text: "Its package has to be there before the others can use it",
    },
    {
      repository: HOME,
      after: ["shared-contracts"],
      text: "In any order, each with its own pull request",
    },
    { repository: "kitchen-screen", after: ["shared-contracts"], text: "" },
  ],
  why: null,
  kept: [],
  read: 7,
  tookMs: 3 * 60_000,
  atMs: at("14:12"),
  approvedMs: null,
  trouble: null,
  revision: 1,
  ...over,
});

/** CRT-719: an owner is not known, and something it needs could not be read. */
export const emailing = (over: Partial<Brief> = {}): Brief => ({
  ...cancelling(),
  rows: [
    row("notify", "changes", "A new email on `OrderAccepted`", [
      found(
        "src/Handlers/OrderAccepted.cs",
        11,
        "Sends a text message today, no email",
      ),
      found("src/Templates/", 1, "4 templates, one can be copied"),
    ]),
    row(
      "guest-mail",
      "noOwner",
      "orders writes guest emails to this queue. Who reads it?",
      [
        found(
          "src/Orders.Api/GuestMail.cs",
          41,
          "Writes the address of a guest to it",
          HOME,
        ),
      ],
      { needed: true },
    ),
    row(
      "customer-data",
      "unread",
      "The guest’s address comes from here",
      [
        found(
          "src/Orders.Api/CustomersClient.cs",
          14,
          "`GET /customers/{id}`, answer not known",
          HOME,
        ),
      ],
      { needed: true },
    ),
    row(HOME, "notAffected", "Tells it already when an order is accepted", [
      found(
        "src/Orders.Domain/OrderEvents.cs",
        21,
        "Publishes `OrderAccepted`",
      ),
    ]),
  ],
  questions: [],
  steps: [],
  read: 4,
  tookMs: 2 * 60_000,
  atMs: at("13:40"),
  ...over,
});

/** CRT-840: one repository, sure enough to begin. */
export const refunding = (over: Partial<Brief> = {}): Brief => ({
  ...cancelling(),
  state: "started",
  rows: [
    row(
      "payments",
      "changes",
      "The receipt of a refund has the currency of the card",
      [
        said("CRT-810", "Its epic is Refunds, and refunds are in payments"),
        found(
          "src/Payments/Receipts/RefundReceipt.cs",
          44,
          "Writes the currency of the shop, not of the card",
        ),
        said(
          "CRT-795",
          "The last receipt fault was fixed in the same file",
          "past",
        ),
      ],
    ),
  ],
  questions: [],
  steps: [],
  read: 3,
  tookMs: 60_000,
  atMs: at("14:57"),
  ...over,
});

const NUMBERS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
];
const several = (n: number) => NUMBERS[n] ?? String(n);

/** The host's question for a brief that waits: approved where it is asked while nothing in it is open. */
export function briefQuestion(task: number, brief: Brief): Decision {
  const parts = changing(brief);
  const ready = canApprove(brief, chosenIn(brief, task, {}));
  const open = openIn(brief, chosenIn(brief, task, {}));
  const approve =
    parts.length > 1
      ? `Approve, Make ${parts.length} Sub-tasks`
      : `Approve, Start in ${parts[0]?.name ?? "orders"}`;
  const question =
    parts.length > 1
      ? `${several(parts.length)} repositories change. Is the brief right?`
      : parts[0]
        ? `Only ${parts[0].name} changes. Is the brief right?`
        : "Nothing changes in it yet. Is the brief right?";
  return {
    ...decision(`brief-${task}`, question, brief.atMs, {
      task,
      why:
        open > 0
          ? `${several(open)} ${open === 1 ? "thing" : "things"} it depends on ${open === 1 ? "is" : "are"} open.`
          : null,
      by: "Architect",
      options: [
        ...(ready
          ? [{ id: "approve", label: approve, detail: null, recommended: true }]
          : []),
        {
          id: "open",
          label: "Open the Brief",
          detail: null,
          recommended: false,
        },
      ],
      blocks: [task],
      revision: brief.revision,
    }),
    kind: "brief" as Decision["kind"],
  };
}

function changed(
  rows: readonly BriefRow[],
  id: RepositoryId,
  change: BriefChange,
  names: (id: string) => string,
) {
  const put = (over: Partial<BriefRow>) =>
    rows.map((r) => (r.repository === id ? { ...r, byYou: true, ...over } : r));
  switch (change.type) {
    case "verdict":
      return put({ verdict: change.verdict });
    case "owner":
      return put({
        repository: change.repository,
        name: names(change.repository),
        verdict: "affected",
      });
    case "nobody":
      return put({ verdict: "notAffected", needed: false });
    case "without":
      return put({ without: true });
    case "add":
      return [
        ...rows,
        row(id, "affected", "Added by you", [], {
          name: names(id),
          byYou: true,
        }),
      ];
    case "takeOut":
      return rows.filter((r) => r.repository !== id);
  }
}

export interface Briefed {
  next: FactorySnapshot;
  task: number;
  /** What comes of it a moment later. */
  after?: () => void;
}

/** `null`: it is not about a brief. The pages are put into the scene, the board is given back. */
export function onBrief(
  scene: Scene,
  factory: FactorySnapshot,
  asked: FactoryAction,
): Briefed | null {
  const undone = asked as unknown as NetworkAction;
  if (undone.type === "undoKnowledge") {
    // The rest of it is the network's.
    for (const page of Object.values(scene.tasks ?? {}) as Detailed[])
      if (page.brief)
        page.brief = {
          ...page.brief,
          kept: page.brief.kept.map((k) =>
            k.id === undone.change ? { ...k, undone: true } : k,
          ),
        };
    return null;
  }
  const retried = asked as unknown as { type: string; task: number };
  if (retried.type === "makeSubTaskAgain") {
    const cards = factory.cards.map((c) =>
      c.id === retried.task ? { ...c, line: "" } : c,
    );
    return { task: retried.task, next: { ...factory, cards } };
  }
  const answered =
    asked.type === "decide"
      ? factory.decisions.find((d) => d.id === asked.decision && isBrief(d))
      : null;
  const action = asked as unknown as BriefAction;
  const is = ["changeBrief", "approveBrief", "planAgain"].includes(action.type);
  const task = answered ? answered.task : is ? action.task : null;
  const detail =
    task === null ? undefined : (scene.tasks?.[task] as Detailed | undefined);
  const brief = detail?.brief;
  if (task === null || !detail || !brief) return null;

  /** Puts the brief and its card on the page and on `board`, with the question while it waits. */
  const put = (
    next: Brief,
    over: Partial<Placed> = {},
    board: FactorySnapshot = factory,
  ): FactorySnapshot => {
    const now: Detailed = scene.tasks![task]!;
    const card: Placed = { ...now.card, ...over };
    const question = next.state === "waits" ? [briefQuestion(task, next)] : [];
    const others = (all: readonly Decision[]) =>
      all.filter((d) => !(isBrief(d) && d.task === task));
    const page: Detailed = {
      ...now,
      card,
      brief: next,
      decisions: [...others(now.decisions), ...question],
    };
    scene.tasks = { ...scene.tasks, [task]: page };
    return {
      ...board,
      cards: board.cards.map((c) => (c.id === task ? card : c)),
      decisions: [...others(board.decisions), ...question],
    };
  };
  const read = (revision: number) => {
    if (revision !== brief.revision)
      throw new Error("The brief has changed since you read it");
  };
  const { repositories = [] }: WithRepositories = factory;
  const names = (id: string) =>
    repositories.find((r) => r.id === id)?.name ??
    (id === HOME ? "orders" : id);

  const approve = (
    landing: Brief["landing"],
    answers: Record<string, string>,
  ): Briefed => {
    if (!canApprove(brief, { answers }))
      throw new Error("Something the brief depends on is open");
    const settled: Brief = {
      ...brief,
      state: "approved",
      landing,
      questions: brief.questions.map((q) => ({
        ...q,
        answer: answers[q.id] ?? null,
      })),
      approvedMs: now(),
      revision: brief.revision + 1,
    };
    const parts = changing(brief);
    if (task === CANCEL && parts.length === 3) {
      const { cards, members } = splitOrders();
      const made = splitTasks();
      scene.tasks = {
        ...made,
        ...scene.tasks,
        [CANCEL]: { ...detail, ...made[CANCEL]!, decisions: detail.decisions },
      };
      scene.tickets = { ...splitTickets(), ...scene.tickets };
      return { task, next: put(settled, {}, { ...factory, cards, members }) };
    }
    const [first] = parts;
    const where = first && first.repository !== HOME ? first.repository : null;
    const over = {
      repository: where,
      hold: null,
      line: "Starts when a Builder is free",
    };
    return { task, next: put(settled, over) };
  };

  const planned = (not: RepositoryId | null): Briefed => {
    if (brief.state === "approved" && not === null) {
      const cards = factory.cards.filter((c) => (c as InParts).partOf !== task);
      const over = {
        state: "planned" as const,
        line: "",
        repository: null,
        parts: null,
      };
      const opened: Brief = {
        ...brief,
        state: "waits",
        approvedMs: null,
        revision: brief.revision + 1,
      };
      return { task, next: put(opened, over, { ...factory, cards }) };
    }
    const revision = brief.revision + 1;
    const idle = {
      state: "planned" as const,
      people: [],
      line: "",
      repository: null,
    };
    const again = () => {
      const rows = [
        ...brief.rows.map((r) =>
          r.repository === not
            ? { ...r, verdict: "notAffected" as const, byYou: true }
            : r,
        ),
        row(HOME, "changes", "The amount is written there", [
          found(
            "src/Orders.Api/PaymentsClient.cs",
            31,
            "Sends the amount without a currency",
          ),
        ]),
      ];
      scene.factory = put(
        { ...brief, state: "waits", rows, atMs: now(), revision: revision + 1 },
        {},
        scene.factory!,
      );
    };
    return {
      task,
      next: put({ ...brief, state: "reading", revision }, idle),
      after: again,
    };
  };

  if (answered)
    return asked.type === "decide" && asked.option === "approve"
      ? approve(brief.landing, chosenIn(brief, task, {}).answers)
      : planned(null);
  switch (action.type) {
    case "changeBrief": {
      read(action.revision);
      const rows = changed(brief.rows, action.repository, action.change, names);
      return {
        task,
        next: put({ ...brief, rows, revision: brief.revision + 1 }),
      };
    }
    case "approveBrief":
      read(action.revision);
      return approve(action.landing, action.answers);
    case "planAgain":
      return planned(action.not);
  }
}

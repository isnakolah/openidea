/** The page of a task whose Builder found halfway that the work belongs in another repository. */
import { executeAction } from "@/platform/actions";
import type { Decision, FactoryAction, FactoryReceipt, TaskCard, TaskDetail } from "@/platform/ipc";
import { setNow } from "../../shared/format";
import { HOME, type InRepository } from "../../shared/repositoryTypes";
import type { Brief, WithBrief } from "../../task/brief/types";
import { isWrongRepository, type WithLeft, type WrongRepositoryAction } from "../../task/wrongRepository/types";
import { briefQuestion, row } from "../brief";
import type { Scene, Scenes } from "../current";
import { at } from "../people";
import { DEPOSIT, depositCard, reposOrders, reposTasks, reposTickets } from "../repos";
import { decision } from "../table";
import { checksOf, detailOf } from "../task-parts";
import { SITE } from "../ticket";

const NOW = "14:31";
const TITLE = "Total is wrong with a deposit";
const PAYMENTS = "payments";

type Page = TaskDetail & WithLeft & WithBrief;
type Placed = Partial<TaskCard> & InRepository;

const QUESTION = decision(`wrong-${DEPOSIT}-${PAYMENTS}`, "This belongs in payments. Move it?", at("14:26"), {
  kind: "wrongRepository" as Decision["kind"],
  task: DEPOSIT,
  repository: PAYMENTS,
  by: "Builder-1",
  why: "The order page shows the total it is given. The wrong one comes from `POST /charges`, where the deposit is taken off twice.",
  impact: [
    "`src/Orders.Web/OrderPage.razor:71` orders: shows charge.Total as it is",
    "`src/Payments/Charges/ChargeTotal.cs:28` payments: takes the deposit off, and so does line 41",
  ],
  options: [
    { id: "move", label: "Move It to payments", detail: "What was written in orders is kept.", recommended: true },
    { id: "both", label: "It Needs Both", detail: "Two sub-tasks, one in each repository.", recommended: false },
    { id: "stay", label: "Stay in orders", detail: "The Builder goes on there.", recommended: false },
  ],
  blocks: [DEPOSIT],
});

const WORKSPACE = {
  state: "ready" as const,
  path: "/dev/orders.worktrees/CRT-846",
  branch: "fix/CRT-846-deposit-total",
  note: null,
  running: null,
};
const NOWHERE = { state: "none" as const, path: null, branch: null, note: null, running: null };

const asking = () =>
  depositCard({ state: "needsYou", waitsIn: "building", line: "", people: [], sinceMs: at("14:26") });

const page = (counted: boolean): Page => ({
  ...detailOf(asking(), {
    ticket: { key: "CRT-846", title: TITLE, kind: "Bug", url: `${SITE}/browse/CRT-846` },
    goal: "An order with a deposit shows what is left to pay.",
    checks: checksOf(["The deposit is taken off once"]),
    decisions: [QUESTION],
    workspace: WORKSPACE,
  }),
  left: [
    {
      repository: HOME,
      workspace: WORKSPACE.path,
      branch: WORKSPACE.branch,
      ...(counted ? { files: 2, added: 18, removed: 3 } : { files: 0, added: 0, removed: 0 }),
      base: null,
    },
  ],
});

const both = (): Brief => ({
  state: "waits",
  rows: [
    row(PAYMENTS, "changes", QUESTION.why!, [], { title: TITLE, byYou: true }),
    row(HOME, "changes", "The work began here, and what is written goes on.", [], { title: TITLE, byYou: true }),
  ],
  questions: [],
  landing: "inOrder",
  steps: [
    { repository: PAYMENTS, after: [], text: "Where it belongs" },
    { repository: HOME, after: [PAYMENTS], text: "What builds on it" },
  ],
  why: null,
  kept: [],
  read: 2,
  tookMs: 0,
  atMs: at(NOW),
  approvedMs: null,
  trouble: null,
  revision: 1,
});

/** What the page asks of the host here; the first page is kept for the way back. */
function answered(scene: Scene, first: Page, action: WrongRepositoryAction): boolean {
  const put = (on: Placed, over: Partial<Page>, waits: Decision[] = []) => {
    const now = scene.tasks![DEPOSIT]!;
    const card = { ...now.card, sinceMs: at(NOW), waitsIn: null, ...on };
    const factory = scene.factory!;
    scene.tasks = { ...scene.tasks, [DEPOSIT]: { ...now, ...over, card } };
    scene.factory = {
      ...factory,
      revision: factory.revision + 1,
      cards: factory.cards.map((c) => (c.id === DEPOSIT ? card : c)),
      decisions: [...factory.decisions.filter((d) => d.task !== DEPOSIT), ...waits],
    };
  };
  const said = (answer: string): Decision[] => [
    { ...QUESTION, state: "answered", answer, answeredMs: at(NOW), revision: 2 },
  ];
  switch (action.type) {
    case "moveTask":
      if (action.repository === HOME) {
        put({ ...asking(), repository: null }, { ...first, brief: null }, first.decisions.filter(isWrongRepository));
        return true;
      }
      put(
        { repository: action.repository, state: "building", people: ["Builder-5"], line: "Reading ChargeTotal" },
        { decisions: said("move"), workspace: NOWHERE },
      );
      return true;
    case "needsBoth": {
      const brief = both();
      const question = briefQuestion(DEPOSIT, brief);
      put(
        { repository: null, state: "planned", people: [], line: "" },
        { decisions: [...said("both"), question], workspace: NOWHERE, brief },
        [question],
      );
      return true;
    }
    case "stayHere":
      put({ state: "building", people: ["Builder-1"], line: "Going on" }, { decisions: said("stay"), left: [] });
      return true;
    default:
      return false;
  }
}

function scene(over: Partial<Scene> = { dark: true }, counted = true): Scene {
  setNow(at(NOW));
  const base = reposOrders();
  const first = page(counted);
  const made: Scene = {
    factory: { ...base, cards: [...base.cards, first.card], decisions: [...base.decisions, QUESTION] },
    tasks: { ...reposTasks(), [DEPOSIT]: first },
    tickets: reposTickets(),
    ...over,
    answers: {
      async act(action: FactoryAction): Promise<FactoryReceipt> {
        if (!answered(made, first, action as unknown as WrongRepositoryAction)) return this.act!(action);
        const { revision } = made.factory!;
        return { revision, task: DEPOSIT, message: null, made: null, next: null, repeated: false };
      },
    },
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task: DEPOSIT });
    },
  };
  return made;
}

export const wrongRepositoryScenes: Scenes = {
  ReposWrong: () => scene(),
  ReposWrongLight: () => scene({ light: true }),
  ReposWrongNarrow: () => scene({ dark: true, width: 900 }),
  // The host could not count what is written: that is not nothing.
  ReposWrongUncounted: () => scene({ dark: true }, false),
};

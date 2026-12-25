/** The page of a task whose repository the team never worked in: what it is to do there, asked once. */
import { executeAction } from "@/platform/actions";
import type { FactoryAction, FactoryReceipt, TaskCard, TriedCommand } from "@/platform/ipc";
import { setNow } from "../../shared/format";
import { HOME, type RepositoryAction, type RepositorySummary } from "../../shared/repositoryTypes";
import { currentScene, type Scene, type Scenes } from "../current";
import { at } from "../people";
import { REFUND, refundCard, reposOrders, reposTasks, reposTickets } from "../repos";
import { preparation, triedIn } from "../repositories";
import { decision } from "../table";

const NOW = "15:12";
const PAYMENTS = "payments";
const BUILD = "dotnet build payments.sln";
/** How long each step of making it ready is seen. */
const READY_MS = 600;

const tried = (command: string, over: Partial<TriedCommand>): TriedCommand => ({ ...triedIn([command])[0]!, ...over });

const waits = (text: string) => ({ reason: "repository" as const, text, sinceMs: at("15:10") });
const ASKED = waits(`Waits for your answer about ${PAYMENTS}.`);

const PREPARING = waits(`${PAYMENTS} is being prepared.`);

const planned = ({ work }: Partial<RepositorySummary>) => {
  const hold = work === "preparing" ? PREPARING : ASKED;
  return refundCard({ state: "planned", line: "", people: [], order: 0, sinceMs: at("15:10"), hold });
};

/** The story's repositories, with one the team has not worked in yet. */
function factoryWith(over: Partial<RepositorySummary>) {
  const base = reposOrders();
  const question = decision(`first-work-${PAYMENTS}`, "First work in payments. Let the team work there?", at("15:10"), {
    kind: "firstWork",
    task: REFUND,
    repository: PAYMENTS,
    why: "Asked once. After this, work there starts by itself.",
    options: [
      { id: "approve", label: "Approve", detail: "The team works there from now on.", recommended: true },
      { id: "refuse", label: "Not in payments", detail: "You choose another repository for it.", recommended: false },
    ],
    blocks: [REFUND],
  });
  return {
    ...base,
    cards: base.cards.map((c) => (c.id === REFUND ? planned(over) : c)),
    members: base.members.filter((m) => m.task !== REFUND),
    decisions: over.work === "preparing" ? base.decisions : [...base.decisions, question],
    repositories: base.repositories!.map((r) =>
      r.id === PAYMENTS
        ? {
            ...r,
            work: "asked" as const,
            root: null,
            worktrees: null,
            cloned: false,
            buildersNow: 0,
            reviewers: ["Noor Bakr"],
            terms: { ...r.terms, build: BUILD },
            tried: [tried(BUILD, { ms: 41_000 }), tried("dotnet test", { ms: 63_000, passed: 212, total: 212 })],
            ...over,
          }
        : r,
    ),
  };
}

/** What the page asks of the host here. The sample's own client gives nobody the task when it is ready. */
function answered(scene: Scene, action: RepositoryAction): boolean {
  const put = (over: Partial<RepositorySummary>, on: Partial<TaskCard>) => {
    const detail = scene.tasks![REFUND]!;
    const next = { ...detail, card: { ...detail.card, ...on } };
    const factory = scene.factory!;
    scene.tasks = { ...scene.tasks, [REFUND]: next };
    scene.factory = {
      ...factory,
      revision: factory.revision + 1,
      cards: factory.cards.map((c) => (c.id === REFUND ? next.card : c)),
      repositories: factory.repositories?.map((r) =>
        r.id === PAYMENTS ? { ...r, ...over, revision: r.revision + 1 } : r,
      ),
      decisions: factory.decisions.filter((d) => d.kind !== "firstWork"),
    };
  };
  switch (action.type) {
    case "approveWork":
      put({ work: "preparing", step: null, trouble: null, terms: action.terms }, { hold: PREPARING });
      preparation(scene.factory!.repositories!.find((r) => r.id === PAYMENTS)!).forEach((step, i) =>
        setTimeout(
          () => {
            const now = scene.factory!.repositories!.find((r) => r.id === PAYMENTS)!;
            if (currentScene() !== scene || now.work !== "preparing") return;
            const isReady = step.work === "works";
            put(
              step,
              isReady ? { hold: null, state: "building", people: ["Builder-1"], line: "Changing the receipt" } : {},
            );
            void import("../../store").then(async ({ loadTask, refreshFactory }) => {
              await refreshFactory();
              await loadTask(REFUND);
            });
          },
          (i + 1) * READY_MS,
        ),
      );
      return true;
    case "refuseWork":
      put({ work: "readOnly" }, { repository: null, hold: waits("Choose the repository of CRT-840.") });
      return true;
    case "unplaceTask":
      if (action.task !== REFUND) return false;
      put({}, { repository: null, hold: waits("Choose the repository of CRT-840.") });
      return true;
    case "setTaskRepository": {
      if (action.task !== REFUND) return false;
      const isPayments = action.repository === PAYMENTS;
      put(isPayments ? { work: "asked" } : {}, {
        repository: action.repository === HOME ? null : action.repository,
        hold: isPayments ? ASKED : null,
      });
      return true;
    }
    default:
      return false;
  }
}

function scene(asked: Partial<RepositorySummary> = {}, over: Partial<Scene> = { dark: true }): Scene {
  setNow(at(NOW));
  const tasks = reposTasks();
  const detail = tasks[REFUND]!;
  const made: Scene = {
    factory: factoryWith(asked),
    tasks: {
      ...tasks,
      [REFUND]: {
        ...detail,
        card: planned(asked),
        workspace: { state: "none", path: null, branch: null, note: null, running: null, on: null },
      },
    },
    tickets: reposTickets(),
    ...over,
    answers: {
      async act(action: FactoryAction): Promise<FactoryReceipt> {
        if (!answered(made, action as unknown as RepositoryAction)) return this.act!(action);
        const { revision } = made.factory!;
        return { revision, task: REFUND, message: null, made: null, next: null, repeated: false };
      },
    },
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task: REFUND });
    },
  };
  return made;
}

const failed: Partial<RepositorySummary> = {
  trouble: `${PAYMENTS} does not build with \`${BUILD}\`: 2 errors`,
  tried: [tried(BUILD, { state: "failed", ms: null, note: "2 errors" })],
  root: "/dev/payments",
  cloned: true,
  revision: 2,
};

/** On another Git host than the factory opens pull requests on. */
const WHY =
  "Finished work can't land there: its remote is not on Azure DevOps, where pull requests are opened. It can be read.";
const nowhere: Partial<RepositorySummary> = {
  landing: { type: "nowhere", why: WHY },
  trouble: WHY,
  remote: "https://github.com/example/payments",
};

/** Approved: the build passed, and the tests are being tried. */
const trying: Partial<RepositorySummary> = {
  work: "preparing",
  step: { type: "trying", command: "dotnet test" },
  root: "/dev/payments",
  cloned: true,
  tried: [tried(BUILD, { ms: 41_000 }), tried("dotnet test", { state: "trying", ms: null })],
};

export const reposTaskScenes: Scenes = {
  ReposNew: () => scene(),
  ReposNewLight: () => scene({}, { light: true }),
  ReposNewNarrow: () => scene({}, { dark: true, width: 900 }),
  // A folder nobody trusted, or a computer without a sandbox: nothing ran before the answer.
  ReposNewUntried: () => scene({ tried: [], root: "/dev/payments" }),
  ReposNewNowhere: () => scene(nowhere),
  ReposNewTrying: () => scene(trying),
  ReposNewTryingLight: () => scene(trying, { light: true }),
  ReposNewFailed: () => scene(failed),
  ReposNewFailedLight: () => scene(failed, { light: true }),
};

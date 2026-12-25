/** Work in several repositories: the board with its filter open, and a task elsewhere with the menu of places open. */
import { executeAction } from "@/platform/actions";
import type { RunConfig, Worktree } from "@/platform/ipc";
import { setInvokeRoute } from "@/platform/tauriCore";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { NO_FILTER } from "../../board/model";
import { setView } from "../../board/view";
import { setNow } from "../../shared/format";
import { loadTask } from "../../store";
import type { Scene, Scenes } from "../current";
import { at } from "../people";
import { KITCHEN, REFUND, reposOrders, reposReview, reposTasks, reposTickets, TREES } from "../repos";
import { jiraAnswers, lateTicketAt, otherTickets } from "../story";
import { ROOT } from "../task-files";

const NOW = "15:06";

const tree = (path: string, branch: string, main = false): Worktree => ({
  path,
  head: "a".repeat(40),
  branch,
  main,
  locked: false,
  prunable: false,
});

/** The worktrees Git lists, by the main checkout it is asked in. */
const LISTED: Readonly<Record<string, Worktree[]>> = {
  "/dev/payments": [tree("/dev/payments", "main", true), tree(TREES[REFUND]!.path, TREES[REFUND]!.branch)],
  "/dev/kitchen-screen": [
    tree("/dev/kitchen-screen", "main", true),
    tree(TREES[KITCHEN]!.path, TREES[KITCHEN]!.branch),
  ],
  "/dev/shared-contracts": [tree("/dev/shared-contracts", "main", true)],
};

const serveWorktrees = () =>
  setInvokeRoute((command, args) => {
    if (command !== "vcs_worktrees") return null;
    const { repo } = (args ?? {}) as { repo?: string | null };
    return Promise.resolve((repo && LISTED[repo]) || [tree(ROOT, "main", true)]);
  });

const config = (id: string, name: string, cwd: string): RunConfig => ({
  id,
  name,
  kind: "dotnet",
  command: "dotnet",
  args: ["run"],
  cwd,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: "netcoredbg",
});

async function fillProject(own: RunConfig) {
  const [{ useVcs }, { useRun }] = await Promise.all([import("@/features/vcs/store"), import("@/features/run/store")]);
  useVcs.setState({
    available: true,
    root: ROOT,
    roots: [ROOT],
    repo: ROOT,
    branchRoot: ROOT,
    branch: { head: "main", headCommit: "a".repeat(40), upstream: null, ahead: 0, behind: 0, operation: null },
  });
  useRun.setState({
    configs: [own],
    loaded: true,
    loadError: null,
    selectedId: own.id,
    topId: null,
    topPlace: undefined,
    topRun: null,
    sessions: [],
  });
}

const press = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();

function scene(look: Pick<Scene, "dark" | "light">, task: number | null, then: () => void): Scene {
  const factory = reposOrders();
  const review = reposReview();
  const tasks = { ...reposTasks(), [review.card.id]: review };
  setNow(at(NOW));
  serveWorktrees();
  return {
    factory,
    tasks,
    tickets: { "CRT-733": lateTicketAt("answered"), ...otherTickets(), ...reposTickets() },
    answers: jiraAnswers,
    ...look,
    open: async () => {
      setNow(at(NOW));
      setView(factory.projectId, {
        view: "board",
        filter: NO_FILTER,
        searching: false,
        doneOpen: false,
        adding: false,
      });
      await fillProject(
        task === null
          ? config("orders-api", "Orders API", ROOT)
          : config("payments-api", "Payments API", TREES[task]!.path),
      );
      await executeAction("factory.board.open");
      await Promise.all([REFUND, KITCHEN].map((id) => loadTask(id)));
      if (task !== null) await executeAction("factory.task.open", { task });
      toolWindowService().hide(AGENTS_WINDOW);
      then();
    },
  };
}

const openFilter = () => press("[data-repository-filter]");
const openPlaces = () => press("[data-work-place]");

export const reposWorkScenes: Scenes = {
  ReposBoard: () => scene({ light: true }, null, openFilter),
  ReposBoardDark: () => scene({ dark: true }, null, openFilter),
  ReposPlace: () => scene({ dark: true }, REFUND, openPlaces),
  ReposPlaceLight: () => scene({ light: true }, REFUND, openPlaces),
};

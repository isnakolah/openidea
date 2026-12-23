/** The Changes view of a task: `/?factory=Changes` side by side, `/?factory=ChangesUnified` with coverage. */
import { loadDiffOptions, saveDiffOptions } from "@/features/vcs/diffOptions";
import { executeAction } from "@/platform/actions";
import { setInvokeRoute } from "@/platform/tauriCore";
import { useLineCoverage } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import { useChangesView } from "../../task/changesView";
import { openTaskSubView } from "../../task/taskViews";
import { orders } from "../board";
import { ORDER_FLOW, orderCoverage, orderFileAt, orderPatches, orderWorktree, task52 } from "../changes";
import { at } from "../people";
import type { Scene, Scenes } from "../current";
import { LATE_TREE, putFiles } from "../task-files";
import { lateUse } from "../usage";

/** Answers what the diff viewer reads of the sample's commits and worktree; everything else goes on as before. */
function serveFiles() {
  const worktree = orderWorktree();
  putFiles(worktree, LATE_TREE);
  const there = new Map(Object.entries(worktree).map(([path, text]) => [`${LATE_TREE}/${path}`, text.length]));
  setInvokeRoute((command, args) => {
    const { path, rev } = args as unknown as { path: string; rev: string };
    if (command === "vcs_file_at") return Promise.resolve(orderFileAt(path, rev));
    const size = command === "fs_probe" ? there.get(path) : undefined;
    return size === undefined ? null : Promise.resolve({ size, binary: false, tooLarge: false });
  });
}

function changes(mode: "split" | "unified", over: Partial<Scene>, path?: string): Scene {
  const base = orders();
  const task = task52();
  const onBoard = base.cards.find((c) => c.id === 52);
  const detail = {
    ...task,
    card: { ...onBoard, ...task.card },
    decisions: base.decisions.filter((d) => d.task === 52),
    usage: lateUse(),
  };
  return {
    factory: {
      ...base,
      cards: base.cards.map((c) => (c.id === 52 ? detail.card : c)),
      // One of each, so that they go by their roles alone.
      members: base.members.filter((m, i, all) => all.findIndex((o) => o.role === m.role) === i),
    },
    tasks: { 52: detail },
    texts: orderPatches,
    open: async () => {
      setNow(at("15:06"));
      serveFiles();
      saveDiffOptions({ ...loadDiffOptions(), mode, collapse: true, alignChanges: true });
      useLineCoverage.setState({ of: orderCoverage });
      useChangesView.setState({ coverage: mode === "unified" });
      await executeAction("factory.board.open");
      await openTaskSubView(52, "changes", path ? { path } : undefined);
    },
    ...over,
  };
}

export const changesScenes: Scenes = {
  Changes: () => changes("split", { dark: true }),
  ChangesUnified: () => changes("unified", {}, ORDER_FLOW),
};

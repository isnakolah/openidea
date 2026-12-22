/** The Changes view of a task: `/?factory=Changes` side by side, `/?factory=ChangesUnified` with coverage. */
import { loadDiffOptions, saveDiffOptions } from "@/features/vcs/diffOptions";
import { executeAction } from "@/platform/actions";
import { setInvokeRoute } from "@/platform/tauriCore";
import { useLineCoverage } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import { useChangesView } from "../../task/changesView";
import { openTaskSubView } from "../../task/taskViews";
import { ORDER_FLOW, orderCoverage, orderFileAt, orderPatch, task52 } from "../changes";
import { at } from "../people";
import type { Scene, Scenes } from "../scene";
import { tableForTwo } from "../table";

/** Answers what the diff viewer reads of the sample's commits; everything else goes on as before. */
function serveFiles() {
  setInvokeRoute((command, args) => {
    if (command !== "vcs_file_at") return null;
    const { path, rev } = args as unknown as { path: string; rev: string };
    return Promise.resolve(orderFileAt(path, rev));
  });
}

function changes(mode: "split" | "unified", over: Partial<Scene>, path?: string): Scene {
  const detail = task52();
  const base = tableForTwo();
  return {
    factory: { ...base, cards: [...base.cards.filter((c) => c.id !== 52), detail.card] },
    tasks: { 52: detail },
    texts: { "52:A": orderPatch },
    open: async () => {
      setNow(at("15:06"));
      serveFiles();
      saveDiffOptions({ ...loadDiffOptions(), mode, collapse: true });
      if (mode === "unified") {
        useLineCoverage.setState({ of: orderCoverage });
        useChangesView.setState({ coverage: true });
      }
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

/**
 * The Changes view of a task: `/?factory=Changes` side by side, `/?factory=ChangesUnified` with coverage,
 * `/?factory=ChangesReadme` with a Markdown file first, `/?factory=ChangesOtherFiles` with files that were
 * renamed, removed or are pictures.
 */
import { loadDiffOptions, saveDiffOptions } from "@/features/vcs/diffOptions";
import { executeAction } from "@/platform/actions";
import { setInvokeRoute } from "@/platform/tauriCore";
import { useLineCoverage } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import { useChangesView } from "../../task/changesView";
import { openTaskSubView } from "../../task/taskViews";
import { BASE } from "../activity";
import { orders } from "../board";
import {
  ORDER_FLOW,
  ORDER_README,
  orderCoverage,
  orderFileAt,
  orderOtherPatches,
  orderPatches,
  orderReadmePatches,
  orderWorktree,
  task52,
  task52WithReadme,
} from "../changes";
import { at } from "../people";
import type { Scene, Scenes } from "../current";
import { LATE_TREE, putFiles } from "../task-files";
import { lateUse } from "../usage";

/** A plain picture of the counter: it is lit, or closed for the evening. */
function counterPicture(rev: string): string {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [320, 180];
  const ctx = canvas.getContext("2d")!;
  const paint = (color: string, ...at: [number, number, number, number]) => {
    ctx.fillStyle = color;
    ctx.fillRect(...at);
  };
  paint("steelblue", 0, 0, 320, 180);
  paint(rev === BASE ? "gold" : "slategray", 40, 30, 240, 60);
  paint("saddlebrown", 20, 110, 280, 50);
  return canvas.toDataURL();
}

/** Answers what the diff viewer reads of the sample's commits and worktree; everything else goes on as before. */
export function serveFiles(commit?: string) {
  const worktree = orderWorktree(commit);
  putFiles(worktree, LATE_TREE);
  const there = new Map(Object.entries(worktree).map(([path, text]) => [`${LATE_TREE}/${path}`, text.length]));
  setInvokeRoute((command, args) => {
    const { path, rev } = args as unknown as { path: string; rev: string };
    if (command === "vcs_file_at") return Promise.resolve(orderFileAt(path, rev));
    if (command === "vcs_image_at") return Promise.resolve(counterPicture(rev));
    const size = command === "fs_probe" ? there.get(path) : undefined;
    return size === undefined ? null : Promise.resolve({ size, binary: false, tooLarge: false });
  });
}

function changes(mode: "split" | "unified", over: Partial<Scene>, path?: string, task = task52()): Scene {
  const base = orders();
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
  ChangesReadme: () => changes("split", { dark: true, texts: orderReadmePatches }, ORDER_README, task52WithReadme()),
  ChangesOtherFiles: () => changes("split", { texts: orderOtherPatches }),
};

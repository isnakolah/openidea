import { useProject } from "@/platform/project";
import type { DiffData, DiffSide } from "./diffInput";
import { baseName } from "./model";

/** Project-relative path for labels. */
export function displayPath(path: string, root = useProject.getState().project?.root ?? null): string {
  return root && path.startsWith(root + "/") ? path.slice(root.length + 1) : path;
}

/** Diff of two files on disk; both sides are live, editable documents. */
export function compareFilesData(leftPath: string, rightPath: string, basePath?: string): DiffData {
  return {
    path: rightPath,
    left: { type: "file", path: leftPath, label: displayPath(leftPath) },
    ...(basePath ? { middle: { type: "file" as const, path: basePath, label: displayPath(basePath) } } : {}),
    right: { type: "worktree", label: displayPath(rightPath) },
  };
}

/**
 * The project-relative path to head a diff whose sides name the file only by role (an agent's
 * "Before Last Turn → Working tree"): one side is the file itself under a label, and no side
 * shows a path of its own (a revision's path, a label detail, another file, a label naming it).
 */
export function unnamedFilePath(
  { path, left, right }: Pick<DiffData, "path" | "left" | "right">,
  root?: string | null,
): string | null {
  const name = baseName(path);
  if (!name) return null;
  const namesPath = (s: DiffSide) =>
    s.type === "rev" ||
    "labelDetail" in s ||
    (s.type === "file" && s.path !== path) ||
    (s.type === "text" && !!s.editable) ||
    !!s.label?.includes(name);
  if (namesPath(left) || namesPath(right)) return null;
  const relabelled = (s: DiffSide) => s.type === "file" && !!s.label;
  if (!relabelled(left) && !relabelled(right)) return null;
  return root === undefined ? displayPath(path) : displayPath(path, root);
}

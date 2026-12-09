/** Pure model of the Changes to push editor: its input, the files' diffs, and the file list grouped by folder. */
import type { ChangedFile } from "@/bindings";
import type { EditorInput } from "@/workbench/contributions";
import type { DiffData } from "./diffInput";

export const CHANGES_TO_PUSH_KIND = "vcs.changesToPush";

export interface ChangesToPushData {
  /** The repository. */
  root: string;
  /** What the branch is compared with: `origin/main` by default. */
  base?: string;
}

/** What `vcs.changesToPush.show` is called with; every field may be left out. */
export interface ChangesToPushArgs {
  /** The repository; the current one when left out. */
  root?: string;
  /** `origin/main` when left out. */
  base?: string;
  /** False: open the tab without moving the focus to it. */
  focus?: boolean;
  /** Absolute paths to show alone (a commit's files); null shows every file again. */
  only?: readonly string[] | null;
  /** What `only` is, such as the commit's subject. */
  label?: string;
  /** An absolute path to scroll the diff to. */
  reveal?: string;
}

export function changesToPushInput(data: ChangesToPushData): EditorInput {
  return { kind: CHANGES_TO_PUSH_KIND, key: `${CHANGES_TO_PUSH_KIND}:${data.root}`, path: data.root, data };
}

const join = (root: string, rel: string) => `${root.replace(/\/+$/, "")}/${rel}`;

/** One file's diff: the merge base (labelled with the base branch) against the working file. */
export function pushDiffData(root: string, mergeBase: string, baseLabel: string, file: ChangedFile): DiffData {
  const path = join(root, file.path);
  return {
    path,
    left:
      file.kind === "added" || file.kind === "untracked"
        ? { type: "text", text: "", label: "(does not exist)", absent: true }
        : {
            type: "rev",
            rev: mergeBase,
            path: file.oldPath ? join(root, file.oldPath) : undefined,
            label: baseLabel,
          },
    right:
      file.kind === "deleted" ? { type: "text", text: "", label: "(deleted)", absent: true } : { type: "worktree" },
  };
}

export interface FolderGroup {
  /** Relative to the repository root; "" for its top level. */
  dir: string;
  files: ChangedFile[];
}

const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The files by folder: folders in path order, files by name within each. */
export function groupByFolder(files: readonly ChangedFile[]): FolderGroup[] {
  const groups = new Map<string, ChangedFile[]>();
  for (const f of files) {
    const dir = dirOf(f.path);
    groups.set(dir, [...(groups.get(dir) ?? []), f]);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dir, list]) => ({ dir, files: list.sort((x, y) => nameOf(x.path).localeCompare(nameOf(y.path))) }));
}

/** A long folder path shortened from the left, keeping its last segments: `…/Business/Extensions`. */
export function shortDir(dir: string, keep = 2): string {
  const parts = dir.split("/").filter(Boolean);
  return parts.length <= keep ? dir : `…/${parts.slice(-keep).join("/")}`;
}

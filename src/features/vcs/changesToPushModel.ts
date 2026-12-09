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
  /** The agent session the view is for: its notes, planned commits and edits after the pre-review. */
  task?: string;
}

export function changesToPushInput(data: ChangesToPushData): EditorInput {
  return { kind: CHANGES_TO_PUSH_KIND, key: `${CHANGES_TO_PUSH_KIND}:${data.root}`, path: data.root, data };
}

const join = (root: string, rel: string) => `${root.replace(/\/+$/, "")}/${rel}`;

/** One file's diff: the merge base (labelled with the base branch) against the working file. */
export function pushDiffData(
  root: string,
  mergeBase: string,
  baseLabel: string,
  file: ChangedFile,
  context?: DiffData["context"],
): DiffData {
  const path = join(root, file.path);
  return {
    path,
    ...(context && { context }),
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

export interface FileGroup {
  /** The folder relative to the repository root ("" for its top level), or the layer's name. */
  key: string;
  /** A layer's name; null for a folder. */
  layer: string | null;
  files: ChangedFile[];
}

/** A project's layer: a name and globs of repository-relative paths (`*` within a folder, `**` across). */
export interface Layer {
  name: string;
  paths: readonly string[];
}

function globSource(glob: string): string {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*" && glob[i + 1] === "*") {
      const slashAfter = glob[i + 2] === "/";
      const atStart = i === 0 || glob[i - 1] === "/";
      if (atStart && slashAfter) {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i++;
      }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return re;
}

/** Whether a repository-relative path matches a layer glob. */
export function matchesGlob(path: string, glob: string): boolean {
  const g = glob.trim().replace(/^\.?\/+/, "");
  if (!g) return false;
  return new RegExp(`^${globSource(g)}$`).test(path);
}

/** The files by the first layer that matches each, in the layers' order, then "Other". */
export function groupByLayer(files: readonly ChangedFile[], layers: readonly Layer[], other: string): FileGroup[] {
  const groups = new Map<string, ChangedFile[]>();
  for (const f of files) {
    const layer = layers.find((l) => l.paths.some((g) => matchesGlob(f.path, g)))?.name ?? other;
    groups.set(layer, [...(groups.get(layer) ?? []), f]);
  }
  const order = [...layers.map((l) => l.name), other];
  return order
    .filter((name) => groups.has(name))
    .map((name) => ({
      key: name,
      layer: name,
      files: groups.get(name)!.sort((x, y) => nameOf(x.path).localeCompare(nameOf(y.path))),
    }));
}

/** A made commit and the repository-relative files it changed. */
export interface MadeCommit {
  subject: string;
  files: readonly string[];
}

/** A commit the session plans (not made yet), with the absolute paths it takes. */
export interface PlannedCommitFiles {
  subject: string;
  files: readonly string[];
}

export type FileCommit =
  | { kind: "made" | "planned"; number: number; subject: string; changedSince: boolean }
  | { kind: "uncommitted" };

/**
 * The commit each changed file is in: the latest made commit (oldest first: commit 1) that
 * changed it, else the planned commit that takes it, numbered after the made ones; a file with
 * changes not committed yet says so, or that it changed since its commit.
 */
export function fileCommits(
  root: string,
  files: readonly string[],
  made: readonly MadeCommit[],
  uncommitted: ReadonlySet<string>,
  planned: readonly PlannedCommitFiles[],
): Map<string, FileCommit> {
  const out = new Map<string, FileCommit>();
  for (const path of files) {
    const abs = join(root, path);
    const plan = uncommitted.has(path) ? planned.findIndex((p) => p.files.includes(abs)) : -1;
    if (plan >= 0) {
      out.set(path, {
        kind: "planned",
        number: made.length + plan + 1,
        subject: planned[plan]!.subject,
        changedSince: false,
      });
      continue;
    }
    const at = made.findLastIndex((c) => c.files.includes(path));
    if (at >= 0)
      out.set(path, { kind: "made", number: at + 1, subject: made[at]!.subject, changedSince: uncommitted.has(path) });
    else out.set(path, { kind: "uncommitted" });
  }
  return out;
}

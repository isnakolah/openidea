/** What a diff shows, and the IDE's diff viewer for features that show diffs in their own pages. The VCS feature provides it. */
import type { ComponentType, ReactNode } from "react";
import type { AgentChangesView } from "@/bindings";
import { create } from "zustand";

/** The groups of the changes tree. */
export type GroupId = "conflicts" | "changes" | "unversioned" | "staged" | "unstaged" | "ignored" | "amend";

/** The change-tree group a diff chain's file was listed under (IntelliJ's `ChangesBrowserNode.Tag`). */
export interface ChainTag {
  group: GroupId;
  /** The change list's name, for a file of a change list group. */
  list?: string;
}

interface HunkLines {
  start: number;
  lines: number;
  text: string;
}

/** A change in the three versions of a file: the last commit, the index and the working file. */
export interface StagingRange {
  indexVersion: string;
  panes: readonly [HunkLines, HunkLines, HunkLines];
}

type GitDiffSide =
  /** File content at a git revision (`HEAD`, `:0` = index, a commit id, `<id>^`). */
  | {
      type: "rev";
      rev: string;
      path?: string;
      label?: string;
      /** Marks the side in its title ("worktree"); the unified title then names the file too. */
      badge?: string;
      svn?: { repo: string; path: string };
    }
  /** The working file (unsaved editor buffer included). */
  | { type: "worktree"; label?: string; labelDetail?: string };

export type DiffSide =
  | GitDiffSide
  /** Another file (Compare With…, Compare Files); editable like the working file. */
  | { type: "file"; path: string; label?: string }
  /**
   * `absent`: the file doesn't exist on this side (added / deleted), as IDEA's EmptyContent.
   * `editable`: a scratch text the user edits in the diff (Open Blank Diff Window).
   * `error`: why the text of an agent snapshot couldn't be read, shown in place of the diff.
   */
  | {
      type: "text";
      text: string;
      label: string;
      labelDetail?: string;
      absent?: boolean;
      editable?: boolean;
      error?: string;
      gitlinkSource?: GitDiffSide;
    }
  /** The file at the start of an agent task, or as `view` compares it, read when this diff is displayed. */
  | { type: "agentBase"; task: string; label: string; beforeTask?: boolean; view?: AgentChangesView }
  /** A Local History revision. */
  | { type: "history"; id: string; label: string };

/** A note attached below a line of one side (pull request review comments). */
export interface DiffAnnotation {
  side: "left" | "right";
  /** 0-based line of that side. */
  line: number;
  author: string;
  body: string;
  /** ISO date. */
  date?: string;
}

export interface DiffData {
  /** Absolute path of the file (the right side's path). */
  path: string;
  left: DiffSide;
  /** The index side of a three-version staging area diff. */
  middle?: DiffSide;
  /** The editor's selected change and its coordinates in the three Git versions. */
  stagingRange?: StagingRange;
  right: DiffSide;
  /** Reveal this 0-based line (of the right side, unless `lineSide` says otherwise). */
  line?: number;
  /** The side `line` is on. */
  lineSide?: "left" | "middle" | "right";
  /** UTF-16 column on `line` for the caret (the line start when absent). */
  col?: number;
  /** The working file of a diff of revisions, where that is not `path` (another worktree's checkout). */
  source?: string;
  /** Tab title instead of the default "name (left ↔ right)". */
  title?: string;
  /** Notes shown under lines (unified mode shows the right side's only). */
  annotations?: DiffAnnotation[];
  /**
   * The files of the change this diff belongs to (IDEA's diff request chain): F7 / Shift+F7
   * past the last / first difference move to the next / previous one. Entries carry no chain.
   */
  chain?: DiffData[];
  /** The change-tree group the file was listed under, which the chain's files popup groups by. */
  tag?: ChainTag;
  /** Lines added and removed, shown beside the file in the chain's files popup. */
  stat?: { added: number; removed: number };
  /** Select the first or last difference once shown (moving along the chain). */
  reveal?: "first" | "last";
  /**
   * What the diff shows, for diff viewer providers (`registerDiffViewerProvider`), e.g. a
   * pull request's file: `{ kind: "github.pullRequest", number: 12, path: "src/a.ts" }`. Plain JSON.
   */
  context?: { kind: string; [key: string]: unknown };
  /** Shown inside another view (deployment comparison), not as an editor tab: no tab controls. */
  embedded?: boolean;
  /** Nothing around the diff names its file: the titles do, in every layout, and what it was called before. */
  namesFile?: boolean;
  /** A picture with a `context` is compared as a picture: what the context adds is for lines of text. */
  pictures?: boolean;
  /** Annotate the left (previous) side with Git Blame when the diff opens. */
  annotateLeft?: boolean;
  /** Show the sides this way at first instead of the saved mode, which it leaves unchanged. */
  mode?: "split" | "unified";
  /** The user picked both sides (Compare Files, with Clipboard, blank diff): they can be swapped. */
  swappable?: boolean;
}

export interface ItemsDiffProps {
  items: readonly DiffData[];
  /** Which of `items` is shown. */
  index: number;
  /** Another file was asked for in the viewer, with the difference to show there. */
  onShow: (index: number, reveal: DiffData["reveal"]) => void;
  /** 0-based. The viewer goes there and takes the keyboard. */
  line?: number;
  reveal?: DiffData["reveal"];
  /** The file opens where the caret was. */
  back?: boolean;
  /** Too narrow for two panes; the person's own choice of them is kept. */
  narrow: boolean;
  /** Said in the toolbar instead of "1/8 files". */
  counterText?: string;
  toolbarOptions?: ReactNode;
  toolbarStatus?: ReactNode;
  toolbarActions?: ReactNode;
}

export interface DiffViewer {
  /** Several files, one at a time. It is loaded when it is first drawn, so it belongs in a `Suspense`. */
  Items: ComponentType<ItemsDiffProps>;
  /** The text of one side of the file at `path`; empty where it does not exist. */
  readSide: (path: string, side: DiffSide) => Promise<string>;
}

export const useDiffViewer = create<{ viewer: DiffViewer | null }>(() => ({ viewer: null }));

export function provideDiffViewer(viewer: DiffViewer): () => void {
  useDiffViewer.setState({ viewer });
  return () => {
    if (useDiffViewer.getState().viewer === viewer) useDiffViewer.setState({ viewer: null });
  };
}

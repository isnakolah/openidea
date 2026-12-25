/**
 * Diff viewer extension point (IDEA's `DiffExtension.onViewerCreated`): a provider looks at
 * the diff being shown (`DiffData`, usually its `context`) and may contribute CodeMirror
 * extensions to each pane (gutters, inlays), toolbar items, viewer settings and editor
 * context menu items. Features use it for code review (pull request threads in the diff).
 *
 *   registerDiffViewerProvider({
 *     id: "github.review",
 *     create: (data) => (data.context?.kind === "github.pullRequest" ? new ReviewDiff(data) : null),
 *   });
 *
 * A contribution lives as long as the diff tab shows that diff (`context`, path and sides);
 * `attach` runs each time the viewer (re)builds its panes (mode / option changes).
 */
import type { HighlightPolicy } from "./diffOptions";
import type { ComponentType, MouseEvent, ReactNode, RefObject } from "react";
import type { Extension, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { MenuItem } from "@/ui";
import type { DiffData } from "./diffInput";
import type { DiffMode } from "./diffOptions";

export type DiffPaneSide = "left" | "right";

export interface DiffViewerPane {
  side: DiffPaneSide;
  view: EditorView;
}

/** Where a pane's extensions go: its side and whether it is the unified viewer's only pane. */
export interface DiffPaneInfo {
  side: DiffPaneSide;
  /** The unified viewer: the right side's document with the left side's deleted lines inline. */
  unified: boolean;
}

/**
 * A difference in 0-based lines of both sides, the ends exclusive. An empty range is the place
 * where the other side's lines are not.
 */
export interface DiffLines {
  left: readonly [from: number, to: number];
  right: readonly [from: number, to: number];
}

/** The built viewer, as contributions see it. */
export interface DiffViewerHost {
  readonly data: DiffData;
  readonly mode: DiffMode;
  /** Split: left and right; unified: one pane (`right`). */
  panes(): readonly DiffViewerPane[];
  /** Text of a side. */
  doc(side: DiffPaneSide): Text;
  /** The differences the viewer counts and steps through, under its whitespace policy. */
  changes(): readonly DiffLines[];
  /** The 0-based line of the other side matching `line` of `from` (across the changes between them). */
  mapLine(from: DiffPaneSide, line: number): number;
  /** The pane showing `line` of `side` and its line there (unified: left lines map to the right side). */
  locate(side: DiffPaneSide, line: number): { pane: DiffViewerPane; line: number } | null;
  /** Shows the collapsed unchanged lines that hold `line` of `side`, in both panes. */
  unfold(side: DiffPaneSide, line: number): void;
  /** Moves the caret to `line` of `side` and scrolls it to the middle, focusing that pane. */
  reveal(side: DiffPaneSide, line: number): void;
  /** The pane that had focus last. */
  focusedPane(): DiffViewerPane;
}

/** Where a view of the diff is: `line` of `side` stands `offset` pixels under its top edge. */
export interface DiffPlace {
  side: DiffPaneSide;
  line: number;
  /** `null`: the difference the line is in, or the line alone, stands around the middle. */
  offset: number | null;
  /** The keyboard goes there too. */
  focus?: boolean;
}

/** Something under a line of the right side, in a view that stands in place of the text panes. */
export interface DiffBodyInlay {
  key: string;
  line: number;
  content: ReactNode;
}

/** What the viewer's own controls ask of the view in place of the text panes. */
export interface DiffBodyProps {
  host: DiffViewerHost | null;
  highlight?: HighlightPolicy;
  /** Collapse Unchanged Fragments. */
  collapse?: boolean;
  /** The difference that the counter shows (an index of `host.changes()`), or -1. */
  current?: number;
  /** The file is deleted: the text it had is on the right side, as if it was added. */
  deleted?: boolean;
  /** Where to be: a new object asks for it once. */
  at?: DiffPlace | null;
  /** Filled in by the view: where it is, for the text panes to go on from there. */
  place?: RefObject<(() => DiffPlace | null) | null>;
  inlays?: readonly DiffBodyInlay[];
  /** The reader clicked on a line: the count, Next Difference and Jump to Source go on from it. */
  onLine?: (side: DiffPaneSide, line: number) => void;
  onLineMenu?: (event: MouseEvent, side: DiffPaneSide, line: number) => void;
}

/** A value that a contribution keeps; `get` returns the same one until it changes. */
export interface DiffValue<T> {
  get(): T;
  subscribe(listener: () => void): () => void;
}

export interface DiffViewerContribution {
  /** Extensions of one pane, included each time the panes are built. */
  extensions?(pane: DiffPaneInfo): Extension;
  /** The panes were built; the returned function runs before they are destroyed. */
  attach?(host: DiffViewerHost): (() => void) | void;
  /** Rendered at the end of the diff toolbar (before the settings button). */
  Toolbar?: ComponentType<{ host: DiffViewerHost | null }>;
  /**
   * A view shown in place of the text panes while `bodyShown` says so (a rendered Markdown
   * diff). The panes stay built under it, so switching back keeps their caret and scroll.
   */
  Body?: ComponentType<DiffBodyProps>;
  bodyShown?: DiffValue<boolean>;
  /** What it puts under lines of the panes, for a `Body` that another contribution shows. */
  bodyInlays?: DiffValue<readonly DiffBodyInlay[]>;
  /** Items appended to the viewer settings popup (⇧⌘D, the gear). */
  settingsItems?(): MenuItem[];
  /** Items of the panes' right-click menu for `line` (0-based) of `side`. */
  contextMenuItems?(at: { side: DiffPaneSide; line: number }): MenuItem[];
  dispose?(): void;
}

export interface DiffViewerProvider {
  id: string;
  /** A contribution for the diff, or null when the provider does not apply. */
  create(data: DiffData): DiffViewerContribution | null;
  /** Optional toolbar rendered in `CombinedDiffTab` when this provider applies to its items. */
  CombinedToolbar?: ComponentType<{ items: readonly DiffData[] }>;
}

const providers = new Map<string, DiffViewerProvider>();

export function registerDiffViewerProvider(provider: DiffViewerProvider): () => void {
  providers.set(provider.id, provider);
  return () => {
    if (providers.get(provider.id) === provider) providers.delete(provider.id);
  };
}

/** Combined-diff toolbar components contributed by registered diff viewer providers. */
export function combinedDiffToolbars(): Array<{ id: string; Toolbar: ComponentType<{ items: readonly DiffData[] }> }> {
  const out: Array<{ id: string; Toolbar: ComponentType<{ items: readonly DiffData[] }> }> = [];
  for (const p of providers.values()) {
    if (p.CombinedToolbar) out.push({ id: p.id, Toolbar: p.CombinedToolbar });
  }
  return out;
}

/** The contributions of every provider that applies to `data`. */
export function createDiffViewerContributions(data: DiffData): DiffViewerContribution[] {
  const out: DiffViewerContribution[] = [];
  for (const p of providers.values()) {
    try {
      const c = p.create(data);
      if (c) out.push(c);
    } catch (e) {
      console.error(`diff viewer provider ${p.id} failed`, e);
    }
  }
  return out;
}

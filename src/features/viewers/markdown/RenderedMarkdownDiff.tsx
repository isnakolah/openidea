/**
 * Diffs of Markdown files open on the rendered document with its changed blocks marked and the
 * unchanged ones between them folded; the diff toolbar's toggle switches to the text diff,
 * remembered per file type.
 */
import {
  Fragment,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import clsx from "clsx";
import { EditorView } from "@codemirror/view";
import { tx, useTx } from "@/platform/i18n";
import { isOpenable } from "@/platform/openUrl";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import type { DiffData, DiffSide } from "@/features/vcs/diffInput";
import type {
  DiffBodyInlay,
  DiffBodyProps,
  DiffPaneSide,
  DiffPlace,
  DiffViewerContribution,
  DiffViewerHost,
} from "@/features/vcs/diffViewerProviders";
import { PreviewFind } from "./PreviewFind";
import { ANCHOR_PREFIX } from "./render";
import { diffRows, foldRows, type DiffRow, type Mark } from "./renderedDiff";
import previewStyles from "./Markdown.module.css";
import styles from "./RenderedMarkdownDiff.module.css";

const MARKDOWN = /\.(md|markdown|mdx)$/i;
const storageKey = (type: string) => `openidea.diff.renderedMarkdown.${type}`;

function readShown(type: string): boolean {
  try {
    return localStorage.getItem(storageKey(type)) !== "text";
  } catch {
    return true;
  }
}

function saveShown(type: string, shown: boolean) {
  try {
    localStorage.setItem(storageKey(type), shown ? "rendered" : "text");
  } catch {
    // The choice lasts for this diff only.
  }
}

const scratch = (side: DiffSide) => side.type === "text" && !!side.editable;

/** The rendered view of a Markdown file's diff; null for other files and blank diffs. */
export function renderedMarkdownDiff(data: DiffData): DiffViewerContribution | null {
  const type = data.path.match(MARKDOWN)?.[1]?.toLowerCase();
  if (!type || scratch(data.left) || scratch(data.right)) return null;
  const fileType = type === "markdown" ? "md" : type;
  let shown = readShown(fileType);
  let version = 0;
  /** Unfolded parts, by their first line: they stay so after a look at the text diff. */
  const unfolded = new Set<number>();
  const shownListeners = new Set<() => void>();
  const textListeners = new Set<() => void>();
  const subscribe = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => void set.delete(listener);
  };
  const textChanged = () => {
    version++;
    textListeners.forEach((l) => l());
  };
  const toggle = () => {
    shown = !shown;
    saveShown(fileType, shown);
    shownListeners.forEach((l) => l());
  };
  const subscribeText = subscribe(textListeners);
  const subscribeShown = subscribe(shownListeners);
  const useShown = () => useSyncExternalStore(subscribeShown, () => shown);
  return {
    bodyShown: { get: () => shown, subscribe: subscribeShown },
    extensions: () => EditorView.updateListener.of((u) => u.docChanged && textChanged()),
    attach: textChanged,
    Toolbar: () => (
      <IconButton
        icon="markdown-read"
        title={tx("Show Rendered Markdown")}
        size="small"
        pressed={useShown()}
        onClick={toggle}
      />
    ),
    Body: ({ host, ...props }) => {
      const at = useSyncExternalStore(subscribeText, () => version);
      return host ? <RenderedDiffBody {...props} host={host} version={at} unfolded={unfolded} /> : null;
    },
  };
}

const markPart: Mark = (element, { change, differences }, { line }) => {
  element.classList.add(styles[change === "added" ? "addedPart" : "removedPart"]!);
  element.setAttribute("data-change", change);
  element.setAttribute("data-difference", differenceNames(differences));
  element.setAttribute("data-part-line", String(line));
  element.setAttribute("aria-description", change === "added" ? tx("Added") : tx("Removed"));
};

/** Every difference it holds, for `~=`. */
function differenceNames(differences: DiffRow["differences"]): string {
  if (!differences) return "";
  const [first, last] = differences;
  return Array.from({ length: last - first + 1 }, (_, i) => first + i).join(" ");
}

function Block({ row, deleted }: { row: DiffRow; deleted?: boolean }) {
  const at = {
    "data-side": row.side,
    "data-line": row.line,
    "data-end-line": row.endLine,
    "data-difference": row.differences ? differenceNames(row.differences) : undefined,
  };
  if (row.change === "unseen")
    return (
      <p {...at} data-change="unseen" className={styles.unseen}>
        {row.html}
      </p>
    );
  const html = { __html: row.html };
  if (row.change === "same") return <div {...at} dangerouslySetInnerHTML={html} />;
  if (row.change === "parts") return <div {...at} className={styles.parts} dangerouslySetInnerHTML={html} />;
  return (
    <div
      {...at}
      className={styles[row.change]}
      data-change={row.change}
      role="group"
      aria-label={row.change === "added" && !deleted ? tx("Added") : tx("Removed")}
      dangerouslySetInnerHTML={html}
    />
  );
}

const unchangedLines = (count: number) => tx`${count} unchanged lines`;

const isShown = (el: Element) => el.getClientRects().length > 0 && !el.parentElement?.closest("details:not([open])");

interface RenderedDiffBodyProps extends Omit<DiffBodyProps, "host"> {
  host: DiffViewerHost;
  version: number;
  unfolded: Set<number>;
}

/** `highlight` "none" ("Do not highlight"): the changed blocks show without their colours and stripes. */
function RenderedDiffBody({
  host,
  version,
  unfolded,
  highlight,
  collapse = false,
  current = -1,
  deleted,
  at = null,
  place,
  inlays,
  onLine,
  onLineMenu,
}: RenderedDiffBodyProps) {
  const t = useTx();
  const root = useRef<HTMLDivElement>(null);
  const rows = useMemo(
    () => diffRows(host.doc("left").toString(), host.doc("right").toString(), host.changes(), markPart),
    // `version`: the sides' texts changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [host, version],
  );
  const segments = useMemo(() => segmentsOf(rows, inlays ?? [], collapse, host), [rows, inlays, collapse, host]);
  // Collapsing again folds everything again.
  const was = useRef(collapse);
  if (was.current !== collapse) {
    was.current = collapse;
    unfolded.clear();
  }

  /** Where the document is: kept, as options build other rows. */
  const now = useRef<DiffPlace | null>(null);
  const measure = useCallback(() => (now.current = root.current && placeIn(root.current)), []);
  useImperativeHandle(place, () => measure, [measure]);

  const followed = useRef<DiffPlace | null>(null);
  useLayoutEffect(() => {
    const pane = root.current!;
    for (const el of pane.querySelectorAll("[data-current]")) el.removeAttribute("data-current");
    for (const el of pane.querySelectorAll(`[data-difference~="${current}"]`)) el.setAttribute("data-current", "");
  }, [current, segments]);
  useLayoutEffect(() => {
    const pane = root.current!;
    const asked = at !== followed.current ? at : null;
    followed.current = at;
    const to = asked ?? now.current;
    if (to) goTo(pane, host, to);
    if (asked?.focus) pane.focus({ preventScroll: true });
    measure();
  }, [at, segments, host, measure]);

  const onClick = (e: MouseEvent) => {
    const target = e.target as Element;
    const link = target.closest("a");
    if (link) {
      const href = link.getAttribute("href") ?? "";
      // The IDE opens a web address as it opens others; anything else would navigate its own page.
      if (isOpenable(href)) return;
      e.preventDefault();
      if (href.startsWith("#")) showHeading(root.current!, href.slice(1));
      return;
    }
    if (target.closest("summary, [data-inlay]") || !getSelection()?.isCollapsed) return;
    const line = lineAt(target);
    if (line) onLine?.(line.side, line.line);
  };
  const onContextMenu = (e: MouseEvent) => {
    const target = e.target as Element;
    const line = target.closest("[data-inlay]") ? null : lineAt(target);
    if (line) onLineMenu?.(e, line.side, line.line);
  };

  return (
    <div className={styles.view}>
      <PreviewFind root={root} shown previewOnly={false} />
      <div
        ref={root}
        className={clsx(styles.document, highlight === "none" && styles.plain)}
        role="document"
        tabIndex={0}
        aria-label={t("Rendered Markdown diff")}
        onClick={onClick}
        onContextMenu={onContextMenu}
        onScroll={measure}
      >
        {segments.map(({ key, parts, under }) => (
          <Fragment key={key}>
            <div className={clsx(previewStyles.preview, styles.segment)} data-rendered-markdown="">
              {parts.map((part) =>
                part.lines === undefined ? (
                  <Block key={part.row.key} row={part.row} deleted={deleted} />
                ) : (
                  <details
                    key={`fold:${part.line}`}
                    className={styles.fold}
                    data-side="right"
                    data-line={part.line}
                    data-end-line={part.line + part.lines}
                    open={unfolded.has(part.line)}
                    onToggle={(e) => {
                      if (!e.currentTarget.open || unfolded.has(part.line)) return;
                      unfolded.add(part.line);
                      // The fold line is gone with the keyboard on it.
                      if (root.current?.ownerDocument.activeElement?.parentElement === e.currentTarget)
                        root.current.focus({ preventScroll: true });
                    }}
                  >
                    <summary {...tooltipAttrs(t("Expand unchanged lines"), undefined, true)}>
                      <Icon name="chevron-down" size={14} />
                      <span>{unchangedLines(part.lines)}</span>
                    </summary>
                    {part.rows.map((row) => (
                      <Block key={row.key} row={row} />
                    ))}
                  </details>
                ),
              )}
            </div>
            {under.map((inlay) => (
              <div key={inlay.key} className={styles.inlay} data-inlay={inlay.key}>
                {inlay.content}
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

type Part = { lines?: undefined; row: DiffRow } | { lines: number; line: number; rows: readonly DiffRow[] };

/** The document in pieces, each with what stands under its last block. */
interface Segment {
  key: string;
  parts: Part[];
  under: readonly DiffBodyInlay[];
}

function segmentsOf(
  rows: readonly DiffRow[],
  inlays: readonly DiffBodyInlay[],
  collapse: boolean,
  host: DiffViewerHost,
): Segment[] {
  const under = new Map<DiffRow, DiffBodyInlay[]>();
  for (const inlay of inlays) {
    const row = rows.findLast((r) => r.side === "right" && r.line <= inlay.line) ?? rows[0];
    if (row) under.set(row, [...(under.get(row) ?? []), inlay]);
  }
  const folds = collapse ? foldRows(rows, host.changes(), (row) => under.has(row), host.doc("right").lines) : [];
  const out: Segment[] = [];
  let parts: Part[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const fold = folds.find((f) => f.from === i);
    if (fold) {
      parts.push({ lines: fold.lines, line: row.line, rows: rows.slice(fold.from, fold.to) });
      i = fold.to - 1;
      continue;
    }
    parts.push({ row });
    const here = under.get(row);
    if (!here) continue;
    out.push({ key: here[0]!.key, parts, under: here });
    parts = [];
  }
  if (parts.length || !out.length) out.push({ key: "last", parts, under: [] });
  return out;
}

// Lines and places

/** The line that an element of the document is from. */
function lineAt(target: Element): { side: DiffPaneSide; line: number } | null {
  const block = target.closest<HTMLElement>("[data-line]");
  if (!block) return null;
  const part = target.closest<HTMLElement>("[data-part-line]");
  if (part) return { side: part.dataset.change === "removed" ? "left" : "right", line: Number(part.dataset.partLine) };
  const item = target.closest("[data-markdown-line-offset]");
  const offset = item && block.contains(item) ? Number(item.getAttribute("data-markdown-line-offset")) : 0;
  return { side: block.dataset.side as DiffPaneSide, line: Number(block.dataset.line) + offset };
}

const linesOf = (el: HTMLElement) => ({ from: Number(el.dataset.line), to: Number(el.dataset.endLine) });

function placeIn(pane: HTMLElement): DiffPlace | null {
  const { top, bottom } = pane.getBoundingClientRect();
  const placed = (el: HTMLElement): DiffPlace => {
    const r = el.getBoundingClientRect();
    const { from, to } = linesOf(el);
    const side = el.dataset.side as DiffPaneSide;
    if (r.top >= top || !r.height) return { side, line: from, offset: r.top - top };
    const into = Math.floor(((top - r.top) / r.height) * (to - from));
    return { side, line: from + into, offset: r.top + (into / Math.max(1, to - from)) * r.height - top };
  };
  const change = pane.querySelector<HTMLElement>("[data-current]")?.closest<HTMLElement>("[data-line]");
  const at = change?.getBoundingClientRect();
  if (change && at && at.height && at.top >= top && at.top < bottom) return placed(change);
  for (const el of pane.querySelectorAll<HTMLElement>("[data-line]")) {
    if (el.matches("details[open]") || !isShown(el)) continue;
    if (el.getBoundingClientRect().bottom > top + 1) return placed(el);
  }
  return null;
}

function goTo(pane: HTMLElement, host: DiffViewerHost, { side, line, offset }: DiffPlace) {
  const top = pane.getBoundingClientRect().top;
  if (offset === null) {
    const difference = host.changes().findIndex((c) => {
      const [from, to] = c[side];
      return from <= line && line < Math.max(to, from + 1);
    });
    const marked = [...pane.querySelectorAll(`[data-difference~="${difference}"]`)].filter(isShown);
    if (marked.length) {
      const rects = marked.map((el) => el.getBoundingClientRect());
      const from = Math.min(...rects.map((r) => r.top));
      const to = Math.max(...rects.map((r) => r.bottom));
      const height = to - from;
      if (from >= top + EDGE && to <= top + pane.clientHeight - EDGE) return;
      // One that is taller than the pane starts near its top.
      const above = Math.max(EDGE, (pane.clientHeight - height) / 2);
      pane.scrollTop += from - top - above;
      return;
    }
  }
  const rows = [...pane.querySelectorAll<HTMLElement>("[data-line]")].filter(
    (el) => isShown(el) && !el.matches("details[open]"),
  );
  const own = rows.find((el) => el.dataset.side === side && linesOf(el).from <= line && line < linesOf(el).to);
  const at = own || side === "right" ? line : host.mapLine("left", line);
  const right = rows.filter((el) => el.dataset.side === "right");
  const el = own ?? right.findLast((e) => linesOf(e).from <= at) ?? right[0];
  if (!el) return;
  const { from, to } = linesOf(el);
  const r = el.getBoundingClientRect();
  const into = Math.min(1, Math.max(0, (at - from) / Math.max(1, to - from))) * r.height;
  pane.scrollTop += r.top + into - top - (offset ?? pane.clientHeight / 3);
}

/** What stays above a difference that does not fit. */
const EDGE = 24;

function showHeading(pane: HTMLElement, anchor: string) {
  let id = anchor;
  try {
    id = decodeURIComponent(anchor);
  } catch {
    // As it is written.
  }
  const heading = pane.querySelector(`[id="${CSS.escape(ANCHOR_PREFIX + id)}"]`);
  const fold = heading?.closest("details");
  if (fold) fold.open = true;
  heading?.scrollIntoView({ block: "start" });
}

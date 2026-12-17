/**
 * Comments over a rendered document (the Markdown / MDX preview in the Read and Split views):
 * highlights on the commented words, pins and areas on diagrams and images, the open thread's
 * card beside its anchor, and the four ways in — select text (the box opens with `@Claude `),
 * the "+" beside a hovered block, Comment mode (click to pin, drag to mark an area), and the
 * context menu / keys. The layer is the preview pane's overlay; it never edits the preview.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { POINTER_DRAG_SLOP } from "@/editor/core/cm/prefs";
import { setContext } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { copyMenuFor, Icon, type MenuItem, showContextMenu, tooltipAttrs } from "@/ui";
import { usePaneHighlights } from "@/ui/paneHighlights";
import type { RenderedDocumentProps } from "@/workbench/contributions";
import { type TextIndex, indexText, locateQuote, offsetsOf, quoteAt, rangeAt } from "./anchor";
import { sendToClaude } from "./claude";
import { CommentBox } from "./CommentBox";
import { type BlockKind, type CommentTarget, type CommentThread, goesToClaude, isOpen, newId } from "./model";
import { CARD_WIDTH, placeCard } from "./placement";
import { type Placed, blockOf, blockRef, contentOf, kindOf, placeTarget, placeThreads, sectionAt } from "./rendered";
import { closeComposer, dispatch, openComposer, setActive, setCommentMode, updateComposer, useComments } from "./store";
import { ThreadCard } from "./ThreadCard";
import styles from "./Comments.module.css";

/** What a new comment box starts with: comments go to Claude unless the user deletes the tag. */
export const CLAUDE_PREFIX = "@Claude ";

const HIGHLIGHT = "comment-anchor";
const HIGHLIGHT_ACTIVE = "comment-anchor-active";
const HIGHLIGHT_DRAFT = "comment-draft";

/** The rendered views' keyboard entry points (Comment…, Next / Previous Comment), by tab. */
interface ViewHandle {
  add(): void;
  step(dir: 1 | -1): boolean;
}
const views = new Map<string, ViewHandle>();

export function renderedView(tabId: string | null): ViewHandle | null {
  return (tabId && views.get(tabId)) || null;
}

/** Re-renders whenever the document's layout may have moved (content, size, scroll). */
function useLayoutVersion(root: RefObject<HTMLElement | null>): number {
  const store = useMemo(() => {
    let version = 0;
    return {
      get: () => version,
      subscribe(notify: () => void) {
        const el = root.current;
        if (!el) return () => {};
        let frame = 0;
        const bump = () => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            version++;
            notify();
          });
        };
        const mutations = new MutationObserver(bump);
        mutations.observe(el, { childList: true, subtree: true, characterData: true });
        const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(bump);
        size?.observe(el);
        el.addEventListener("scroll", bump, { passive: true });
        window.addEventListener("resize", bump);
        // The layer measures only once it is in the page.
        bump();
        return () => {
          cancelAnimationFrame(frame);
          mutations.disconnect();
          size?.disconnect();
          el.removeEventListener("scroll", bump);
          window.removeEventListener("resize", bump);
        };
      },
    };
  }, [root]);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** The comment-bubble pointer of Comment mode: hotspot at its bottom-left tip, where the pin lands. */
function bubbleCursor(el: HTMLElement): string {
  const css = getComputedStyle(el);
  const fill = css.getPropertyValue("--accent").trim() || "currentColor";
  const plus = css.getPropertyValue("--fg-on-accent").trim() || "white";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
    `<path d="M1 27V14C1 6.8 6.8 1 14 1s13 5.8 13 13-5.8 13-13 13z" fill="${fill}" stroke="${plus}" stroke-width="2" stroke-linejoin="round"/>` +
    `<path d="M14 9v10M9 14h10" stroke="${plus}" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 1 27, crosshair`;
}

/** Positions a card next to its anchor, and again whenever the card grows or shrinks. */
function PlacedCard({
  x,
  y,
  area,
  children,
}: {
  x: number;
  y: number;
  area: { width: number; height: number };
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const p = placeCard(x, y, area, el.offsetHeight);
      el.style.left = `${p.left}px`;
      el.style.top = `${p.top}px`;
    };
    place();
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    size?.observe(el);
    return () => size?.disconnect();
  }, [x, y, area]);
  return (
    <div
      ref={ref}
      className={styles.placed}
      style={{ width: CARD_WIDTH }}
      // Clicks inside a card never reach the document (no pin, no selection box).
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

const PLUS_LABEL: Record<BlockKind, string> = {
  paragraph: "Comment on this paragraph",
  heading: "Comment on this heading",
  listItem: "Comment on this list item",
  tableRow: "Comment on this row",
  code: "Comment on this code block",
  diagram: "Comment on this diagram",
  image: "Comment on this image",
};

interface Hovered {
  block: HTMLElement;
  kind: BlockKind;
}

export function RenderedCommentsLayer({
  root,
  path,
  tabId,
}: RenderedDocumentProps & { root: RefObject<HTMLElement | null> }) {
  const tx = useTx();
  const version = useLayoutVersion(root);
  const threads = useComments(useShallow((s) => s.threads.filter((t) => t.path === path)));
  const composer = useComments((s) => s.composers.find((c) => c.view === tabId) ?? null);
  const active = useComments((s) => s.active);
  const mode = useComments((s) => s.modeTabs.includes(tabId));
  const layer = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const setHighlight = usePaneHighlights();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The open thread folded to a bubble at its words (Collapse), so the text under its card can be
  // read; the bubble or the words open it again. Another thread opens unfolded.
  const [folded, setFolded] = useState<string | null>(null);
  const bubble = useRef<HTMLButtonElement>(null);
  useEffect(() => setFolded(null), [active]);
  useEffect(() => {
    if (folded) bubble.current?.focus();
  }, [folded]);

  // Where everything is now. Reads layout; re-run whenever it may have moved.
  const geometry = useMemo(() => {
    const el = root.current;
    const box = layer.current;
    if (!el || !box) return null;
    const origin = box.getBoundingClientRect();
    const { index, placed } = placeThreads(el, threads, origin);
    const content = contentOf(el);
    const composerPlace = composer ? placeTarget(content, index, composer.target, origin) : null;
    const view = el.getBoundingClientRect();
    return {
      index,
      placed,
      composerPlace,
      area: { width: origin.width, height: origin.height },
      visible: { top: view.top - origin.top, bottom: view.bottom - origin.top },
    };
    // `version` stands for the document's layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, threads, composer?.target, root]);

  // Highlights live on the document's text; the host attribute scopes their style.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    el.setAttribute("data-comments-host", "");
    return () => el.removeAttribute("data-comments-host");
  }, [root]);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !geometry) return;
    const open: Range[] = [];
    const current: Range[] = [];
    for (const t of threads) {
      const p = geometry.placed.get(t.id);
      if (p?.status !== "found" || !p.range || !isOpen(t)) continue;
      (t.id === active ? current : open).push(p.range);
    }
    setHighlight(HIGHLIGHT, el, open);
    setHighlight(HIGHLIGHT_ACTIVE, el, current, 1);
    const draft = geometry.composerPlace?.status === "found" ? geometry.composerPlace.range : undefined;
    setHighlight(HIGHLIGHT_DRAFT, el, draft ? [draft] : [], 2);
  }, [geometry, threads, active, root, setHighlight]);

  // ---------------------------------------------------------------------------
  // Opening a comment box

  const targetFor = (
    index: TextIndex,
    content: HTMLElement,
    range: Range,
  ): { target: CommentTarget; node: Node } | null => {
    const at = offsetsOf(index, content, range);
    if (!at || at.end <= at.start) return null;
    const block = blockOf(content, range.startContainer);
    return {
      target: {
        kind: "text",
        quote: quoteAt(index.text, at.start, at.end),
        ...(block ? { block: kindOf(block) } : {}),
      },
      node: range.startContainer,
    };
  };

  const openFor = (target: CommentTarget, node: Node, focus: boolean) => {
    const el = root.current;
    if (!el) return;
    openComposer(
      {
        path,
        target,
        section: sectionAt(contentOf(el), node),
        text: CLAUDE_PREFIX,
        view: tabId,
        returnFocus: focus ? (document.activeElement as HTMLElement | null) : el,
      },
      focus,
    );
  };

  const openForBlock = (block: HTMLElement, focus: boolean) => {
    const el = root.current;
    if (!el) return;
    const content = contentOf(el);
    const index = indexText(content);
    const kind = kindOf(block);
    const ref = blockRef(content, index, block);
    if (ref.quote && kind !== "image" && kind !== "diagram") {
      openFor({ kind: "text", quote: ref.quote, block: kind }, block, focus);
    } else {
      // A diagram or image: a spot at its top left, so the card opens beside it.
      openFor({ kind: "pin", block: ref, blockKind: kind, fx: 1, fy: 0 }, block, focus);
    }
  };

  const openForSelection = (focus: boolean): boolean => {
    const el = root.current;
    const sel = document.getSelection();
    if (!el || !sel || sel.isCollapsed || !sel.rangeCount) return false;
    const range = sel.getRangeAt(0);
    const content = contentOf(el);
    if (!content.contains(range.commonAncestorContainer)) return false;
    const t = targetFor(indexText(content), content, range);
    if (!t) return false;
    openFor(t.target, t.node, focus);
    return true;
  };

  const submit = async (text: string) => {
    const c = useComments.getState().composers.find((x) => x.view === tabId);
    if (!c) return;
    const now = Date.now();
    const toClaude = goesToClaude(text);
    const thread: CommentThread = {
      id: newId("t"),
      path,
      target: c.target,
      section: c.section,
      messages: [{ id: newId("m"), author: "user", text, at: now }],
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };
    closeComposer(c.id);
    dispatch({ type: "add", thread });
    setActive(thread.id);
    if (toClaude) await sendToClaude([thread.id]);
  };

  // ---------------------------------------------------------------------------
  // The document's events: selection, hover, Comment mode, context menu, focus

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const content = () => contentOf(el);
    const toLayer = (clientX: number, clientY: number) => {
      const o = layer.current?.getBoundingClientRect();
      return { x: clientX - (o?.left ?? 0), y: clientY - (o?.top ?? 0) };
    };

    let down: { x: number; y: number; clientX: number; clientY: number; dragged: boolean } | null = null;
    /** A press started in the document (a selection made elsewhere is not ours). */
    let pressed = false;

    const onMouseDown = (e: MouseEvent) => {
      pressed = e.button === 0;
      if (e.button !== 0 || !useComments.getState().modeTabs.includes(tabId)) return;
      // Comment mode: no text selection; the press starts a pin or an area.
      e.preventDefault();
      el.focus({ preventScroll: true });
      const p = toLayer(e.clientX, e.clientY);
      down = { ...p, clientX: e.clientX, clientY: e.clientY, dragged: false };
    };

    const onDrag = (e: MouseEvent) => {
      if (down && e.buttons & 1) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > POINTER_DRAG_SLOP) down.dragged = true;
        if (down.dragged) {
          const p = toLayer(e.clientX, e.clientY);
          setDrag({
            x: Math.min(p.x, down.x),
            y: Math.min(p.y, down.y),
            w: Math.abs(p.x - down.x),
            h: Math.abs(p.y - down.y),
          });
        }
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (useComments.getState().modeTabs.includes(tabId) || e.buttons) return;
      const block = blockOf(content(), e.target as Node);
      clearTimeout(hoverTimer.current);
      if (!block) {
        // In the margin, level with the shown "+": the pointer is on its way to it.
        const plus = layer.current?.querySelector<HTMLElement>("[data-comment-plus]")?.getBoundingClientRect();
        if (plus && e.clientY >= plus.top - 12 && e.clientY <= plus.bottom + 12) return;
        hoverTimer.current = setTimeout(() => setHovered(null), 250);
        return;
      }
      setHovered((h) => (h?.block === block ? h : { block, kind: kindOf(block) }));
    };

    const pinAt = (clientX: number, clientY: number, size?: { clientX: number; clientY: number }) => {
      const c = content();
      const hit = document.elementFromPoint(clientX, clientY);
      let block = blockOf(c, hit);
      if (!block) {
        // In the margin: the block level with the point.
        const blocks = [...c.querySelectorAll<HTMLElement>(":scope > * > *, :scope > *")];
        block =
          blocks.find((b) => {
            const r = b.getBoundingClientRect();
            return clientY >= r.top && clientY <= r.bottom;
          }) ?? null;
      }
      if (!block) return;
      const r = block.getBoundingClientRect();
      const fx = r.width ? (clientX - r.left) / r.width : 0;
      const fy = r.height ? (clientY - r.top) / r.height : 0;
      const ref = blockRef(c, indexText(c), block);
      const kind = kindOf(block);
      const target: CommentTarget = size
        ? {
            kind: "area",
            block: ref,
            blockKind: kind,
            fx: r.width ? (Math.min(clientX, size.clientX) - r.left) / r.width : 0,
            fy: r.height ? (Math.min(clientY, size.clientY) - r.top) / r.height : 0,
            fw: r.width ? Math.abs(size.clientX - clientX) / r.width : 0,
            fh: r.height ? Math.abs(size.clientY - clientY) / r.height : 0,
          }
        : { kind: "pin", block: ref, blockKind: kind, fx, fy };
      openFor(target, block, true);
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!pressed) return;
      pressed = false;
      if (down) {
        const d = down;
        down = null;
        setDrag(null);
        if (d.dragged) pinAt(d.clientX, d.clientY, { clientX: e.clientX, clientY: e.clientY });
        else pinAt(e.clientX, e.clientY);
        return;
      }
      if (e.button !== 0) return;
      // The selection settles after mouseup.
      setTimeout(() => {
        if (!useComments.getState().modeTabs.includes(tabId)) openForSelection(false);
      }, 0);
    };

    const onClick = (e: MouseEvent) => {
      if (useComments.getState().modeTabs.includes(tabId)) return;
      const sel = document.getSelection();
      if (sel && !sel.isCollapsed) return;
      // A click on commented words opens their thread.
      const caret = document.caretRangeFromPoint?.(e.clientX, e.clientY);
      const c = content();
      if (!caret || !c.contains(caret.startContainer)) return;
      const index = indexText(c);
      const at = offsetsOf(index, c, caret);
      if (!at) return;
      const hit = useComments
        .getState()
        .threads.filter((t) => t.path === path && isOpen(t))
        .find((t) => {
          if (t.target.kind !== "text") return false;
          const found = locateQuote(index.text, t.target.quote);
          return found.status === "found" && at.start >= found.start && at.start <= found.end;
        });
      if (hit) {
        setActive(hit.id);
        setFolded(null);
      }
    };

    const onLeave = () => {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = setTimeout(() => setHovered(null), 250);
    };

    const onContextMenu = (e: MouseEvent) => {
      const items: MenuItem[] = [...(copyMenuFor(e.target) ?? [])];
      if (items.length) items.push({ kind: "separator" });
      items.push(
        { kind: "action", action: "comments.add", arg: { tabId } },
        { kind: "separator" },
        { kind: "action", action: "comments.next", arg: { tabId } },
        { kind: "action", action: "comments.previous", arg: { tabId } },
        { kind: "action", action: "comments.showAll" },
      );
      e.preventDefault();
      showContextMenu(e, items, { owner: el });
    };

    const onFocusIn = () => {
      setContext("renderedViewFocus", true);
      if (useComments.getState().focusedView !== tabId) useComments.setState({ focusedView: tabId });
    };
    const onFocusOut = (e: FocusEvent) => {
      if (!el.contains(e.relatedTarget as Node | null)) setContext("renderedViewFocus", false);
    };

    // A box the selection opened goes away with the selection while nothing was typed in it.
    const onSelectionChange = () => {
      const c = useComments.getState().composers.find((x) => x.view === tabId);
      if (!c || c.text !== CLAUDE_PREFIX || c.focus) return;
      if (layer.current?.contains(document.activeElement)) return;
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed || !el.contains(sel.anchorNode)) closeComposer(c.id);
    };

    el.addEventListener("mousedown", onMouseDown);
    el.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mousemove", onDrag);
    window.addEventListener("mouseup", onMouseUp);
    el.addEventListener("click", onClick);
    el.addEventListener("mouseleave", onLeave);
    el.addEventListener("contextmenu", onContextMenu);
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      el.removeEventListener("mousedown", onMouseDown);
      el.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mousemove", onDrag);
      window.removeEventListener("mouseup", onMouseUp);
      el.removeEventListener("click", onClick);
      el.removeEventListener("mouseleave", onLeave);
      el.removeEventListener("contextmenu", onContextMenu);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("selectionchange", onSelectionChange);
      clearTimeout(hoverTimer.current);
      if (el.contains(document.activeElement)) setContext("renderedViewFocus", false);
    };
    // The handlers read the store when they run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, path, tabId]);

  // Comment mode: the bubble pointer, and Esc leaves it.
  useEffect(() => {
    const el = root.current;
    if (!el || !mode) return;
    const before = el.style.cursor;
    el.style.cursor = bubbleCursor(el);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("textarea, input, [contenteditable='true']")) return;
      setCommentMode(tabId, false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      el.style.cursor = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [mode, root, tabId]);

  // Leaving the view leaves Comment mode.
  useEffect(() => () => setCommentMode(tabId, false), [tabId]);

  // Keys and menu items act on this view.
  const geometryRef = useRef(geometry);
  useLayoutEffect(() => {
    geometryRef.current = geometry;
  });
  useEffect(() => {
    const handle: ViewHandle = {
      add: () => {
        if (openForSelection(true)) return;
        const el = root.current;
        if (!el) return;
        const view = el.getBoundingClientRect();
        const block =
          hovered?.block ??
          blockOf(contentOf(el), document.elementFromPoint(view.left + view.width / 2, view.top + 40));
        if (block) openForBlock(block, true);
      },
      step: (dir) => {
        const g = geometryRef.current;
        const el = root.current;
        if (!g || !el) return false;
        const order = useComments
          .getState()
          .threads.filter((t) => t.path === path && isOpen(t))
          .map((t) => ({ t, p: g.placed.get(t.id) }))
          .filter((x): x is { t: CommentThread; p: Extract<Placed, { status: "found" }> } => x.p?.status === "found")
          .sort((a, b) => a.p.order - b.p.order);
        if (!order.length) return false;
        const current = order.findIndex((x) => x.t.id === useComments.getState().active);
        const next =
          order[current < 0 ? (dir > 0 ? 0 : order.length - 1) : (current + dir + order.length) % order.length]!;
        setActive(next.t.id);
        const top = next.p.y - g.visible.top;
        if (top < 0 || top > el.clientHeight - 80) el.scrollTop += top - el.clientHeight / 3;
        return true;
      },
    };
    views.set(tabId, handle);
    return () => {
      if (views.get(tabId) === handle) views.delete(tabId);
    };
  });

  if (!geometry) return <div ref={layer} className={styles.layer} aria-hidden="true" />;
  const { placed, area, visible } = geometry;
  const inView = (y: number) => y >= visible.top - 4 && y <= visible.bottom + 4;
  const activeThread = threads.find((t) => t.id === active) ?? null;
  const activePlace = activeThread ? placed.get(activeThread.id) : undefined;
  const pinThreads = threads.filter((t) => isOpen(t) && (t.target.kind === "pin" || t.target.kind === "area"));
  const isFolded = !!activeThread && folded === activeThread.id;
  // The bubble sits above the line, its tip on the end of the words, like a pin, so it covers
  // none of the text; a thread whose words are gone keeps to the top right.
  const bubbleAt =
    activePlace?.status === "found"
      ? inView(activePlace.y)
        ? { left: Math.min(activePlace.x, area.width - 48), top: Math.max(0, activePlace.y - 26) }
        : null
      : activePlace?.status === "gone"
        ? { left: area.width - 48, top: visible.top + 12 }
        : null;
  const hoverRect =
    hovered && !mode && !composer && hovered.block.isConnected ? hovered.block.getBoundingClientRect() : null;
  const origin = layer.current?.getBoundingClientRect();

  const moveTo = (t: CommentThread, nearest: { start: number; end: number }) => {
    const el = root.current;
    if (!el || t.target.kind !== "text") return;
    const content = contentOf(el);
    const index = indexText(content);
    const range = rangeAt(index, nearest.start, nearest.end);
    dispatch({
      type: "retarget",
      id: t.id,
      target: { ...t.target, quote: quoteAt(index.text, nearest.start, nearest.end) },
      section: range ? sectionAt(content, range.startContainer) : t.section,
      at: Date.now(),
    });
  };

  const addedMarks = threads
    .filter((t) => t.status === "replied" && t.change?.inserted.length)
    .flatMap((t) =>
      addedBoxes(root.current, t.change!.inserted, origin).map((b, i) => ({ key: `${t.id}:${i}`, ...b })),
    );

  return (
    <div ref={layer} className={styles.layer} data-comment-layer="">
      {mode && (
        <div className={styles.banner} role="status">
          <Icon name="comment-mode-on" size={14} className={styles.bannerIcon} />
          <b className={styles.bannerTitle}>{tx("Comment mode")}</b>
          <span className={styles.bannerText}>{tx("Click to pin, drag to mark an area")}</span>
          <kbd className={styles.bannerKey}>Esc</kbd>
        </div>
      )}

      {addedMarks.map((m) => (
        <div
          key={m.key}
          className={styles.addedBlock}
          style={{ left: m.left, top: m.top, width: m.width, height: m.height }}
        >
          <span className={styles.addedLabel}>{tx("Added by Claude · from your comment")}</span>
        </div>
      ))}

      {pinThreads.map((t, i) => {
        const p = placed.get(t.id);
        if (p?.status !== "found" || !p.box || !inView(p.y)) return null;
        if (t.target.kind === "area")
          return (
            <button
              key={t.id}
              type="button"
              className={styles.area}
              style={{ left: p.box.left, top: p.box.top, width: p.box.width, height: p.box.height }}
              aria-label={tx("Marked area")}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setActive(t.id)}
            />
          );
        return (
          <button
            key={t.id}
            type="button"
            className={styles.pin}
            style={{ left: p.box.left - 12, top: p.box.top - 24 }}
            aria-label={tx("Pinned comment")}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => setActive(t.id)}
          >
            {i + 1}
          </button>
        );
      })}

      {drag && <div className={styles.dragArea} style={{ left: drag.x, top: drag.y, width: drag.w, height: drag.h }} />}

      {hoverRect && origin && (
        <button
          type="button"
          className={styles.plus}
          style={{
            left: Math.max(4, hoverRect.left - origin.left - 36),
            top: hoverRect.top - origin.top + Math.min(4, hoverRect.height / 4),
          }}
          aria-label={tx(PLUS_LABEL[hovered!.kind])}
          {...tooltipAttrs(tx(PLUS_LABEL[hovered!.kind]))}
          data-comment-plus=""
          onMouseEnter={() => clearTimeout(hoverTimer.current)}
          onMouseLeave={() => {
            clearTimeout(hoverTimer.current);
            hoverTimer.current = setTimeout(() => setHovered(null), 250);
          }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openForBlock(hovered!.block, true)}
        >
          <Icon name="plus" size={14} />
        </button>
      )}

      {composer && geometry.composerPlace?.status === "found" && (
        <PlacedCard x={geometry.composerPlace.x} y={geometry.composerPlace.y} area={area}>
          <div className={styles.card}>
            <CommentBox
              key={composer.id}
              initialText={composer.text}
              label={composerLabel(composer.target, tx)}
              autoFocus={composer.focus > 0}
              focusRequest={composer.focus}
              returnFocus={composer.returnFocus}
              onTextChange={(text) => updateComposer(composer.id, { text })}
              onSubmit={submit}
              onCancel={() => closeComposer(composer.id)}
            />
          </div>
        </PlacedCard>
      )}

      {activeThread && !composer && isFolded && bubbleAt && (
        <button
          ref={bubble}
          type="button"
          className={styles.folded}
          style={{ left: bubbleAt.left, top: bubbleAt.top }}
          aria-label={tx("Show comment")}
          {...tooltipAttrs(tx("Show comment"))}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => setFolded(null)}
        >
          {activeThread.messages.length}
        </button>
      )}
      {activeThread && !composer && !isFolded && activePlace?.status === "found" && inView(activePlace.y) && (
        <PlacedCard x={activePlace.x} y={activePlace.y} area={area}>
          <ThreadCard thread={activeThread} onCollapse={() => setFolded(activeThread.id)} />
        </PlacedCard>
      )}
      {activeThread && !composer && !isFolded && activePlace?.status === "gone" && (
        <PlacedCard x={area.width} y={visible.top + 12} area={area}>
          <ThreadCard
            thread={activeThread}
            onCollapse={() => setFolded(activeThread.id)}
            moved={{
              nearest: activePlace.nearest?.text ?? null,
              move: activePlace.nearest ? () => moveTo(activeThread, activePlace.nearest!) : undefined,
            }}
          />
        </PlacedCard>
      )}
    </div>
  );
}

function composerLabel(target: CommentTarget, tx: ReturnType<typeof useTx>): string | undefined {
  if (target.kind === "area") return tx("Marked area");
  if (target.kind !== "pin") return undefined;
  return target.blockKind === "diagram" || target.blockKind === "image"
    ? tx("Pinned on the diagram")
    : tx("Pinned at this spot");
}

/** Boxes of the preview blocks Claude inserted (file lines `[start, end)`), in the layer's coordinates. */
function addedBoxes(
  root: HTMLElement | null,
  inserted: readonly { start: number; end: number }[],
  origin: DOMRect | undefined,
): { left: number; top: number; width: number; height: number }[] {
  if (!root || !origin) return [];
  const blocks = [...contentOf(root).querySelectorAll<HTMLElement>(":scope > [data-line][data-end-line]")];
  const out: { left: number; top: number; width: number; height: number }[] = [];
  for (const span of inserted) {
    const hit = blocks.filter((b) => {
      const s = Number(b.dataset.line);
      const e = Number(b.dataset.endLine);
      return s >= span.start && e <= span.end + 1 && e > s;
    });
    if (!hit.length) continue;
    const rects = hit.map((b) => b.getBoundingClientRect());
    const left = Math.min(...rects.map((r) => r.left)) - origin.left;
    const top = Math.min(...rects.map((r) => r.top)) - origin.top;
    const right = Math.max(...rects.map((r) => r.right)) - origin.left;
    const bottom = Math.max(...rects.map((r) => r.bottom)) - origin.top;
    out.push({ left: left - 8, top: top - 22, width: right - left + 16, height: bottom - top + 28 });
  }
  return out;
}

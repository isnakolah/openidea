/**
 * The design canvas: pan, zoom, select and move, with comments pinned to what they are about.
 *
 * Drawings lie in one scaled layer; everything that keeps its size (titles, pins, cursors,
 * outlines) lies over it at computed places. Frames take no pointer events of their own, so the
 * canvas sees every gesture. Only what is near the screen is drawn.
 */
import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import clsx from "clsx";
import { setContext } from "@/platform/context";
import { tx as translate, useTx } from "@/platform/i18n";
import type { DesignComment, DesignPresence } from "@/platform/ipc";
import { showStatusInfo } from "@/workbench/contributions";
import { Icon, Spinner, tooltipAttrs } from "@/ui";
import { calledIn } from "../shared/mentions";
import { useMembers } from "../shared/people";
import { anchorAt, pinOnScreen, type Anchor } from "./anchor";
import { Composer } from "./Composer";
import { stepComment } from "./model";
import { snapMove, type Guide } from "./snap";
import { moveFrames, newCommentDraft, openComment, sendComment, setView, useDesign, writeAt } from "./state";
import { PinMark, ThreadActions, ThreadMessages, usePlace } from "./Thread";
import {
  between,
  boundsOf,
  drawnArea,
  firstView,
  fitTo,
  HOME,
  intersects,
  panBy,
  reveal,
  toCanvas,
  toScreen,
  wheelFactor,
  zoomAt,
  zoomStep,
  type Point,
  type Rect,
  type Size,
  type View,
} from "./viewport";
import styles from "./Canvas.module.css";

export interface CanvasNode extends Rect {
  id: string;
  title: string;
  /** Under the title, one line of it. */
  caption?: string | null;
  /** The title of a row, over its first frame. */
  heading?: string | null;
  /** At the end of the title: a switch, a mark. It keeps its size at every zoom. */
  tools?: ReactNode;
  /** For looking only: nothing on it is selected, moved or commented on. */
  looks?: boolean;
  /** A press opens it, though nothing else is done with it here. */
  open?: () => void;
  /** `content` is a whole document. Only the nearest ones are drawn, the others are a sheet with their title. */
  heavy?: boolean;
  titled?: "above" | "below" | "none";
  /** Who draws it now. */
  holder?: string | null;
  /** The person may move it. */
  movable?: boolean;
  /** Outlined without being selected (the option on top). */
  marked?: boolean;
  opacity?: number;
  /** Must not be a new element on every render: a frame's document would be compared again. */
  content: ReactNode;
}

export interface CanvasControls {
  view: View;
  focus(): void;
  zoomIn(): void;
  zoomOut(): void;
  actualSize(): void;
  fit(): void;
  fitSelection(): void;
}

/** The canvas on screen, for its actions and the zoom menu. */
let shown: CanvasControls | null = null;
export const canvasControls = () => shown;

const SNAP = 6;
const CLICK = 3;
const UI = "data-canvas-ui";
const TITLE_ROOM = 44;
/** Narrower than this a title has no room for what stands at its end. */
const TOOLS_ROOM = 150;
/** Documents drawn at once. */
export const MOST_LIVE = 24;
/** Under this zoom nobody can read a drawing. */
export const LEAST_LIVE_ZOOM = 0.12;

const LINE = 18;
/** How far over a frame its words begin. */
const wordsOver = (n: CanvasNode) =>
  n.titled === "none" ? 0 : 22 + (n.caption ? LINE : 0) + (n.heading ? LINE + 8 : 0);

/** Which documents are drawn: those nearest to the middle of the screen, none when all are too small. */
export function liveOf(nodes: readonly CanvasNode[], view: View, screen: Size): ReadonlySet<string> {
  if (view.zoom < LEAST_LIVE_ZOOM) return new Set();
  const middle = toCanvas(view, { x: screen.width / 2, y: screen.height / 2 });
  const far = (n: Rect) => Math.hypot(n.x + n.width / 2 - middle.x, n.y + n.height / 2 - middle.y);
  return new Set(
    nodes
      .filter((n) => n.heavy)
      .sort((a, b) => far(a) - far(b))
      .slice(0, MOST_LIVE)
      .map((n) => n.id),
  );
}

type Gesture =
  | { kind: "pan"; from: Point; view: View }
  | { kind: "place"; from: Point }
  | { kind: "press"; from: Point; open: () => void }
  | { kind: "area"; from: Point; keep: readonly string[] }
  | { kind: "move"; from: Point; ids: readonly string[]; bounds: Rect; clicked: string; add: boolean; moved: boolean };

export interface CanvasProps {
  /** Comments are kept and the view is remembered under it. */
  page: string;
  label: string;
  nodes: readonly CanvasNode[];
  comments: readonly DesignComment[];
  present: readonly DesignPresence[];
  /** Drawn with the frames, at canvas scale. */
  backdrop?: ReactNode;
  /** Drawn over the frames, at the size of the window. */
  children?: (view: View, screen: Size) => ReactNode;
  /** More of the canvas the first view has to show, such as the titles of options. */
  frame?: Rect | null;
  /** Brought into view when it appears. */
  look?: Rect | null;
  onMenu?: (e: { clientX: number; clientY: number }, node: string | null) => void;
  /** Where a comment was asked for, when it is not written on this canvas. */
  onPlace?: (anchor: Anchor) => void;
}

export function Canvas({
  page,
  label,
  nodes,
  comments,
  present,
  backdrop,
  children,
  frame,
  look: shows,
  onMenu,
  onPlace,
}: CanvasProps) {
  const tx = useTx();
  const root = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Size>({ width: 0, height: 0 });
  const kept = useDesign((s) => s.views[page]);
  const tool = useDesign((s) => s.tool);
  const selection = useDesign((s) => s.selection);
  const current = useDesign((s) => s.comment);
  const writing = useDesign((s) => (s.writing?.page === page ? s.writing : null));
  const commentsShown = useDesign((s) => s.commentsShown);
  const [shift, setShift] = useState<{ ids: ReadonlySet<string>; dx: number; dy: number; guides: Guide[] } | null>(
    null,
  );
  const [area, setArea] = useState<Rect | null>(null);
  const [panning, setPanning] = useState<"ready" | "now" | null>(null);
  const gesture = useRef<Gesture | null>(null);

  const extent = useMemo(() => {
    const all = nodes.map((n) => {
      const over = n.titled === "none" ? 0 : wordsOver(n) + 2;
      return { ...n, y: n.y - over, height: n.height + over };
    });
    return boundsOf(frame ? [...all, frame] : all);
  }, [nodes, frame]);
  const view = kept ?? (screen.width ? firstView(extent, screen) : HOME);

  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setScreen({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const look = useCallback((next: View) => setView(page, next), [page]);
  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const middle = { x: screen.width / 2, y: screen.height / 2 };
  const chosen = nodes.filter((n) => selection.includes(n.id));

  const controls: CanvasControls = {
    view,
    focus: () => root.current?.focus({ preventScroll: true }),
    zoomIn: () => look(zoomAt(view, zoomStep(view.zoom, 1), middle)),
    zoomOut: () => look(zoomAt(view, zoomStep(view.zoom, -1), middle)),
    actualSize: () => look(zoomAt(view, 1, middle)),
    fit: () => look(fitTo(extent, screen)),
    fitSelection: () => look(fitTo(boundsOf(chosen) ?? extent, screen, 2)),
  };
  useEffect(() => {
    shown = controls;
  });
  useEffect(
    () => () => {
      shown = null;
      setContext("factoryDesignCanvas", false);
    },
    [],
  );

  // Wheel and pinch need listeners that may cancel the event.
  const onWheel = useEffectEvent((e: WheelEvent) => {
    if ((e.target as Element).closest(`[${UI}=scrolls]`)) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) look(zoomAt(view, view.zoom * wheelFactor(e.deltaY, e.deltaMode), pointOf(e)));
    else {
      const unit = e.deltaMode === 1 ? 16 : 1;
      // A mouse has one wheel: Shift turns it sideways.
      const sideways = e.shiftKey && !e.deltaX;
      look(panBy(view, -(sideways ? e.deltaY : e.deltaX) * unit, sideways ? 0 : -e.deltaY * unit));
    }
  });
  const pinch = useRef(1);
  // WebKit reports a trackpad pinch as a gesture instead of a wheel.
  const onPinch = useEffectEvent((e: Event & { scale?: number; clientX?: number; clientY?: number }) => {
    e.preventDefault();
    if (e.type === "gesturestart") pinch.current = view.zoom;
    else if (e.type === "gesturechange" && e.scale)
      look(zoomAt(view, pinch.current * e.scale, pointOf({ clientX: e.clientX ?? 0, clientY: e.clientY ?? 0 })));
  });
  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => onWheel(e);
    const pinched = (e: Event) => onPinch(e);
    el.addEventListener("wheel", wheel, { passive: false });
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) el.addEventListener(type, pinched);
    return () => {
      el.removeEventListener("wheel", wheel);
      for (const type of ["gesturestart", "gesturechange", "gestureend"]) el.removeEventListener(type, pinched);
    };
  }, []);

  // A comment opened from the list, or a frame picked there, comes into view.
  const rects = useMemo(() => new Map<string, Rect>(nodes.map((n) => [n.id, n])), [nodes]);
  const showComment = useEffectEvent((id: string) => {
    const c = comments.find((x) => x.id === id);
    const at = c && pinOnScreen({ frame: c.frame, x: c.x, y: c.y }, rects, view);
    if (!at || !screen.width) return;
    const p = toCanvas(view, at);
    look(reveal(view, { ...p, width: 1, height: 1 }, screen, 80));
  });
  useEffect(() => {
    if (current) showComment(current);
  }, [current]);
  const showSelection = useEffectEvent(() => {
    const rect = boundsOf(chosen);
    // One picked on the canvas is already there.
    if (rect && screen.width && !gesture.current && !intersects(rect, drawnArea(view, screen, 0)))
      look(reveal(view, rect, screen));
  });
  useEffect(() => {
    showSelection();
  }, [selection]);

  const showArea = useEffectEvent(() => {
    if (shows && screen.width) look(reveal(view, shows, screen));
  });
  const areaKey = shows ? [shows.x, shows.y, shows.width, shows.height].join() : null;
  const isMeasured = screen.width > 0;
  useEffect(() => {
    showArea();
  }, [areaKey, isMeasured]);

  const select = (ids: readonly string[]) => useDesign.setState({ selection: ids });
  const nodeAt = (p: Point) => {
    const c = toCanvas(view, p);
    return nodes.findLast(
      (n) => n.opacity !== 0 && !n.looks && c.x >= n.x && c.x <= n.x + n.width && c.y >= n.y && c.y <= n.y + n.height,
    );
  };
  const openAt = (p: Point) => {
    const c = toCanvas(view, p);
    return nodes.findLast((n) => n.open && c.x >= n.x && c.x <= n.x + n.width && c.y >= n.y && c.y <= n.y + n.height);
  };
  const held = () => showStatusInfo(translate("This frame is being drawn. Comment on it instead."));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest(`[${UI}]`)) return;
    const p = pointOf(e);
    root.current!.focus({ preventScroll: true });
    const start = (g: Gesture) => {
      e.preventDefault();
      gesture.current = g;
      root.current!.setPointerCapture(e.pointerId);
    };
    if (e.button === 1 || (e.button === 0 && panning)) {
      start({ kind: "pan", from: p, view });
      return setPanning("now");
    }
    if (e.button !== 0) return;
    if (tool === "comment") return start({ kind: "place", from: p });
    const titled = target.closest<HTMLElement>("[data-node]")?.dataset.node;
    const node = titled ? nodes.find((n) => n.id === titled) : nodeAt(p);
    const press = node ? undefined : openAt(p)?.open;
    if (press) return start({ kind: "press", from: p, open: press });
    if (!node) return start({ kind: "area", from: p, keep: e.shiftKey ? selection : [] });
    const already = selection.includes(node.id);
    const ids = already ? selection : e.shiftKey ? [...selection, node.id] : [node.id];
    if (!already) select(ids);
    const movable = nodes.filter((n) => ids.includes(n.id) && n.movable);
    start({
      kind: "move",
      from: p,
      ids: movable.map((n) => n.id),
      bounds: boundsOf(movable) ?? node,
      clicked: node.id,
      add: e.shiftKey && already,
      moved: false,
    });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const p = pointOf(e);
    const dx = p.x - g.from.x;
    const dy = p.y - g.from.y;
    if (g.kind === "pan") look(panBy(g.view, dx, dy));
    else if (g.kind === "area") {
      const rect = between(toCanvas(view, g.from), toCanvas(view, p));
      setArea(rect);
      const inside = nodes.filter((n) => n.opacity !== 0 && !n.looks && intersects(n, rect)).map((n) => n.id);
      select([...new Set([...g.keep, ...inside])]);
    } else if (g.kind === "move") {
      if (!g.moved && Math.hypot(dx, dy) < CLICK) return;
      if (!g.moved && !g.ids.length) {
        const node = nodes.find((n) => n.id === g.clicked);
        if (node?.holder && !node.movable) held();
        gesture.current = null;
        return;
      }
      g.moved = true;
      const ids = new Set(g.ids);
      // Holding ⌘ (Ctrl) moves freely.
      const others = e.metaKey || e.ctrlKey ? [] : nodes.filter((n) => !ids.has(n.id) && !n.looks);
      setShift({ ids, ...snapMove(g.bounds, dx / view.zoom, dy / view.zoom, others, SNAP / view.zoom) });
    }
  };

  const stop = () => {
    gesture.current = null;
    setArea(null);
    setShift(null);
    setPanning((now) => (now === "now" ? null : now));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const p = pointOf(e);
    const still = Math.hypot(p.x - g.from.x, p.y - g.from.y) < CLICK * 2;
    if (g.kind === "place" && still) {
      const anchor = anchorAt(
        toCanvas(view, p),
        nodes.filter((n) => n.opacity !== 0 && (n.open || !n.looks)),
      );
      if (onPlace) onPlace(anchor);
      else writeAt(page, anchor);
    } else if (g.kind === "press" && still) g.open();
    else if (g.kind === "move" && !g.moved)
      select(g.add ? selection.filter((id) => id !== g.clicked) : e.shiftKey ? selection : [g.clicked]);
    else if (g.kind === "move" && shift && (shift.dx || shift.dy)) moveBy(g.ids, shift.dx, shift.dy);
    else if (g.kind === "area" && !area) {
      if (!g.keep.length) select([]);
      openComment(null);
    }
    stop();
  };
  const moveBy = (ids: readonly string[], dx: number, dy: number) =>
    void moveFrames(
      Object.fromEntries(nodes.filter((n) => ids.includes(n.id)).map((n) => [n.id, { x: n.x + dx, y: n.y + dy }])),
    );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest("textarea, input, select, [role=menu], [role=combobox]")) return;
    const onButton = target.closest("button") !== null;
    const command = e.metaKey || e.ctrlKey;
    const done = (run?: () => void) => {
      e.preventDefault();
      e.stopPropagation();
      run?.();
    };
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === "Escape") {
      if (gesture.current) stop();
      else if (tool === "comment") useDesign.setState({ tool: "select" });
      else if (current) {
        openComment(null);
        root.current!.focus({ preventScroll: true });
      } else if (selection.length) select([]);
      else return;
      done();
    } else if (command && (e.key === "=" || e.key === "+")) done(() => controls.zoomIn());
    else if (command && e.key === "-") done(() => controls.zoomOut());
    else if (command && e.key === "0") done(() => controls.actualSize());
    else if (command && e.key === "a") done(() => select(nodes.filter((n) => !n.looks).map((n) => n.id)));
    else if (command || e.altKey) return;
    else if (e.key === " " && !onButton) {
      if (!panning) setPanning("ready");
      done();
    } else if (e.code === "Digit1" && e.shiftKey) done(() => controls.fit());
    else if (e.code === "Digit2" && e.shiftKey) done(() => controls.fitSelection());
    else if (arrow) {
      const [ax, ay] = arrow as [number, number];
      const movable = chosen.filter((n) => n.movable);
      if (movable.length) {
        const by = e.shiftKey ? 10 : 1;
        moveBy(
          movable.map((n) => n.id),
          ax * by,
          ay * by,
        );
      } else if (chosen.some((n) => n.holder)) held();
      else look(panBy(view, -ax * 60, -ay * 60));
      done();
    } else if (e.key.toLowerCase() === "n") {
      openComment(stepComment(comments, current, e.shiftKey ? -1 : 1)?.id ?? null);
      done();
    } else if (e.key === "v") done(() => useDesign.setState({ tool: "select" }));
    else if (e.key === "c") {
      // With a frame selected the comment starts on it, so no pointer is needed.
      const on = chosen[0];
      if (on) writeAt(page, { frame: on.id, x: 0.5, y: 0.5 });
      else useDesign.setState({ tool: "comment" });
      done();
    }
  };

  const drawn = drawnArea(view, screen);
  const visible = screen.width
    ? nodes.filter((n) => n.opacity !== 0 || n.titled === "none").filter((n) => intersects(n, drawn))
    : [];
  const live = liveOf(visible, view, screen);
  const shifted = (n: CanvasNode): Rect => (shift?.ids.has(n.id) ? { ...n, x: n.x + shift.dx, y: n.y + shift.dy } : n);
  const places = shift ? new Map<string, Rect>(nodes.map((n) => [n.id, shifted(n)])) : rects;
  const thread = current ? comments.find((c) => c.id === current) : undefined;

  return (
    <div
      ref={root}
      role="region"
      aria-label={label}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the canvas has keys of its own
      tabIndex={0}
      className={clsx(
        styles.canvas,
        tool === "comment" && styles.commenting,
        panning && styles.panReady,
        panning === "now" && styles.panning,
      )}
      style={dots(view)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={stop}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      onContextMenu={(e) => {
        if ((e.target as Element).closest(`[${UI}]`) || !onMenu) return;
        e.preventDefault();
        const titled = (e.target as Element).closest<HTMLElement>("[data-node]")?.dataset.node;
        const node = titled ?? nodeAt(pointOf(e))?.id ?? null;
        const opens = node === null ? openAt(pointOf(e)) : undefined;
        if (opens) return onMenu(e, opens.id);
        if (node && !selection.includes(node)) select([node]);
        onMenu(e, node);
      }}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => e.key === " " && setPanning((now) => (now === "ready" ? null : now))}
      onFocus={() => setContext("factoryDesignCanvas", true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setPanning(null);
        setContext("factoryDesignCanvas", false);
      }}
    >
      <div className={styles.world} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        {backdrop}
        {visible.map((n) => {
          const r = shifted(n);
          return (
            <Drawing
              key={n.id}
              x={r.x}
              y={r.y}
              width={n.width}
              height={n.height}
              opacity={n.opacity}
              content={!n.heavy || live.has(n.id) ? n.content : <Sheet title={n.title} />}
            />
          );
        })}
      </div>

      {visible.map((n) => {
        const r = shifted(n);
        const at = toScreen(view, r);
        const width = r.width * view.zoom;
        const height = r.height * view.zoom;
        const on = selection.includes(n.id);
        return (
          <div key={n.id}>
            {(on || n.marked) && n.opacity !== 0 && (
              <span
                className={styles.outline}
                style={{ left: at.x - 5, top: at.y - 5, width: width + 10, height: height + 10 }}
              />
            )}
            {n.titled !== "none" && width >= TITLE_ROOM && (
              <NodeWords node={n} on={on} left={at.x} frame={at.y} below={at.y + height + 5} width={width} />
            )}
          </div>
        );
      })}

      {shift?.guides.map((g) => {
        const a = toScreen(view, g.axis === "x" ? { x: g.at, y: g.from } : { x: g.from, y: g.at });
        const length = (g.to - g.from) * view.zoom;
        return (
          <i
            key={`${g.axis}${g.at}`}
            className={styles.guide}
            style={{ left: a.x, top: a.y, width: g.axis === "x" ? 1 : length, height: g.axis === "x" ? length : 1 }}
          />
        );
      })}
      {area && <Area rect={area} view={view} />}

      {children?.(view, screen)}

      {comments.map((c) => {
        const at = pinOnScreen({ frame: c.frame, x: c.x, y: c.y }, places, view);
        if (!at || at.x < -30 || at.y < -30 || at.x > screen.width + 30 || at.y > screen.height + 30) return null;
        return <Pin key={c.id} comment={c} at={at} open={c.id === current} />;
      })}
      {present.map((p, i) => {
        const at = p.member === "You" ? null : pinOnScreen({ frame: p.frame, x: p.x, y: p.y }, places, view);
        return at && <Cursor key={p.member} at={at} color={CURSOR_COLOURS[i % CURSOR_COLOURS.length]!} />;
      })}
      {thread && !commentsShown && !writing && (
        <Card
          at={pinOnScreen({ frame: thread.frame, x: thread.x, y: thread.y }, places, view)}
          screen={screen}
          label={tx`Comment ${thread.number}`}
        >
          <ThreadMessages comment={thread} />
          <ThreadActions comment={thread} onResolved={() => root.current?.focus({ preventScroll: true })} />
        </Card>
      )}
      {writing && (
        <NewComment
          writing={writing}
          at={pinOnScreen(writing, places, view)}
          screen={screen}
          onClose={() => {
            useDesign.setState({ writing: null });
            root.current!.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}

const dots = (view: View): CSSProperties => {
  // Closer than 10 px the dots would be noise: every other one is left out.
  let gap = 20 * view.zoom;
  while (gap < 10) gap *= 2;
  return { backgroundSize: `${gap}px ${gap}px`, backgroundPosition: `${view.x}px ${view.y}px` };
};

const Drawing = memo(function Drawing({
  x,
  y,
  width,
  height,
  opacity,
  content,
}: Rect & { opacity?: number; content: ReactNode }) {
  return (
    <div
      className={styles.drawing}
      style={{ left: x, top: y, width, height, opacity, visibility: opacity === 0 ? "hidden" : undefined }}
    >
      {content}
    </div>
  );
});

/** A drawing that is not drawn now: too far away, too small, or one too many. */
const Sheet = memo(function Sheet({ title }: { title: string }) {
  return (
    <span className={styles.sheet} data-sheet="">
      {title}
    </span>
  );
});

/** The words over a frame, or its title under it. */
function NodeWords({
  node,
  on,
  left,
  frame,
  below,
  width,
}: {
  node: CanvasNode;
  on: boolean;
  left: number;
  /** The top of the frame on screen. */
  frame: number;
  below: number;
  width: number;
}) {
  const under = node.titled === "below";
  const caption = under ? null : node.caption;
  const title = under ? below : frame - 22 - (caption ? LINE : 0);
  return (
    <>
      {node.heading && !under && (
        <h3 className={styles.rowTitle} style={{ left, top: title - LINE - 8 }}>
          {node.heading}
        </h3>
      )}
      <div className={styles.titleRow} style={{ left, top: title, width: under ? undefined : width, maxWidth: width }}>
        <NodeTitle node={node} on={on} width={width} />
        {node.tools && width >= TOOLS_ROOM && <span className={styles.titleTools}>{node.tools}</span>}
      </div>
      {caption && (
        <p
          className={styles.caption}
          style={{ left, top: title + LINE, maxWidth: width }}
          {...tooltipAttrs(caption, undefined, true)}
        >
          {caption}
        </p>
      )}
    </>
  );
}

function NodeTitle({ node, on, width }: { node: CanvasNode; on: boolean; width: number }) {
  const tx = useTx();
  const held = !!node.holder && node.holder !== "You";
  const said = [node.title, held && tx("Being drawn")].filter(Boolean).join(", ");
  if (node.looks)
    return (
      <span className={styles.title}>
        <b>{node.title}</b>
      </span>
    );
  return (
    <button
      type="button"
      data-node={node.id}
      aria-pressed={on}
      aria-label={said}
      className={clsx(styles.title, node.titled === "below" && styles.below, on && styles.titleOn)}
      // The pointer selects through the canvas; this is the keyboard's way.
      onClick={(e) => e.detail === 0 && useDesign.setState({ selection: on ? [] : [node.id] })}
      {...tooltipAttrs(said, undefined, true)}
    >
      <b>{node.title}</b>
      {held && <span>{tx("Being drawn")}</span>}
      {held && width > 120 && <Spinner size={12} />}
    </button>
  );
}

function Area({ rect, view }: { rect: Rect; view: View }) {
  const at = toScreen(view, rect);
  return (
    <i
      className={styles.area}
      style={{ left: at.x, top: at.y, width: rect.width * view.zoom, height: rect.height * view.zoom }}
    />
  );
}

function Pin({ comment, at, open }: { comment: DesignComment; at: Point; open: boolean }) {
  const tx = useTx();
  const place = usePlace(comment);
  const first = comment.messages[0];
  const by = tx(calledIn(first?.by ?? "", useMembers()));
  return (
    <button
      type="button"
      data-canvas-ui=""
      className={styles.pin}
      style={{ left: at.x, top: at.y - 24, zIndex: open ? 1 : undefined }}
      aria-expanded={open}
      aria-label={tx`Comment ${comment.number}, ${place}`}
      onClick={() => openComment(open ? null : comment.id)}
      {...tooltipAttrs(first && `${by}: ${first.text}`, undefined, true)}
    >
      <PinMark comment={comment} open={open} />
    </button>
  );
}

const CURSOR_COLOURS = ["var(--accent)", "var(--success)", "var(--warning)", "var(--danger)"];

function Cursor({ at, color }: { at: Point; color: string }) {
  return (
    <span
      className={styles.cursor}
      style={{ left: at.x, top: at.y, "--cursor": color } as CSSProperties}
      aria-hidden="true"
    >
      <svg width="14" height="16" viewBox="0 0 14 16">
        <path d="M1 1l12 6-5.5 1.5L5 14z" />
      </svg>
    </span>
  );
}

const CARD_WIDTH = 270;

/** A card beside a pin that stays inside the canvas. */
function Card({ at, screen, label, children }: { at: Point | null; screen: Size; label: string; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  // Measured on every render: a reply or a longer draft makes the card taller.
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- setting the same height again ends it
  useLayoutEffect(() => setHeight(card.current?.offsetHeight ?? 0));
  if (!at) return null;
  const left = Math.max(8, Math.min(at.x - 28, screen.width - CARD_WIDTH - 8));
  const below = at.y + 8;
  const top = below + height > screen.height - 8 ? Math.max(8, at.y - 32 - height) : below;
  return (
    <div
      ref={card}
      data-canvas-ui="scrolls"
      role="dialog"
      aria-label={label}
      className={styles.card}
      style={{ left, top, width: CARD_WIDTH, maxHeight: Math.max(120, screen.height - 16) }}
    >
      {children}
    </div>
  );
}

function NewComment({
  writing,
  at,
  screen,
  onClose,
}: {
  writing: Anchor & { page: string };
  at: Point | null;
  screen: Size;
  onClose: () => void;
}) {
  const tx = useTx();
  const place = usePlace(writing);
  if (!at) return null;
  return (
    <>
      <span className={clsx(styles.pin, styles.newPin)} style={{ left: at.x, top: at.y - 24 }} aria-hidden="true">
        <Icon name="plus" size={12} />
      </span>
      <Card at={at} screen={screen} label={tx`New comment on ${place}`}>
        <Composer
          compact
          autoFocus
          place={newCommentDraft(writing.page)}
          label={tx`Comment on ${place}`}
          placeholder={tx`Comment on ${place}`}
          onSend={sendComment}
          onCancel={onClose}
        />
      </Card>
    </>
  );
}

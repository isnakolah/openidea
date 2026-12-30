/**
 * The design canvas: every design of the book on one sheet. The large one of the Design tool and the small
 * windows elsewhere are this same component; they differ in where they start and in what stands around the sheet.
 *
 * Drawings lie in one scaled layer; everything that keeps its size (names, pins, cursors, outlines) lies over
 * it. The pointer goes to the canvas, which finds the frame under it. Only what is near is in the page.
 */
import {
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
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignComment } from "@/platform/ipc";
import { reducedMotion } from "@/platform/motion";
import { projectIdentity, useProject } from "@/platform/project";
import { IconButton, showContextMenu } from "@/ui";
import { LARGE_CANVAS, openLargeCanvas, showBeside, showInPlace, type CanvasPlace, type FlyOptions } from "./canvasApi";
import { BesideCard, Cursor, CURSOR_COLOURS, FrameToolbar, NewComment, Pin, PinCard, UnderFrame } from "./CanvasCards";
import { Drawings, factsOf, FrameHits, MARK_ROOM, pictureOf } from "./CanvasFrames";
import { Names } from "./CanvasNames";
import {
  clampView,
  exactOf,
  firstOf,
  firstPlace,
  fitArea,
  fitWidth,
  framesNear,
  isFilled,
  keepPlace,
  keptPlace,
  keptView,
  LARGE,
  LOOK_WIDTH,
  lookOn,
  namesBeside,
  nearestFirst,
  NO_LOOKS,
  onScreen,
  openedView,
  resized,
  revealed,
  scrolled,
  SMALL,
  targetOf,
  topOf,
  topView,
  viewAt,
  viewOf,
  wantsLive,
  withFrames,
  zoomed,
} from "./canvasRules";
import {
  focusOn,
  goesAlong,
  leaveFollow,
  registerCanvas,
  tellLookedAt,
  useCanvas,
  useLive,
  wantLive,
  type CanvasControls,
  type CanvasUi,
} from "./canvasStore";
import { CanvasScroll } from "./CanvasScroll";
import { addItems, CanvasTools, zoomItems } from "./CanvasView";
import { menuOfFrame } from "./frameMenu";
import { keptPicturesMoving, pictureWait, usePictureRefusals, wantKeptPictures } from "./keptPictures";
import { WHOLE_BOOK } from "./model";
import { frameAt, framesIn, nearestFrame, nextFrame, type PlacedFrame, type Placement } from "./place";
import { placementOf } from "./placement";
import { openComment, useDesign, writeAt } from "./state";
import { ThreadActions, ThreadMessages } from "./Thread";
import {
  boundsOf,
  drawnArea,
  HOME,
  intersects,
  panBy,
  toCanvas,
  toScreen,
  wheelFactor,
  zoomStep,
  type Point,
  type Rect,
  type Size,
  type View,
} from "./viewport";
import styles from "./Canvas.module.css";

const CLICK = 6;
const UI = "data-canvas-ui";
const REST_MS = 150;
const FLY_MS = 200;
const FOLLOW_MS = 2000;
/** Wheel events closer than this are one scroll. */
const SCROLL_GAP = 200;
const NOWHERE: Size = { width: 0, height: 0 };
const NONE: readonly string[] = [];
const NO_MARKS: CanvasUi["marks"] = new Map();

interface At {
  view: View;
  placement: Placement;
  screen: Size;
}

type Gesture =
  | { kind: "pan"; from: Point; view: View }
  | { kind: "place"; from: Point }
  | { kind: "press"; from: Point; key: string | null; add: boolean };

export interface DesignCanvasProps {
  id: string;
  book: DesignBook;
  label: string;
  /** Where a small window starts; the large canvas starts where the person was. */
  start?: CanvasPlace;
  marked?: readonly string[];
  faded?: readonly string[];
  still?: boolean;
  notes?: ReadonlyMap<string, string>;
  /** At the corner of a small window. */
  corner?: ReactNode;
}

/** Where a comment is on the sheet, and where on that frame. */
function pinOf(p: Placement, c: Pick<DesignComment, "page" | "frame" | "frameState" | "x" | "y">) {
  if (c.frame === null) {
    const design = p.designByKey.get(c.page);
    const frame = design && firstOf(p, design);
    return frame ? { frame, x: 0, y: 0 } : null;
  }
  const entry = c.page === WHOLE_BOOK ? p.frameByKey.get(`entry:${c.frame}`) : undefined;
  const frame = entry ?? (c.frameState === null ? null : p.frameBySpot.get(`${c.frame}/${c.frameState}`));
  const on = frame ?? frameAt(p, c.frame);
  return on && { frame: on, x: c.x, y: c.y };
}

const partOf = ({ frame, x, y }: { frame: Rect; x: number; y: number }): Point => ({
  x: frame.x + x * frame.width,
  y: frame.y + y * frame.height,
});

export function DesignCanvas({ id, book, label, start, marked, faded, still, notes, corner }: DesignCanvasProps) {
  const tx = useTx();
  const large = id === LARGE_CANVAS;
  const around = large ? LARGE : SMALL;
  const placement = placementOf(book);
  const project = useProject((s) => projectIdentity(s.project) ?? "");
  const root = useRef<HTMLDivElement>(null);

  const chosen = useDesign((s) => (large ? s.selection : NONE));
  const [own, setOwn] = useState<readonly string[]>(NONE);
  const selection = large ? chosen : own;
  const tool = useDesign((s) => (large ? s.tool : "select"));
  const current = useDesign((s) => (large ? s.comment : null));
  const writing = useDesign((s) => (large ? s.writing : null));
  const commentsShown = useDesign((s) => s.commentsShown);
  const going = useDesign((s) => (large ? s.going : null));
  const ui = useCanvas((s) => (large ? s : null));
  const [entered, setEntered] = useState(false);
  const [panning, setPanning] = useState<"ready" | "now" | null>(null);
  const gesture = useRef<Gesture | null>(null);

  // -------------------------------------------------------------------------
  // Where it is looked at from

  const [screen, setScreen] = useState<Size>(NOWHERE);
  const [at, setAt] = useState<At | null>(null);
  const isShown = screen.width > 0 && screen.height > 0;
  let now = at;
  if (isShown) {
    if (!at) {
      const first = large
        ? firstPlace(placement, keptPlace(project), screen, around)
        : ((start && viewAt(placement, start, screen, around, true)) ?? topView(placement, screen, around));
      now = { view: first, placement, screen };
    } else if (at.placement !== placement || at.screen !== screen) {
      let { view } = at;
      if (at.placement !== placement) {
        view = keptView(view, at.placement, placement, at.screen);
        // What was in view is gone, and nothing else is there.
        if (!framesIn(placement, drawnArea(view, at.screen, 0)).length)
          view = clampView(view, placement, at.screen, around);
      }
      if (at.screen !== screen) view = resized(view, placement, at.screen, screen, around);
      now = { view, placement, screen };
    }
    if (now !== at) setAt(now);
  }
  const view = now?.view ?? HOME;

  /** Several events may come before the canvas is drawn again, so they go on from here. */
  const latest = useRef(view);
  useLayoutEffect(() => {
    latest.current = view;
  }, [view]);
  const flight = useRef<{ frame: number; to: View } | null>(null);
  const [isMoving, setMoving] = useState(false);
  const rest = useRef(0);

  useLayoutEffect(() => {
    const el = root.current!;
    // A hidden canvas has no size; the last one it had is kept with its view.
    const measure = () =>
      setScreen((s) => {
        const next = { width: el.clientWidth, height: el.clientHeight };
        return s.width === next.width && s.height === next.height ? s : next;
      });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const place = (next: View) => {
    latest.current = next;
    setAt({ view: next, placement, screen });
    setMoving(true);
    keptPicturesMoving(true, id);
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => {
      setMoving(false);
      keptPicturesMoving(false, id);
    }, REST_MS);
  };
  const land = () => {
    if (flight.current) cancelAnimationFrame(flight.current.frame);
    flight.current = null;
  };
  /** Where the canvas is, or will be in a moment. */
  const base = () => flight.current?.to ?? latest.current;
  /** The person moves it themselves. */
  const look = (next: View) => {
    land();
    if (large) leaveFollow();
    place(next);
  };
  const flyOver = (to: View, atOnce = false) => {
    land();
    const from = latest.current;
    if (atOnce || reducedMotion()) return place(to);
    const middle = { x: screen.width / 2, y: screen.height / 2 };
    const [a, b] = [toCanvas(from, middle), toCanvas(to, middle)];
    let began: number | null = null;
    const step = (time: number) => {
      began ??= time;
      const t = Math.min(1, (time - began) / FLY_MS);
      if (t >= 1) {
        flight.current = null;
        return place(to);
      }
      const zoom = from.zoom * (to.zoom / from.zoom) ** t;
      const on = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      place({ zoom, x: middle.x - on.x * zoom, y: middle.y - on.y * zoom });
      flight.current = { frame: requestAnimationFrame(step), to };
    };
    flight.current = { frame: requestAnimationFrame(step), to };
  };

  // -------------------------------------------------------------------------
  // Choosing, going and opening

  const cursor = selection.findLast((key) => placement.frameByKey.has(key)) ?? null;
  const cursorFrame = cursor === null ? null : placement.frameByKey.get(cursor)!;
  /** The frame that takes the keyboard once it is drawn. */
  const wanted = useRef<string | null>(null);
  const focusRoot = () => root.current?.focus({ preventScroll: true });
  const buttonOf = (key: string) =>
    [...root.current!.querySelectorAll<HTMLElement>("[data-frame]")].find((el) => el.dataset.frame === key);
  const focus = () =>
    cursor === null ? focusRoot() : (buttonOf(cursor) ?? root.current)?.focus({ preventScroll: true });
  // The editor area gives the keyboard to the tab around the large canvas, which hands it on.
  const takeOver = useEffectEvent(focus);
  useEffect(() => {
    const host = large ? root.current?.closest<HTMLElement>("[data-editor-focus]") : null;
    if (!host) return;
    const onFocus = (e: FocusEvent) => {
      if (e.target === host) takeOver();
    };
    host.addEventListener("focus", onFocus);
    if (document.activeElement === host) takeOver();
    return () => host.removeEventListener("focus", onFocus);
  }, [large]);
  useEffect(() => {
    if (wanted.current === null) return;
    const button = buttonOf(wanted.current);
    if (!button) return;
    wanted.current = null;
    button.focus({ preventScroll: true });
  });

  const choose = (keys: readonly string[], focusOnIt = true) => {
    if (large) useDesign.setState({ selection: keys });
    else setOwn(keys);
    if (!focusOnIt) return;
    wanted.current = keys.at(-1) ?? null;
    if (!keys.length) focusRoot();
  };

  const fly = (to: CanvasPlace, options: Omit<FlyOptions, "canvas"> = {}, atOnce = false): boolean => {
    if (!isShown) return false;
    const target = targetOf(placement, to);
    const next = viewAt(placement, to, screen, around, !large);
    if (!target || !next) return false;
    if (large) {
      const { follow } = useCanvas.getState();
      if (options.choose && !follow?.agents.some((a) => a.frame === target.frame?.key)) leaveFollow();
      useCanvas.setState({ opened: null, tried: null });
    }
    if (options.choose && target.frame) choose([target.frame.key], options.focus === true);
    else if (options.focus) focusRoot();
    flyOver(next, atOnce);
    return true;
  };

  const openFrame = (key: string) => {
    const frame = placement.frameByKey.get(key);
    if (!frame || !isShown) return;
    if (!large) return void openLargeCanvas({ at: "spot", spot: key }, { choose: true, focus: true });
    const { opened } = useCanvas.getState();
    if (opened?.key === key) return useCanvas.setState({ tried: key });
    leaveFollow();
    useCanvas.setState({
      tried: null,
      opened: { key, back: opened?.back ?? exactOf(placement, base(), screen), chosen: opened?.chosen ?? [key] },
    });
    choose([key]);
    flyOver(openedView(frame, placement, screen, around));
    tellLookedAt(frame);
  };
  const closeOpened = () => {
    const { opened } = useCanvas.getState();
    useCanvas.setState({ opened: null, tried: null });
    if (!opened) return;
    choose(opened.chosen);
    const back = opened.back && viewOf(placement, opened.back, screen);
    if (back) flyOver(back);
  };

  const comment = (frame: PlacedFrame, x = 0.5, y = 0.5) => {
    const page = frame.role === "entry" ? WHOLE_BOOK : frame.frame?.split("/")[0];
    if (!page) return;
    writeAt(page, { frame: frame.entry ?? frame.frame, state: frame.state, x, y }, undefined, frame.key);
  };

  const middle = { x: screen.width / 2, y: screen.height / 2 };
  const zoomTo = (zoom: number) => look(zoomed(base(), placement, screen, around, zoom, middle));
  const controls: CanvasControls = {
    focus,
    zoomIn: () => zoomTo(zoomStep(base().zoom, 1)),
    zoomOut: () => zoomTo(zoomStep(base().zoom, -1)),
    actualSize: () => zoomTo(1),
    fit: () => look(fitWidth(base(), placement, screen, around)),
    fitSelection: () => {
      const area = boundsOf(selection.flatMap((key) => placement.frameByKey.get(key) ?? []));
      if (large) leaveFollow();
      if (area) flyOver(fitArea(area, placement, screen, around));
    },
    step: (direction) => {
      const next = cursor ? nextFrame(placement, cursor, direction) : nearestFrame(placement, toCanvas(base(), middle));
      if (!next) return;
      if (large && useCanvas.getState().opened) return openFrame(next.key);
      if (large) leaveFollow();
      choose([next.key]);
      const to = revealed(base(), next, screen, around);
      if (to !== base()) flyOver(to);
    },
    page: (by) => {
      if (large) leaveFollow();
      const height = Math.max(80, screen.height - around.bar - around.bottom);
      flyOver(scrolled(base(), placement, screen, around, 0, -by * height));
    },
    end: (which) => {
      if (large) leaveFollow();
      const far = which === "top" ? Infinity : -Infinity;
      flyOver(clampView({ ...base(), y: far }, placement, screen, around));
    },
    open: () => {
      if (cursor !== null) openFrame(cursor);
      else if (!large) openHere();
    },
    comment: () => {
      if (cursorFrame) comment(cursorFrame);
      else useDesign.setState({ tool: "comment" });
    },
  };
  const openHere = () => {
    const exact = isShown && exactOf(placement, base(), screen);
    void openLargeCanvas(exact ? { at: "view", view: exact } : (start ?? { at: "top" }), { focus: true });
  };
  const handle = {
    fly: (to: CanvasPlace, options?: Omit<FlyOptions, "canvas">) => fly(to, options),
    where: (): CanvasPlace | null => {
      const exact = isShown ? exactOf(placement, base(), screen) : null;
      return exact && { at: "view", view: exact };
    },
    controls,
    open: openFrame,
  };
  const newest = useRef(handle);
  useLayoutEffect(() => {
    newest.current = handle;
  });
  const tellFocus = useEffectEvent(() => {
    focusOn(id);
    setContext(large ? "factoryDesignCanvas" : "factoryDesignWindow", true);
  });
  useEffect(() => {
    const call =
      (name: keyof CanvasControls) =>
      (...args: unknown[]) =>
        (newest.current.controls[name] as (...given: unknown[]) => void)(...args);
    const off = registerCanvas({
      id,
      controls: {
        focus: call("focus"),
        zoomIn: call("zoomIn"),
        zoomOut: call("zoomOut"),
        actualSize: call("actualSize"),
        fit: call("fit"),
        fitSelection: call("fitSelection"),
        step: call("step"),
        page: call("page"),
        end: call("end"),
        open: call("open"),
        comment: call("comment"),
      },
      fly: (to, options) => newest.current.fly(to, options),
      where: () => newest.current.where(),
    });
    // It may have the keyboard before it is known.
    if (root.current?.contains(document.activeElement)) tellFocus();
    return () => {
      off();
      if (flight.current) cancelAnimationFrame(flight.current.frame);
      window.clearTimeout(rest.current);
      keptPicturesMoving(false, id);
      wantKeptPictures([], id);
      wantLive(id, null);
      setContext(large ? "factoryDesignCanvas" : "factoryDesignWindow", false);
      if (large) useCanvas.setState({ top: null, opened: null, tried: null });
    };
  }, [id, large]);

  // Where it was sent before it was there, or from somewhere else.
  const arrived = useRef(false);
  const go = useEffectEvent(() => {
    const { going: to } = useDesign.getState();
    if (to) {
      useDesign.setState({ going: null });
      fly(to.place, to.options, !arrived.current);
    }
    arrived.current = true;
  });
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the canvas is sent from outside React
    if (isShown) go();
  }, [going, isShown]);

  // -------------------------------------------------------------------------
  // At rest: what is live, what is kept, and what was looked at

  const looks = useRef(NO_LOOKS);
  const lookAround = useEffectEvent((): number | null => {
    const visible = isShown
      ? framesIn(placement, drawnArea(view, screen, 0)).filter((f) => f.width * view.zoom >= LOOK_WIDTH)
      : [];
    const names = new Map(visible.map((f) => [`${f.key}\n${factsOf(book, f, tx).digest ?? ""}`, f]));
    const { looks: next, due, wait } = lookOn(looks.current, [...names.keys()], Date.now());
    looks.current = next;
    for (const name of due) tellLookedAt(names.get(name)!);
    return wait;
  });
  const refusals = usePictureRefusals();
  /** Answers how long the picture that comes first may still take. */
  const settle = useEffectEvent((): number | null => {
    const near = isShown ? nearestFirst(framesNear(placement, view, screen), view, screen) : [];
    wantKeptPictures(
      near.flatMap((f) => pictureOf(book, f) ?? []),
      id,
    );
    let wait: number | null = null;
    // What is live stays so while it is near, also when its picture comes.
    const was = useLive.getState().live.get(id);
    const isLive = (f: PlacedFrame) => {
      if (!still || entered || was?.has(f.key)) return true;
      const want = pictureOf(book, f);
      const left = want ? pictureWait(want) : 0;
      if (left) wait = Math.min(wait ?? left, left);
      return left === 0;
    };
    wantLive(id, wantsLive(near.filter(isLive), view, screen));
    if (!large || !isShown) return wait;
    const exact = exactOf(placement, view, screen);
    if (exact) keepPlace(project, { ...exact, filled: isFilled(view, placement, screen, around) });
    const { top } = useCanvas.getState();
    const inView = cursorFrame && intersects(cursorFrame, drawnArea(view, screen, 0));
    const design = inView ? cursorFrame.design : top?.design;
    const page = design == null ? null : (placement.designByKey.get(design)?.page ?? null);
    if (page !== null && page !== useDesign.getState().page) useDesign.setState({ page });
    return wait;
  });
  // The list goes along while the canvas moves.
  useEffect(() => {
    if (!large || !isShown) return;
    const top = topOf(placement, view, around);
    const before = useCanvas.getState().top;
    if (top?.band !== before?.band || top?.design !== before?.design) useCanvas.setState({ top });
  }, [large, isShown, placement, view, around]);
  useEffect(() => {
    if (isMoving) return;
    let late = 0;
    const rest = () => {
      const wait = settle();
      if (wait !== null) late = window.setTimeout(rest, wait);
    };
    rest();
    let timer = 0;
    const next = () => {
      const wait = lookAround();
      if (wait !== null) timer = window.setTimeout(next, wait);
    };
    next();
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(late);
    };
  }, [isMoving, view, placement, screen, entered, cursor, refusals]);

  // -------------------------------------------------------------------------
  // Comments, agents, and what is shown at a frame

  const showComment = useEffectEvent((opened: string) => {
    const c = book.comments.find((x) => x.id === opened);
    const pin = c && pinOf(placement, c);
    if (!pin || !isShown) return;
    const p = partOf(pin);
    // Far out there is no pin to see.
    const near = pin.frame.width * base().zoom >= LOOK_WIDTH ? base() : fitArea(pin.frame, placement, screen, around);
    flyOver(revealed(near, { x: p.x, y: p.y, width: 1, height: 1 }, screen, around));
  });
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a comment is opened from the list too
    if (current !== null && isShown) showComment(current);
  }, [current, isShown]);

  const follow = ui?.follow ?? null;
  const went = useRef<{ frame: string | null; at: number }>({ frame: null, at: -Infinity });
  const along = useEffectEvent((frame: string) => {
    if (!goesAlong()) return;
    went.current = { frame, at: Date.now() };
    const to = viewAt(placement, { at: "spot", spot: frame }, screen, around, false);
    if (to && isShown) flyOver(to);
  });
  const first = follow?.agents[0]?.frame ?? null;
  const goAlong = follow?.goAlong ?? false;
  useEffect(() => {
    if (!goAlong) went.current.frame = null;
    if (!goAlong || first === null || first === went.current.frame) return;
    const timer = window.setTimeout(() => along(first), Math.max(0, went.current.at + FOLLOW_MS - Date.now()));
    return () => window.clearTimeout(timer);
  }, [first, goAlong]);

  const inPlace = ui?.inPlace ?? null;
  const isInPlace = inPlace !== null;
  useEffect(() => {
    if (!large) return;
    setContext("factoryDesignInPlace", isInPlace);
    return () => setContext("factoryDesignInPlace", false);
  }, [large, isInPlace]);

  const tried = ui?.tried ?? null;
  const give = useEffectEvent((key: string) => {
    const frame = placement.frameByKey.get(key);
    if (!frame) return useCanvas.setState({ tried: null });
    const { opened } = useCanvas.getState();
    if (opened?.key === key) return;
    useCanvas.setState({
      opened: { key, back: opened?.back ?? exactOf(placement, base(), screen), chosen: opened?.chosen ?? [key] },
    });
    flyOver(openedView(frame, placement, screen, around));
  });
  useEffect(() => {
    if (tried === null) return;
    // oxlint-disable-next-line react/set-state-in-effect -- a frame is tried from its toolbar too
    give(tried);
    // Its document may still have to be read.
    let left = 40;
    const timer = window.setInterval(() => {
      const drawing = [...root.current!.querySelectorAll<HTMLElement>("[data-drawing]")].find(
        (el) => el.dataset.drawing === tried,
      );
      const page = drawing?.querySelector("iframe");
      page?.focus({ preventScroll: true });
      if (page || --left <= 0) window.clearInterval(timer);
    }, 50);
    return () => window.clearInterval(timer);
  }, [tried]);

  // -------------------------------------------------------------------------
  // The pointer

  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const frameUnder = (p: Point): PlacedFrame | null =>
    framesIn(placement, { ...toCanvas(latest.current, p), width: 0.01, height: 0.01 }).at(-1) ?? null;

  /** The frame an event is about: its button when it has the event, else what lies there. */
  const frameOf = (e: { target: EventTarget; clientX: number; clientY: number }): PlacedFrame | null => {
    const key = (e.target as Element).closest<HTMLElement>("[data-frame]")?.dataset.frame;
    return (key !== undefined && placement.frameByKey.get(key)) || frameUnder(pointOf(e));
  };

  // A scroll that began on the page around a small window stays the page's.
  const began = useRef<{ on: EventTarget | null; last: number }>({ on: null, last: -Infinity });
  useEffect(() => {
    if (large) return;
    const onAny = (e: WheelEvent) => {
      if (e.timeStamp - began.current.last > SCROLL_GAP) began.current.on = e.target;
      began.current.last = e.timeStamp;
    };
    window.addEventListener("wheel", onAny, { capture: true, passive: true });
    return () => window.removeEventListener("wheel", onAny, { capture: true });
  }, [large]);

  // Wheel and pinch need listeners that may cancel the event.
  const onWheel = useEffectEvent((e: WheelEvent) => {
    if (!isShown || (e.target as Element).closest(`[${UI}=scrolls]`)) return;
    const isZoom = e.ctrlKey || e.metaKey;
    if (!isZoom && !large && (!entered || !root.current!.contains(began.current.on as Node | null))) return;
    e.preventDefault();
    if (isZoom) {
      const zoom = base().zoom * wheelFactor(e.deltaY, e.deltaMode);
      return look(zoomed(latest.current, placement, screen, around, zoom, pointOf(e)));
    }
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? screen.height : 1;
    // A mouse has one wheel: Shift turns it sideways.
    const sideways = e.shiftKey && !e.deltaX;
    const [dx, dy] = [sideways ? e.deltaY : e.deltaX, sideways ? 0 : e.deltaY];
    look(scrolled(latest.current, placement, screen, around, -dx * unit, -dy * unit));
  });
  const pinch = useRef(1);
  // WebKit reports a trackpad pinch as a gesture instead of a wheel.
  const onPinch = useEffectEvent((e: Event & { scale?: number; clientX?: number; clientY?: number }) => {
    if (!isShown) return;
    e.preventDefault();
    if (e.type === "gesturestart") pinch.current = latest.current.zoom;
    else if (e.type === "gesturechange" && e.scale) {
      const on = pointOf({ clientX: e.clientX ?? 0, clientY: e.clientY ?? 0 });
      look(zoomed(latest.current, placement, screen, around, pinch.current * e.scale, on));
    }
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

  /** On the canvas itself, and on nothing that stands over it. */
  const isOn = ({ target }: { target: EventTarget }) =>
    root.current!.contains(target as Element) && !(target as Element).closest(`[${UI}]`);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    // A menu of the canvas is outside it on the page, but its presses come here too.
    if (!isOn(e) || !isShown) return;
    const p = pointOf(e);
    if (tried !== null) useCanvas.setState({ tried: null });
    if (!large) setEntered(true);
    focusRoot();
    const begin = (g: Gesture) => {
      e.preventDefault();
      land();
      gesture.current = g;
      root.current!.setPointerCapture?.(e.pointerId);
    };
    if (e.button === 1 || (e.button === 0 && panning)) {
      begin({ kind: "pan", from: p, view: latest.current });
      return setPanning("now");
    }
    if (e.button !== 0) return;
    if (tool === "comment") return begin({ kind: "place", from: p });
    begin({ kind: "press", from: p, key: frameOf(e)?.key ?? null, add: e.shiftKey });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (g?.kind !== "pan") return;
    const p = pointOf(e);
    look(clampView(panBy(g.view, p.x - g.from.x, p.y - g.from.y), placement, screen, around, g.view));
  };
  const stop = () => {
    gesture.current = null;
    setPanning((was) => (was === "now" ? null : was));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const p = pointOf(e);
    const isStill = Math.hypot(p.x - g.from.x, p.y - g.from.y) < CLICK;
    stop();
    if (!isStill || g.kind === "pan") return;
    if (g.kind === "place") {
      const frame = frameUnder(p);
      const on = frame && toCanvas(latest.current, p);
      if (frame && on) comment(frame, (on.x - frame.x) / frame.width, (on.y - frame.y) / frame.height);
      return;
    }
    if (large) leaveFollow();
    if (g.key === null) {
      if (!g.add) choose(NONE);
      return large ? openComment(null) : undefined;
    }
    if (!g.add || !large) return choose([g.key]);
    choose(selection.includes(g.key) ? selection.filter((key) => key !== g.key) : [...selection, g.key]);
  };

  // -------------------------------------------------------------------------
  // The keyboard. What has an action of its own is in the keymap.

  const closeBeside = () => {
    const card = useCanvas.getState().beside;
    showBeside(null);
    card?.onClose?.();
    focus();
  };
  const escape = (): boolean => {
    if (gesture.current) return (stop(), true);
    if (!large) {
      if (entered) return (setEntered(false), true);
      if (own.length) return (choose(NONE), true);
      return false;
    }
    if (tool === "comment") return (useDesign.setState({ tool: "select" }), true);
    if (ui?.beside) return (closeBeside(), true);
    if (inPlace) {
      showInPlace(null);
      inPlace.onClose?.();
      focus();
      return true;
    }
    if (current !== null) return (openComment(null), focus(), true);
    if (tried !== null) return (useCanvas.setState({ tried: null }), (wanted.current = tried), true);
    if (ui?.opened) return (closeOpened(), true);
    if (selection.length) return (choose(NONE), true);
    return false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest("textarea, input, select, [role=menu], [role=combobox]")) return;
    const isOnSheet = !target.closest(`[${UI}]`);
    if (e.key === "Escape") {
      if (!escape()) return;
    } else if (e.key === " " && isOnSheet && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (!panning) setPanning("ready");
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // -------------------------------------------------------------------------

  /** Moving by less than an eighth of the view leaves the same frames in the page. */
  const [stepX, stepY] = [Math.max(1, screen.width / 4), Math.max(1, screen.height / 4)];
  const [aboutX, aboutY] = [Math.round(view.x / stepX) * stepX, Math.round(view.y / stepY) * stepY];
  const near = useMemo(
    () => framesNear(placement, { zoom: view.zoom, x: aboutX, y: aboutY }, screen),
    [placement, view.zoom, aboutX, aboutY, screen],
  );
  const kept = useMemo(() => {
    // What has the keyboard, or is shown at a frame, does not go while it is out of view.
    const extra = [cursor, tried, inPlace?.frame].flatMap((key) => (key && placement.frameByKey.get(key)) || []);
    return withFrames(placement, near, extra);
  }, [near, cursor, tried, inPlace?.frame, placement]);
  const live = useLive((s) => s.live.get(id));
  const fades = useMemo(
    () => (large ? (ui?.faded ?? null) : faded?.length ? new Set(faded) : null),
    [large, ui?.faded, faded],
  );
  const watched = useMemo(() => {
    const keys = new Set(follow?.agents.map((a) => a.frame));
    for (const design of marked ?? NONE)
      for (const key of placement.designByKey.get(design)?.frames ?? NONE) keys.add(key);
    return keys;
  }, [follow, marked, placement]);
  // The same functions each time: the frames are not drawn again for them.
  const onOpen = useCallback((key: string) => newest.current.open(key), []);
  const onGo = useCallback(
    (key: string) => void newest.current.fly({ at: "spot", spot: key }, { choose: true, focus: true }),
    [],
  );

  const pins = useMemo(
    () =>
      large
        ? book.comments.flatMap((c) => {
            const pin = pinOf(placement, c);
            return pin ? [{ comment: c, ...pin }] : [];
          })
        : [],
    [large, book.comments, placement],
  );
  const thread = current === null ? undefined : book.comments.find((c) => c.id === current);
  const threadPin = thread && pinOf(placement, thread);
  const writingOn = writing && (writing.on === null ? null : placement.frameByKey.get(writing.on));
  const writingPin =
    writing &&
    (writingOn
      ? { ...writing, frame: writingOn }
      : pinOf(placement, { ...writing, frameState: writing.state ?? null }));
  const Steps = ui?.steps ?? null;
  const shownIn = inPlace ? placement.frameByKey.get(inPlace.frame) : undefined;
  const chosenFrames = selection.flatMap((key) => placement.frameByKey.get(key) ?? []);
  const besideFrame = ui?.beside ? placement.frameByKey.get(ui.beside.frame) : undefined;
  const noted = !large && start ? (targetOf(placement, start)?.frame?.key ?? null) : null;

  return (
    <div
      ref={root}
      role="region"
      aria-label={label}
      data-design-canvas={id}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the canvas has keys of its own
      tabIndex={large && cursor !== null ? -1 : 0}
      className={clsx(
        styles.canvas,
        !large && styles.window,
        entered && styles.entered,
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
      onDoubleClick={(e) => {
        if (!isOn(e) || tool === "comment") return;
        const frame = frameOf(e);
        if (frame) openFrame(frame.key);
      }}
      onContextMenu={(e) => {
        if (!isOn(e)) return;
        e.preventDefault();
        if (!large) return;
        const frame = frameOf(e);
        if (!frame) return showContextMenu(e, [...addItems(), { kind: "separator" }, ...zoomItems()]);
        if (!selection.includes(frame.key)) choose([frame.key]);
        showContextMenu(e, menuOfFrame(book, frame));
      }}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key !== " " || !panning) return;
        // A frame is a button, which a Space would press.
        e.preventDefault();
        setPanning((was) => (was === "ready" ? null : was));
      }}
      onFocus={() => {
        focusOn(id);
        setContext(large ? "factoryDesignCanvas" : "factoryDesignWindow", true);
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setPanning(null);
        setEntered(false);
        setContext(large ? "factoryDesignCanvas" : "factoryDesignWindow", false);
      }}
    >
      {isShown && (
        <>
          <div
            className={styles.world}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
          >
            <Drawings
              book={book}
              frames={kept}
              // Also below the least zoom until the canvas rests: a zoom back would load them all again.
              live={live}
              tried={tried}
              faded={fades}
              inPlace={inPlace}
            />
          </div>
          <div className={styles.over} style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
            <FrameHits
              book={book}
              frames={kept}
              zoom={view.zoom}
              selection={selection}
              cursor={large ? cursor : null}
              tried={tried}
              watched={watched}
              faded={fades}
              marks={ui?.marks ?? NO_MARKS}
              bare={namesBeside(placement, view.zoom, screen, around)}
              uncaptioned={inPlace?.under ? inPlace.frame : null}
              onOpen={onOpen}
              onGo={onGo}
            />
          </div>

          <Names
            book={book}
            placement={placement}
            view={view}
            screen={screen}
            around={around}
            notes={notes}
            noted={noted}
            faded={fades}
            large={large}
            onBand={(band) => fly({ at: "band", band }, { focus: true })}
            onDesign={(design) => fly({ at: "design", design }, { choose: true, focus: true })}
          />

          {pins.map(({ comment: c, frame, ...share }) => {
            const p = toScreen(view, partOf({ frame, ...share }));
            const isOut = p.x < -30 || p.y < -30 || p.x > screen.width + 30 || p.y > screen.height + 30;
            if (isOut || (frame.width * view.zoom < MARK_ROOM && c.id !== current)) return null;
            return <Pin key={c.id} comment={c} at={p} open={c.id === current} />;
          })}
          {follow?.agents.map((agent, i) => {
            const frame = placement.frameByKey.get(agent.frame);
            if (!frame) return null;
            const p = toScreen(view, partOf({ frame, ...(agent.at ?? { x: 0.5, y: 0.5 }) }));
            return (
              <Cursor key={agent.name} at={p} name={agent.name} color={CURSOR_COLOURS[i % CURSOR_COLOURS.length]!} />
            );
          })}
          {thread && !commentsShown && !writing && (
            <PinCard
              // A comment on what stands nowhere here still has its words.
              at={threadPin ? toScreen(view, partOf(threadPin)) : { x: middle.x, y: 80 }}
              screen={screen}
              label={tx`Comment ${thread.number}`}
            >
              <ThreadMessages comment={thread} />
              <ThreadActions comment={thread} onResolved={focus} />
            </PinCard>
          )}
          {writing && writingPin && (
            <NewComment
              writing={writing}
              at={toScreen(view, partOf(writingPin))}
              screen={screen}
              onClose={() => {
                useDesign.setState({ writing: null });
                focus();
              }}
            />
          )}
          {ui?.beside && besideFrame && (
            <BesideCard
              card={ui.beside}
              frame={onScreen(view, besideFrame)}
              screen={screen}
              around={around}
              onClose={closeBeside}
            />
          )}
          {inPlace && shownIn ? (
            <>
              <FrameToolbar frame={onScreen(view, shownIn)} screen={screen} around={around} label={inPlace.label}>
                {inPlace.steps}
              </FrameToolbar>
              {inPlace.under && <UnderFrame frame={onScreen(view, shownIn)}>{inPlace.under}</UnderFrame>}
            </>
          ) : (
            Steps &&
            cursorFrame && (
              <FrameToolbar frame={onScreen(view, cursorFrame)} screen={screen} around={around}>
                <Steps frames={chosenFrames} />
              </FrameToolbar>
            )
          )}
          <CanvasScroll axis="y" view={view} placement={placement} screen={screen} around={around} onLook={look} />
          <CanvasScroll axis="x" view={view} placement={placement} screen={screen} around={around} onLook={look} />
        </>
      )}
      {large ? (
        <CanvasTools zoom={view.zoom} />
      ) : (
        <div className={styles.corner} data-canvas-ui="">
          <IconButton size="small" icon="open-in-tool-window" title="Open on the Canvas" onClick={openHere} />
          {corner}
        </div>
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

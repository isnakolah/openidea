import { reducedMotion } from "@/platform/motion";
import { ghost, lookOf, pin, type Box, type Ghost, type Look, type Place } from "./ghost";
import styles from "./motion.module.css";
import { EASE, EASE_LEAVE, TIME, type MotionKind } from "./names";
import { hadWords, textFields, wordsLeft } from "./quiet";

/**
 * What changed shows where it came from or where it went. Before a change every named thing is measured, after it the
 * two pictures are compared: what is somewhere else moves there, what is new arrives, what is gone leaves as a copy.
 * The real thing is in its place at once; only its picture is late. It knows nothing of React.
 */

/** Farther than this nobody follows a thing with their eyes. */
const FAR = 700;
/** How far it goes instead, on its way out of sight. */
const DRIFT = 48;
/** Shadows of popups and dialogs reach this far over their edge. */
const SHADOW = "-30px";
/** Elements in a thing that is copied before every change, just in case. */
const SMALL = 12;
/** Lines of an answer that are drawn one by one. */
const LINES = 40;

interface Point {
  x: number;
  y: number;
}
const HERE: Point = { x: 0, y: 0 };

export interface Thing extends Place {
  el: HTMLElement;
  rect: Box;
  /** How far the boxes around it are scrolled. */
  scroll: Point;
  clip: Box;
  seen: boolean;
  list: string;
  /** The named thing it is in. */
  up: string;
  /** The `MotionGroup` it is in. */
  group: HTMLElement | null;
  value?: string;
  /** A copy from before: only of small things with a value, whose element says something else afterwards. */
  copy?: HTMLElement;
  /** Scrolled parts, for things that leave whole. */
  scrolled?: [index: number, top: number, left: number][];
  /** Where the words of a text field start, and whether it had any. */
  words?: Point & { field: HTMLElement; full: boolean };
}

export interface Picture {
  root: HTMLElement;
  things: Map<string, Thing>;
  /** Every group with the page it shows and the group around it. */
  groups: Map<HTMLElement, { page: string; up: HTMLElement | null }>;
}

interface Run {
  el: HTMLElement;
  /** The part of `el` that is animated; `el` itself without it. */
  part?: HTMLElement;
  name: string;
  kind: "move" | "size" | "in" | "part";
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  anim: Animation;
}

interface Flight {
  name: string;
  el: HTMLElement;
  ghost: Ghost;
  /** Where its copy was put, and where it goes. */
  base: Box;
  goal: Point;
  scroll: Point;
  /** Keeps the real thing unseen until its copy is there. */
  hold: Animation;
  anim: Animation;
  since: number;
  end: () => void;
}

const runs = new Set<Run>();
const flights = new Set<Flight>();

const canAnimate = () => typeof Element !== "undefined" && typeof Element.prototype.animate === "function";

/** Reduced motion, or no Web Animations: then nothing moves. */
export const calm = () => !canAnimate() || reducedMotion();

/* ---- measuring ---- */

interface Around {
  scroll: Point;
  clip: Box;
  up: string;
  list: string;
  group: HTMLElement | null;
  inside: boolean;
  off: boolean;
}

/** Reads what surrounds a thing once for all things that have the same parent. */
function surveyor(root: HTMLElement): (parent: Element | null) => Around {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? window;
  const whole: Box = { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight };
  const nothing: Around = { scroll: HERE, clip: whole, up: "", list: "", group: null, inside: false, off: false };
  const known = new Map<Element, Around>();
  const around = (parent: Element | null): Around => {
    if (!parent || parent === doc.body || parent === doc.documentElement) return nothing;
    const before = known.get(parent);
    if (before) return before;
    const outer = around(parent.parentElement);
    const style = win.getComputedStyle(parent);
    const cuts = (style.overflowX || "visible") !== "visible" || (style.overflowY || "visible") !== "visible";
    const outerClip = style.position === "fixed" ? whole : outer.clip;
    const { scrollLeft: x, scrollTop: y } = parent;
    const inside = outer.inside || parent === root;
    const { mo, moList, moGroup, moOff } = (parent as HTMLElement).dataset;
    const here: Around = {
      scroll: x || y ? { x: outer.scroll.x + x, y: outer.scroll.y + y } : outer.scroll,
      clip: cuts ? overlap(outerClip, parent.getBoundingClientRect()) : outerClip,
      up: (inside && mo) || outer.up,
      list: (inside ? moList : undefined) ?? outer.list,
      group: inside && moGroup !== undefined ? (parent as HTMLElement) : outer.group,
      inside,
      off: outer.off || (inside && moOff !== undefined),
    };
    known.set(parent, here);
    return here;
  };
  return around;
}

function overlap(a: Box, b: Box): Box {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  return {
    left,
    top,
    width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
    height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top),
  };
}

const meets = (rect: Box, clip: Box, by = 0) =>
  rect.width > 0 &&
  rect.height > 0 &&
  rect.top + rect.height > clip.top + by &&
  rect.top < clip.top + clip.height - by &&
  rect.left + rect.width > clip.left &&
  rect.left < clip.left + clip.width;

/** Kinds that leave with everything in them, scrolled as it was. */
const WHOLE: ReadonlySet<string> = new Set<MotionKind>(["panel", "dialog", "pop", "page", "fold"]);

/**
 * Where every named thing under `root` is. Only reads. Without `after`, the picture before a change: a thing on its way
 * is where its copy is, and what may be gone afterwards is kept.
 */
export function measure(root: HTMLElement, after = false): Picture {
  const around = surveyor(root);
  const things: Picture["things"] = new Map();
  const groups: Picture["groups"] = new Map();
  const flying = new Map<HTMLElement, Flight>();
  if (!after) for (const f of flights) flying.set(f.el, f);

  for (const group of [root, ...root.querySelectorAll<HTMLElement>("[data-mo-group]")]) {
    const up = group === root ? null : around(group.parentElement).group;
    groups.set(group, { page: group.dataset.moPage ?? "", up });
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-mo]")) {
    const { mo: name, moList, moV: value, moOut: out } = el.dataset;
    if (!name || things.has(name)) continue;
    const parent = el.parentElement;
    const { scroll, clip, up, list, group, off } = around(parent);
    if (off) continue;
    const flight = flying.get(el);
    const rect = (flight?.ghost.mover ?? el).getBoundingClientRect();
    const seen = meets(rect, flight ? overlap(rect, rect) : clip);
    const thing: Thing = {
      el,
      parent,
      prev: el.previousElementSibling,
      next: el.nextElementSibling,
      rect,
      scroll,
      clip,
      seen,
      list: moList ?? list,
      up,
      group,
      value,
    };
    if (!after && seen) {
      if (value !== undefined && el.getElementsByTagName("*").length <= SMALL) {
        thing.copy = el.cloneNode(true) as HTMLElement;
      }
      if (out && WHOLE.has(out)) thing.scrolled = scrolledIn(el);
    }
    things.set(name, thing);
  }
  if (!after) {
    for (const field of textFields(root)) {
      const thing = things.get(field.closest<HTMLElement>("[data-mo]")?.dataset.mo ?? "");
      if (thing && !thing.words) thing.words = { ...startOf(field), field, full: hadWords(field) };
    }
  }
  return { root, things, groups };
}

function scrolledIn(el: HTMLElement): Thing["scrolled"] {
  const found: NonNullable<Thing["scrolled"]> = [];
  const all = el.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    const { scrollTop, scrollLeft } = all[i]!;
    if (scrollTop || scrollLeft) found.push([i, scrollTop, scrollLeft]);
  }
  return found;
}

/** Where the first word of a box stands. */
function startOf(el: HTMLElement): Point {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const line = parseFloat(style.lineHeight) || 18;
  return {
    x: rect.left + (parseFloat(style.paddingLeft) || 0),
    y: el.tagName === "INPUT" ? rect.top + (rect.height - line) / 2 : rect.top + (parseFloat(style.paddingTop) || 0),
  };
}

/* ---- running ---- */

function start(run: Omit<Run, "anim">, at = 0): Run {
  const target = run.part ?? run.el;
  const anim = target.animate(run.frames, { duration: TIME.base, easing: EASE, fill: "backwards", ...run.options });
  if (at) anim.currentTime = at;
  const full: Run = { ...run, anim };
  runs.add(full);
  // Nothing stays on the thing: no transform that blurs its text or holds what is `fixed` in it.
  anim.onfinish = () => stop(full);
  return full;
}

function stop(run: Run) {
  if (!runs.delete(run)) return;
  run.anim.onfinish = null;
  run.anim.cancel();
  if (run.kind === "size") run.el.removeAttribute("data-mo-busy");
}

function run(el: HTMLElement, kind: Run["kind"], frames: Keyframe[], options: KeyframeAnimationOptions = {}) {
  return start({ el, name: el.dataset.mo ?? "", kind, frames, options });
}

const fadeIn = (el: HTMLElement, duration: number) => run(el, "in", [{ opacity: 0 }, { opacity: 1 }], { duration });

/** Moves a copy or a part of one; it goes with its layer, so nobody has to stop it. */
const drive = (el: Element, frames: Keyframe[], duration: number, easing: string = EASE) =>
  el.animate(frames, { duration, easing, fill: "both" });

function endWith(anim: Animation, end: () => void) {
  anim.onfinish = end;
  anim.oncancel = end;
}

const shift = (x: number, y: number): Keyframe => ({ transform: `translate(${x}px, ${y}px)` });
const still: Keyframe = { transform: "none" };

/** The tint of a new arrival fades. */
export function trace(el: HTMLElement | null) {
  if (!el || calm()) return;
  const own = getComputedStyle(el).boxShadow;
  const under = own && own !== "none" ? `, ${own}` : "";
  const tint = (percent: number) => ({
    boxShadow: `inset 0 0 0 100vmax color-mix(in srgb, var(--accent) ${percent}%, transparent)${under}`,
  });
  run(el, "in", [tint(11), tint(0)], { duration: TIME.trace, easing: "ease-in" });
}

/* ---- comparing ---- */

/**
 * After a change: what was moving stops where it is, everything is measured again, and the difference is played.
 * `before` was measured before the change, with everything where the eye saw it.
 */
export function change(before: Picture) {
  for (const r of [...runs]) if ((r.kind === "move" || r.kind === "size") && before.root.contains(r.el)) stop(r);
  play(before, measure(before.root, true));
}

export function play(before: Picture, after: Picture) {
  const { root } = after;
  const was = before.things;
  const now = after.things;
  // What was arriving goes on, on the element that has its name now.
  for (const r of [...runs]) {
    if (r.el.isConnected) continue;
    const el = now.get(r.name)?.el;
    const at = Number(r.anim.currentTime ?? 0);
    stop(r);
    if (el && was.has(r.name) && r.kind === "in") start({ ...r, el }, at);
  }

  const turned = [...after.groups].flatMap(([group, { page }]) => {
    const then = before.groups.get(group);
    return then && then.page !== page ? [group] : [];
  });
  const fresh = [...after.groups.keys()].filter((group) => !before.groups.has(group));
  const inOneOf = (groups: readonly HTMLElement[], el: Element) =>
    groups.length > 0 && groups.some((group) => group.contains(el));
  const arrives = (thing: Thing) =>
    thing.el.dataset.moIn !== undefined &&
    !inOneOf(fresh, thing.el) &&
    // What opens with a fold does not come a second time.
    !thing.el.closest("[data-mo-fold][data-mo-busy]");

  const ms = calm() ? TIME.fast : TIME.base;
  for (const group of turned) if (!turned.some((g) => g !== group && g.contains(group))) fadeIn(group, ms);

  if (calm()) {
    const covered = new Set<string>();
    for (const [name, thing] of now) {
      if (covered.has(thing.up)) covered.add(name);
      else if (!was.has(name) && !inOneOf(turned, thing.el) && arrives(thing)) {
        covered.add(name);
        if (thing.seen) fadeIn(thing.el, TIME.fast);
      }
    }
    return;
  }

  /** Where everything ends up, whatever holds it back at first. */
  const goal = new Map([...now].map(([name, thing]) => [name, thing.rect]));
  // Boxes start at the height they had, so what is under them has not moved yet.
  let sized = false;
  for (const [name, to] of now) {
    const from = was.get(name);
    if (to.el.dataset.moSize === undefined || !from || inOneOf(turned, to.el)) continue;
    if (Math.abs(from.rect.height - to.rect.height) < 1 || !(from.seen || to.seen)) continue;
    const cuts = getComputedStyle(to.el).overflowY;
    if (!cuts || cuts === "visible") to.el.setAttribute("data-mo-busy", "");
    const heights = [from, to].map(({ rect }) => ({ height: `${rect.height}px` }));
    run(to.el, "size", heights, { duration: TIME.slow });
    sized = true;
  }
  if (sized) for (const thing of now.values()) thing.rect = thing.el.getBoundingClientRect();

  /** A thing that stands outside of the group. */
  const find = (name: string): Thing | undefined => {
    const el = root.ownerDocument.querySelector<HTMLElement>(`[data-mo="${name.replace(/["\\]/g, "\\$&")}"]`);
    return el ? outside(el) : undefined;
  };
  const inFlight = new Set([...flights].map((f) => f.name));
  const sent = new Set<HTMLElement>();

  /** How far each thing is held back by what is around it, and whether it goes along with that. */
  const state = new Map<string, Point & { skip: boolean }>();
  for (const [name, to] of now) {
    const { el } = to;
    const up = state.get(to.up);
    const me = { x: up?.x ?? 0, y: up?.y ?? 0, skip: up?.skip || inOneOf(turned, el) };
    state.set(name, me);
    if (me.skip) continue;

    const from = was.get(name);
    if (!from) {
      if (el.dataset.moIn === undefined) continue;
      me.skip = true;
      const at = goal.get(name)!;
      if (arrives(to) && meets(at, to.clip)) {
        const source = el.dataset.moFrom;
        enter(to, at, source ? (was.get(source) ?? find(source)) : undefined, sent);
      }
      continue;
    }
    if (from.list !== to.list) {
      me.skip = true;
      travel(name, from, to, goal.get(name)!);
      continue;
    }
    if (inFlight.has(name)) {
      me.skip = true;
      continue;
    }

    const seenX = from.rect.left - to.rect.left;
    const seenY = from.rect.top - to.rect.top;
    // A list that is scrolled takes everything in it along: that is not a thing that moved.
    const stays = Math.abs(seenX) + Math.abs(seenY) < 1;
    const x = (stays ? 0 : seenX - (to.scroll.x - from.scroll.x)) - me.x;
    const y = (stays ? 0 : seenY - (to.scroll.y - from.scroll.y)) - me.y;
    if (to.value !== undefined && to.value !== from.value && to.seen) {
      revalue(to, from);
      me.x += x;
      me.y += y;
      continue;
    }
    // A number beside its sign is not slid along when the words before it get longer.
    if (to.value !== undefined && el.dataset.moIn === undefined) {
      me.x += x;
      me.y += y;
      continue;
    }
    const far = Math.abs(x) + Math.abs(y);
    // A mark without words fits itself to what it marks.
    const wide = !el.firstChild && Math.abs(from.rect.width - to.rect.width) >= 1 && to.rect.width > 0;
    if ((far < 1 && !wide) || !(from.seen || to.seen)) continue;
    const card = el.dataset.moIn === "card";
    if (far > FAR) {
      me.skip = true;
      if (card) drift(from, to, goal.get(name)!);
      continue;
    }
    if (wide) {
      const first = `translate(${x}px, ${y}px) scaleX(${from.rect.width / to.rect.width})`;
      const frames = [first, "none"].map((transform) => ({ transform, transformOrigin: "0 0" }));
      run(el, "move", frames, { duration: TIME.slow });
      continue;
    }
    me.x += x;
    me.y += y;
    run(el, "move", [shift(x, y), still], { duration: card && !to.list ? TIME.move : TIME.slow });
  }

  /** Where a leaving thing goes to. A place with a value takes it only when the value says so. */
  const target = (name: string): Thing | undefined => {
    const to = now.get(name) ?? find(name);
    return to && (to.value === undefined || to.value !== was.get(name)?.value) ? to : undefined;
  };
  // The answer comes from the line that said it was being written.
  const taken = new Set(
    [...now].flatMap(([name, { el }]) => (el.dataset.moIn === "say" && !was.has(name) ? [el.dataset.moFrom] : [])),
  );
  for (const [name, from] of was) {
    const { moOut: out, moTo } = from.el.dataset;
    if (now.has(name) || !out || out === "none" || !from.seen || from.el.isConnected || taken.has(name)) continue;
    if (wentAlong(from, before, after, turned)) continue;
    leave(from, out, moTo ? target(moTo) : undefined, goal, sent);
  }

  for (const f of [...flights]) {
    if (!root.contains(f.el) && f.el.isConnected) continue;
    const to = now.get(f.name);
    if (!to) f.end();
    else if (to.el !== f.el) {
      f.hold.cancel();
      f.el = to.el;
      f.hold = hide(to.el);
      aim(f, goal.get(f.name)!);
    } else aim(f, goal.get(f.name)!);
    if (to) f.scroll = to.scroll;
  }
}

/** Whether something around a thing that is gone went, turned or travelled: then it went with that. */
function wentAlong(from: Thing, before: Picture, after: Picture, turned: readonly HTMLElement[]): boolean {
  for (let name = from.up; name; name = before.things.get(name)?.up ?? "") {
    const then = before.things.get(name);
    const to = after.things.get(name);
    if (!to || !then || then.list !== to.list) return true;
  }
  for (let group = from.group; group; group = before.groups.get(group)?.up ?? null) {
    if (!group.isConnected || turned.includes(group)) return true;
  }
  return false;
}

/** A thing that is not in the picture, measured where it is. */
function outside(el: HTMLElement): Thing {
  const { scroll, clip } = surveyor(el)(el.parentElement);
  const rect = el.getBoundingClientRect();
  const field = textFields(el)[0];
  return {
    el,
    parent: el.parentElement,
    prev: null,
    next: null,
    rect,
    scroll,
    clip,
    seen: meets(rect, clip),
    list: "",
    up: "",
    group: null,
    words: field && { ...startOf(field), field, full: hadWords(field) },
  };
}

/* ---- how things come ---- */

const inset = (...sides: string[]) => `inset(${sides.join(" ")})`;
const OPEN = inset("0", "0", "0", "0");
const OPEN_WITH_SHADOW = inset(SHADOW, SHADOW, SHADOW, SHADOW);

function enter(to: Thing, at: Box, from: Thing | undefined, sent: Set<HTMLElement>) {
  const { el } = to;
  const kind = el.dataset.moIn as MotionKind;
  const comes = from?.seen ? from : undefined;
  if (comes && (kind === "row" || kind === "card" || kind === "fade") && meets(at, to.clip, 8)) {
    if (!comes.words || (comes.words.full && !sent.has(comes.words.field))) return send(to, at, comes, sent);
  }
  if (kind === "say") say(el, at, comes);
  else if (kind === "row" || kind === "card" || kind === "fold") {
    const frames = [
      { clipPath: inset("0", "0", "100%", "0"), opacity: 0 },
      { opacity: 1, offset: 0.5 },
    ];
    run(el, "in", [...frames, { clipPath: OPEN, opacity: 1 }], { duration: TIME.slow });
  } else if (kind === "pop") {
    const upward = !!comes && at.top + at.height <= comes.rect.top + 1;
    const shut = upward ? inset("60%", SHADOW, SHADOW, SHADOW) : inset(SHADOW, SHADOW, "60%", SHADOW);
    run(el, "in", [
      { clipPath: shut, opacity: 0 },
      { opacity: 1, offset: 0.5 },
      { clipPath: OPEN_WITH_SHADOW, opacity: 1 },
    ]);
  } else if (kind === "dialog" && comes) {
    const { rect } = comes;
    const shut = [
      rect.top - at.top,
      at.left + at.width - rect.left - rect.width,
      at.top + at.height - rect.top - rect.height,
      rect.left - at.left,
    ].map((side) => `${Math.max(0, Math.round(side))}px`);
    run(el, "in", [
      { clipPath: inset(...shut), opacity: 0 },
      { opacity: 1, offset: 0.3 },
      { clipPath: OPEN_WITH_SHADOW, opacity: 1 },
    ]);
  } else if (kind === "dialog") {
    run(el, "in", [
      { ...shift(0, 6), opacity: 0 },
      { ...still, opacity: 1 },
    ]);
  } else if (kind === "panel") {
    const edge = edgeOf(at);
    run(el, "in", [edge, { ...still, clipPath: OPEN }], { duration: TIME.slow });
  } else fadeIn(el, TIME.base);
  if (el.dataset.moTrace !== undefined) trace(el);
}

/** A side window behind the edge of the window it is nearest to, cut off so that it covers nothing there. */
function edgeOf(at: Box): Keyframe {
  if (at.width > window.innerWidth * 0.75) {
    return { transform: "translateY(100%)", clipPath: inset("0", "0", "100%", "0") };
  }
  return window.innerWidth - at.left - at.width <= at.left
    ? { transform: "translateX(100%)", clipPath: inset("0", "100%", "0", "0") }
    : { transform: "translateX(-100%)", clipPath: inset("0", "0", "0", "100%") };
}

/** An answer is read as it lands: its name is there at once, then the lines come in the order they are read. */
function say(el: HTMLElement, at: Box, from?: Thing) {
  const y = from ? from.rect.top - at.top : 0;
  if (Math.abs(y) > 1 && Math.abs(y) < FAR) run(el, "move", [shift(0, y), still], { duration: TIME.slow });
  const { text, late } = readingOf(el);
  const delay = read(el, text);
  for (const part of late) {
    const options = { duration: TIME.base, delay };
    start({ el, part, name: el.dataset.mo ?? "", kind: "part", frames: [{ opacity: 0 }, { opacity: 1 }], options });
  }
}

/** The text of an answer and what stands after it. Without marks, the part that holds most of the words is the text. */
function readingOf(el: HTMLElement): { text: HTMLElement; late: HTMLElement[] } {
  const marked = el.matches("[data-mo-read]") ? el : el.querySelector<HTMLElement>("[data-mo-read]");
  const lateMarked = [...el.querySelectorAll<HTMLElement>("[data-mo-late]")];
  let text = marked ?? el;
  if (!marked) {
    for (;;) {
      const words = text.textContent?.length ?? 0;
      const most = [...text.children].find(
        (child): child is HTMLElement => child.tagName !== "BUTTON" && (child.textContent?.length ?? 0) > words * 0.6,
      );
      if (!most || getComputedStyle(most).display.startsWith("inline")) break;
      text = most;
    }
  }
  if (lateMarked.length || text === el) return { text, late: lateMarked.filter((part) => !text.contains(part)) };
  const late: HTMLElement[] = [];
  for (let at: Element = text; at !== el && at.parentElement; at = at.parentElement) {
    for (let next = at.nextElementSibling; next; next = next.nextElementSibling) late.push(next as HTMLElement);
  }
  return { text, late };
}

interface Line {
  top: number;
  bottom: number;
  right: number;
}

/** The lines of a text as they are broken now; the text itself stays whole. */
function linesOf(text: HTMLElement): Line[] {
  const box = text.getBoundingClientRect();
  const range = text.ownerDocument.createRange();
  range.selectNodeContents(text);
  const lines: Line[] = [];
  const rects = [...range.getClientRects()].filter((r) => r.width > 0).sort((a, b) => a.top - b.top);
  for (const r of rects) {
    const middle = r.top + r.height / 2 - box.top;
    const line = lines.findLast((l) => middle > l.top && middle < l.bottom);
    if (line) line.right = Math.max(line.right, r.right - box.left);
    else if (lines.length < LINES) {
      lines.push({ top: r.top - box.top, bottom: r.bottom - box.top, right: r.right - box.left });
    }
  }
  if (!lines.length) return [{ top: -4, bottom: box.height + 4, right: box.width }];
  lines.forEach((line, i) => {
    const next = lines[i + 1];
    line.top = i ? lines[i - 1]!.bottom : -4;
    line.bottom = Math.max(line.top, next ? (line.bottom + next.top) / 2 : box.height + 4);
  });
  return lines;
}

/** Draws a text line by line, from left to right. Says how long that takes. */
function read(el: HTMLElement, text: HTMLElement): number {
  const lines = linesOf(text);
  const width = Math.ceil(text.getBoundingClientRect().width) + 4;
  const all = lines.reduce((sum, line) => sum + Math.max(1, line.right), 0);
  const duration = Math.round(Math.max(TIME.base, Math.min(TIME.read, all / 2.4)));
  // Everything above the line, and the line up to `x`. `inset()` has no such corner.
  const upTo = (x: number, { top, bottom }: Line) =>
    `polygon(-4px -4px, ${width}px -4px, ${width}px ${top}px, ${x}px ${top}px, ${x}px ${bottom}px, -4px ${bottom}px)`;
  let done = 0;
  const frames = lines.flatMap((line): Keyframe[] => {
    const first = { clipPath: upTo(-4, line), offset: Math.min(1, done / all) };
    done += Math.max(1, line.right);
    return [first, { clipPath: upTo(line.right + 4, line), offset: Math.min(1, done / all) }];
  });
  const name = el.dataset.mo ?? "";
  start({ el, part: text, name, kind: "part", frames, options: { duration, easing: "linear" } });
  return duration;
}

/* ---- on the way ---- */

const hide = (el: HTMLElement) => drive(el, [{ opacity: 0 }, { opacity: 0 }], TIME.move);
const isClear = (color: string) => !color || color === "transparent" || /^rgba\(.*,\s*0\)$|\/\s*0\)$/.test(color);

function plate(g: Ghost, at: Box): HTMLElement {
  const ground = g.mover.ownerDocument.createElement("div");
  ground.className = styles.plate!;
  Object.assign(ground.style, {
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  });
  g.mover.prepend(ground);
  return ground;
}
const PASSING: Keyframe[] = [
  { opacity: 0 },
  { opacity: 1, offset: 0.15 },
  { opacity: 1, offset: 0.75 },
  { opacity: 0 },
];

/** The part of a message that is its words: what is marked, or the innermost box that holds all of them. */
function wordsOf(el: HTMLElement): HTMLElement {
  const marked = el.querySelector<HTMLElement>("[data-mo-words]");
  if (marked) return marked;
  let at = el;
  while (isClear(getComputedStyle(at).backgroundColor) && at.childNodes.length === 1 && at.firstElementChild) {
    at = at.firstElementChild as HTMLElement;
  }
  return at;
}

/** What was written leaves its box and goes to its place. The box is empty at once and can be typed in. */
function send(to: Thing, at: Box, from: Thing, sent: Set<HTMLElement>) {
  const { el } = to;
  const words = wordsOf(el);
  // Found again in the copy by its way down from the top.
  const way: number[] = [];
  for (let node: Element = words; node !== el; node = node.parentElement!) {
    way.unshift([...node.parentElement!.children].indexOf(node));
  }
  const inner = words.getBoundingClientRect();
  const outer = el.getBoundingClientRect();
  const style = getComputedStyle(words);
  const x = at.left + inner.left - outer.left;
  const y = at.top + inner.top - outer.top;
  const first = from.words
    ? {
        x: from.words.x - (parseFloat(style.paddingLeft) || 0) - x,
        y: from.words.y - (parseFloat(style.paddingTop) || 0) - y,
      }
    : { x: from.rect.left - x, y: from.rect.top - y };
  if (from.words) {
    sent.add(from.words.field);
    wordsLeft(from.words.field);
  }

  const look = lookOf(el);
  let copy: Element | undefined = look.el;
  for (const step of way) copy = copy?.children[step];
  const g = ghost(look, to, at, null, isOver(el));
  if (copy && words !== el) {
    // Only the words travel. Whose they are, and what stands beside them, comes in where they arrive.
    for (let node: Element = copy; node !== look.el && node.parentElement; node = node.parentElement) {
      for (const other of node.parentElement.children) {
        if (other !== node) drive(other, [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], TIME.move);
      }
    }
  }
  const under = { left: inner.left - outer.left, top: inner.top - outer.top, width: inner.width, height: inner.height };
  if (!isClear(style.backgroundColor)) {
    // The bubble forms on the way: its ground is a sheet behind the words.
    const ground = plate(g, under);
    Object.assign(ground.style, {
      background: style.backgroundColor,
      borderRadius: style.borderRadius,
      boxShadow: "none",
    });
    if (copy) (copy as HTMLElement).style.background = "none";
    drive(ground, [{ opacity: 0 }, { opacity: 1 }], TIME.move, "linear");
  } else {
    const wide = Math.min(inner.width, Math.max(...linesOf(words).map((line) => line.right)));
    const around = { left: under.left - 8, top: under.top - 4, width: wide + 16, height: under.height + 8 };
    drive(plate(g, around), PASSING, TIME.move, "linear");
  }
  fly(to, g, at, first);
}

/** The way a thing takes that goes out of sight, as far as it is still followed. */
function towards(from: Box, to: Box): Point {
  const x = to.left - from.left;
  const y = to.top - from.top;
  const far = Math.hypot(x, y);
  if (far < 1) return HERE;
  const part = Math.min(DRIFT, far) / far;
  return { x: x * part, y: y * part };
}

/** What a thing looked like before the change, when that can still be told. */
function oldLook(from: Thing, el?: HTMLElement): Look | null {
  if (from.copy) return lookOf(from.copy);
  if (from.el === el) return lookOf(from.el);
  return from.el.isConnected ? null : lookOf(from.el, from.scrolled);
}

/** Too far, or out of sight: it goes that way and is gone, and nobody has to look for it. */
function drift(from: Thing, to: Thing, at: Box) {
  const look = from.seen ? oldLook(from, to.el) : null;
  if (look) {
    const g = ghost(look, from, from.rect, from.clip, isOver(to.el));
    const { x, y } = towards(from.rect, at);
    drive(g.mover, [still, shift(x, y)], TIME.slow, EASE_LEAVE);
    fadeOut(g, TIME.slow);
  }
  if (!meets(at, to.clip)) return;
  fadeIn(to.el, TIME.base);
  if (to.el.dataset.moTrace !== undefined) trace(to.el);
}

/** Into another list: over everything else, the old look turning into the new one on the way. */
function travel(name: string, from: Thing, to: Thing, at: Box) {
  for (const f of [...flights]) if (f.name === name && (f.el === from.el || f.el === to.el)) f.end();
  if (!from.seen && !meets(at, to.clip)) return;
  const x = from.rect.left - at.left;
  const y = from.rect.top - at.top;
  if (!from.seen || !meets(at, to.clip, 8) || Math.abs(x) + Math.abs(y) > FAR) return drift(from, to, at);

  const { el } = to;
  const g = ghost(lookOf(el), to, at, null, isOver(el));
  const style = getComputedStyle(el);
  g.mover.style.overflow = "hidden";
  g.mover.style.borderRadius = style.borderRadius;
  const old = oldLook(from);
  if (old) {
    pin(old.el, from.rect);
    // Before the new look, among the same surroundings.
    g.look.before(old.el);
    // Taller before than after: it closes up on the way, and the old words are gone before the new ones are read.
    const same = Math.abs(from.rect.height - at.height) < 2;
    if (!same) {
      const size = ({ width, height }: Box) => ({ width: `${width}px`, height: `${height}px` });
      drive(g.mover, [size(from.rect), size(at)], TIME.move);
    }
    const [goes, comes]: [Keyframe[], Keyframe[]] = same
      ? [
          [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.51 }, { opacity: 0 }],
          [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }],
        ]
      : [
          [{ opacity: 1 }, { opacity: 0, offset: 0.35 }, { opacity: 0 }],
          [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.7 }, { opacity: 1 }],
        ];
    drive(old.el, goes, TIME.move, "linear");
    drive(g.look, comes, TIME.move, "linear");
  }
  if (isClear(style.backgroundColor)) {
    const ground = plate(g, { left: 0, top: 0, width: 0, height: 0 });
    Object.assign(ground.style, { inset: "0", width: "auto", height: "auto" });
    drive(ground, PASSING, TIME.move);
  }
  fly(to, g, at, { x, y });
}

/** The real thing is already in its place, focusable and clickable; it is only not seen until its copy arrives. */
function fly(to: Thing, g: Ghost, at: Box, first: Point) {
  const { el } = to;
  const f: Flight = {
    name: el.dataset.mo ?? "",
    el,
    ghost: g,
    base: at,
    goal: HERE,
    scroll: to.scroll,
    hold: hide(el),
    anim: drive(g.mover, [shift(first.x, first.y), still], TIME.move),
    since: performance.now(),
    end: () => {
      if (!flights.delete(f)) return;
      f.anim.onfinish = null;
      f.hold.cancel();
      g.end();
    },
  };
  flights.add(f);
  arriveWith(f);
  if (flights.size === 1) requestAnimationFrame(follow);
}

function arriveWith(f: Flight) {
  f.anim.onfinish = () => {
    f.end();
    if (f.el.isConnected && f.el.dataset.moTrace !== undefined) trace(f.el);
  };
}

/** The place it goes to moved: the copy goes on from where it is. */
function aim(f: Flight, at: Box) {
  const x = at.left - f.base.left;
  const y = at.top - f.base.top;
  if (Math.abs(x - f.goal.x) + Math.abs(y - f.goal.y) < 1) return;
  const { left, top } = f.ghost.mover.getBoundingClientRect();
  const rest = Math.max(TIME.fast, TIME.move - (performance.now() - f.since));
  f.anim.onfinish = null;
  f.anim.cancel();
  f.goal = { x, y };
  f.anim = drive(f.ghost.mover, [shift(left - f.base.left, top - f.base.top), shift(x, y)], rest);
  arriveWith(f);
}

/** A list that is scrolled while a copy is on its way takes the place it goes to along. */
function follow() {
  for (const f of [...flights]) {
    if (!f.el.isConnected) {
      f.end();
      continue;
    }
    let x = 0;
    let y = 0;
    for (let p = f.el.parentElement; p && p !== p.ownerDocument.body; p = p.parentElement) {
      x += p.scrollLeft;
      y += p.scrollTop;
    }
    if (x === f.scroll.x && y === f.scroll.y) continue;
    const left = f.base.left + f.goal.x - (x - f.scroll.x);
    const top = f.base.top + f.goal.y - (y - f.scroll.y);
    f.scroll = { x, y };
    aim(f, { ...f.base, left, top });
  }
  if (flights.size) requestAnimationFrame(follow);
}

/* ---- how things go ---- */

/** Whether a thing floats over the page: its copy does so too. */
const isOver = (el: Element) =>
  !!el.closest('[role="dialog"][aria-modal="true"], [role="alertdialog"], [role="menu"], [role="listbox"]');

function fadeOut(g: Ghost, duration: number) {
  endWith(drive(g.box, [{ opacity: 1 }, { opacity: 0 }], duration, EASE_LEAVE), g.end);
}

function leave(from: Thing, out: string, to: Thing | undefined, goal: Map<string, Box>, sent: Set<HTMLElement>) {
  const floats = out === "pop" || out === "dialog" || (!!from.parent && isOver(from.parent));
  const g = ghost(lookOf(from.el, from.scrolled), from, from.rect, from.clip, floats);
  // The words are on their way: the box that closes behind them is empty.
  if (from.words && sent.has(from.words.field)) {
    for (const field of textFields(g.look)) {
      if ("value" in field) field.value = "";
      field.removeAttribute("placeholder");
    }
  }
  const at = to && (goal.get(to.el.dataset.mo ?? "") ?? to.rect);
  if (to && at && meets(at, to.clip, 8)) {
    const last = shift(at.left - from.rect.left, at.top - from.rect.top);
    // Its scrolling box would cut it off on the way.
    const { left, top } = from.rect;
    Object.assign(g.box.style, { left: "0", top: "0", width: "100vw", height: "100vh" });
    Object.assign(g.mover.style, { left: `${left}px`, top: `${top}px` });
    const frames = [
      { ...still, opacity: 1 },
      { opacity: 1, offset: 0.5 },
      { ...last, opacity: 0 },
    ];
    endWith(drive(g.mover, frames, TIME.move), () => {
      g.end();
      if (to.el.isConnected && to.el.dataset.moTrace !== undefined) trace(to.el);
    });
  } else if (out === "row" || out === "fold") {
    drive(g.mover, [{ clipPath: OPEN }, { clipPath: inset("0", "0", "100%", "0") }], TIME.slow);
    fadeOut(g, out === "row" ? TIME.base : TIME.slow);
  } else if (out === "panel") {
    endWith(drive(g.mover, [{ ...still, clipPath: OPEN }, edgeOf(from.rect)], TIME.base, EASE_LEAVE), g.end);
  } else fadeOut(g, TIME.fast);
}

/* ---- a value that changed where it stands ---- */

const figures = (text: string) => text.replace(/\d[\d.,]*/g, "#");
const figure = (text: string) => parseFloat((/-?\d[\d.,]*/.exec(text)?.[0] ?? "").replace(/,/g, ""));

/** Whether a value went down: less comes from above, more and other words from below. */
export function isLess(value: string, than: string): boolean {
  return figure(value) < figure(than);
}

function revalue(to: Thing, from: Thing) {
  const { el } = to;
  const value = to.value ?? "";
  const then = from.value ?? "";
  const oldOne = () => (from.copy ? ghost(lookOf(from.copy), from, from.rect, from.clip, isOver(el)) : null);
  const late = { duration: TIME.base - 40, delay: 40 };
  if (!el.textContent?.trim() && (el.tagName === "svg" || el.querySelector("svg"))) {
    run(el, "in", [{ clipPath: inset("0", "100%", "0", "0") }, { clipPath: OPEN }], { duration: TIME.slow });
  } else if (/\d/.test(value) && figures(value) === figures(then)) {
    const y = isLess(value, then) ? -8 : 8;
    const g = oldOne();
    if (g) {
      drive(g.mover, [still, shift(0, -y)], TIME.base);
      fadeOut(g, TIME.fast);
    }
    run(
      el,
      "in",
      [
        { ...shift(0, y), opacity: 0 },
        { ...still, opacity: 1 },
      ],
      late,
    );
  } else {
    const g = oldOne();
    if (g) fadeOut(g, TIME.fast);
    if (el.dataset.moIn === "say") read(el, readingOf(el).text);
    else run(el, "in", [{ opacity: 0 }, { opacity: 1 }], late);
  }
}

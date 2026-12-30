/**
 * Kept pictures: a small image of a drawing, for where a live one is too much. They are made in the
 * background, a few at a time while nothing moves, and are kept in the app's cache. What the canvases want
 * goes first, the nearest before the others; then, while the person does nothing, what they wanted before and
 * the rest of the book. The order is decided here alone: no more are handed over than are drawn at once.
 * Where none can be made (a remote or browser session, a platform that can't) there is never one.
 *
 * One picture serves every theme: a live drawing is always on light paper (`Picture.module.css`).
 */
import { useCallback, useSyncExternalStore } from "react";
import { create } from "zustand";
import { call, commands, isTauri, type DesignBook, type DesignDrawingOf, type KeptPictureOf } from "@/platform/ipc";
import { usePlatform } from "@/platform/platformInfo";
import { isRemoteWindow } from "@/platform/remote";
import { isWebMode } from "@/platform/webBridge";
import { factoryClient } from "../client";
import { onOtherProject } from "../store";
import { frameDocument } from "./frameDocument";
import { atSpot, sizeOf, spotOf } from "./model";
import { placementOf } from "./placement";
import { useDesign } from "./state";
import type { Point, Size } from "./viewport";

/** A drawing to have a picture of: what `useDrawing` asks for, and the size it is drawn at. */
export interface WantedPicture {
  of: DesignDrawingOf;
  /** The drawing's digest in the book (`DesignFrameState.digest`). One without a drawing is not wanted. */
  digest: string;
  /** The drawing's own size at 100 % (`sizeOf`), not the size on the screen. */
  size: Size;
}

/** The pictures held for the screen, as characters of their URLs. Those shown are never let go. */
export const MOST_HELD = 12 << 20;
/** Read from the cache in one call. */
const AT_ONCE = 40;
/** One that could not be made (the window was covered, say) is tried again after this. */
export const AGAIN_MS = 5 * 60_000;
/** Drawn at once, as many as the desktop has views for (`kept_pictures.rs`). */
export const MOST_MADE = 3;
/** Of those nobody waits for: one place stays free for what comes into view. */
export const MOST_AHEAD = 2;
/** After the last key, press or turn of the wheel, before anything is made ahead. */
export const STILL_MS = 1000;
/** How long an answer that there is room to make some ahead holds, or that there is none. */
export const ROOM_MS = 3000;
/** A small window waits this long for a picture, and then draws live. */
export const WAIT_MS = 4000;

/** Pictures by drawing; the one out of view longest is first. */
const held = new Map<string, string>();
let heldSize = 0;
/** Who shows a drawing's picture, or its sheet. */
const watching = new Map<string, Set<() => void>>();
/** Asked for by a frame, and not read yet. */
const asked = new Map<string, KeptPictureOf>();
/** Whether the cache has it, where that is known. */
const inCache = new Map<string, boolean>();
/** Not to be tried before this time: the last answer was that there is none. */
const notBefore = new Map<string, number>();
/** Since when it is wanted without being there. */
const since = new Map<string, number>();
/** How often there was none; a small window then draws live. */
const useRefusals = create<{ count: number }>(() => ({ count: 0 }));
const wants = new Map<string, readonly WantedPicture[]>();
/** Wanted before and not any more, the latest last. */
const behind = new Map<string, WantedPicture>();
const moving = new Set<string>();
/** What is under way, and whether somebody waits for it. */
const making = new Map<string, "wanted" | "ahead">();
/** The drawing in the middle of what was looked at last; nothing is made ahead before there is one. */
let middle: string | null = null;
let lastInput = 0;
let room = { isThere: false, until: 0 };
let isAsking = false;
let waking = 0;
let reading = false;
/** Another project's drawings have the same names. */
let round = 0;

const available = () => isTauri() && !isWebMode() && !isRemoteWindow() && usePlatform.getState().os === "macos";

const pictureOf = (digest: string, { width, height }: Size): KeptPictureOf => ({
  digest,
  width: Math.ceil(width),
  height: Math.ceil(height),
});
const keyOf = ({ digest, width, height }: KeptPictureOf) => `${digest} ${width}x${height}`;

function letGo() {
  for (const [key, url] of held) {
    if (heldSize <= MOST_HELD) return;
    if (watching.has(key)) continue;
    held.delete(key);
    heldSize -= url.length;
  }
}

/** Kept in the window only while somebody shows it; the cache has it for later. */
function show(key: string, url: string) {
  const watchers = watching.get(key);
  if (!watchers || held.has(key)) return;
  held.set(key, url);
  heldSize += url.length;
  letGo();
  for (const tell of watchers) tell();
}

async function look(pictures: readonly KeptPictureOf[]) {
  const urls = await call(commands.keptPicturesRead([...pictures]));
  pictures.forEach((of, i) => {
    const url = urls[i] ?? null;
    inCache.set(keyOf(of), url !== null);
    if (url !== null) show(keyOf(of), url);
  });
}

function refuse(key: string) {
  behind.delete(key);
  notBefore.set(key, Date.now() + AGAIN_MS);
  useRefusals.setState((s) => ({ count: s.count + 1 }));
}

async function readAsked() {
  if (reading) return;
  reading = true;
  let some: [string, KeptPictureOf][] = [];
  try {
    while (asked.size) {
      some = [...asked].slice(0, AT_ONCE);
      for (const [key] of some) asked.delete(key);
      // oxlint-disable-next-line no-await-in-loop -- a few at a time, and what left the screen meanwhile not at all
      await look(some.map(([, of]) => of));
    }
  } catch {
    // Whether the cache has them is not known any more: `make` asks again, and says so when there is none.
    for (const [key] of some) inCache.delete(key);
  } finally {
    reading = false;
  }
  makeNext();
}

function watch(of: KeptPictureOf, tell: () => void): () => void {
  const key = keyOf(of);
  let watchers = watching.get(key);
  if (!watchers) watching.set(key, (watchers = new Set()));
  watchers.add(tell);
  if (!held.has(key)) {
    asked.set(key, of);
    queueMicrotask(() => void readAsked());
  }
  return () => {
    watchers.delete(tell);
    if (watchers.size || watching.get(key) !== watchers) return;
    watching.delete(key);
    asked.delete(key);
    const url = held.get(key);
    if (url === undefined) return;
    held.delete(key);
    held.set(key, url);
    letGo();
  };
}

const keyOfWant = ({ digest, size }: WantedPicture) => keyOf(pictureOf(digest, size));
const isMissing = (key: string) =>
  !held.has(key) && !inCache.get(key) && !making.has(key) && (notBefore.get(key) ?? 0) <= Date.now();

/** The nearest one without a picture, over all canvases. */
function nextWanted(): WantedPicture | undefined {
  const lists = [...wants.values()];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++)
    for (const list of lists) {
      const want = list[i];
      if (want && isMissing(keyOfWant(want))) return want;
    }
  return undefined;
}

interface Ahead {
  key: string;
  want: WantedPicture;
  at: Point;
}
let ahead: { book: DesignBook; middle: string | null; list: Ahead[] } | null = null;

/** Every drawing of the book with a digest that says all of it, the nearest to what was looked at last first. */
function restOfBook(): readonly Ahead[] {
  const { book } = useDesign.getState();
  if (!book) return [];
  if (ahead?.book === book && ahead.middle === middle) return ahead.list;
  let list = ahead?.book === book ? ahead.list : null;
  if (!list) {
    const states = new Map(book.frames.flatMap((f) => f.states.map((s) => [spotOf(f, s), { f, s }] as const)));
    const found = new Map<string, Ahead>();
    for (const placed of placementOf(book).frames) {
      const drawn = placed.built || placed.frame === null ? undefined : states.get(placed.spot);
      const want: WantedPicture | null =
        placed.built?.type === "document"
          ? { of: { type: "document", digest: placed.built.digest }, digest: placed.built.digest, size: placed }
          : drawn && drawn.s.digest !== null
            ? { of: { type: "state", spot: placed.spot }, digest: drawn.s.digest, size: sizeOf(drawn.f, drawn.s) }
            : null;
      if (!want) continue;
      const key = keyOfWant(want);
      const at = { x: placed.x + placed.width / 2, y: placed.y + placed.height / 2 };
      if (!found.has(key)) found.set(key, { key, want, at });
    }
    list = [...found.values()];
  }
  const from = list.find((one) => one.key === middle)?.at;
  if (from) {
    const far = ({ at }: Ahead) => Math.hypot(at.x - from.x, at.y - from.y);
    list = [...list].sort((a, b) => far(a) - far(b));
  }
  ahead = { book, middle, list };
  return list;
}

/** What left the view goes before what was never in it, the latest first. */
function nextAhead(): WantedPicture | undefined {
  let last: WantedPicture | undefined;
  for (const [key, want] of behind)
    if (held.has(key) || inCache.get(key)) behind.delete(key);
    else if (isMissing(key)) last = want;
  return last ?? restOfBook().find(({ key }) => isMissing(key))?.want;
}

/**
 * Whether the document just read for `want` is the one its digest names. For a state the book says so: it had
 * this digest when it was wanted and has it still. The digest of an entry or of an earlier drawing leaves out
 * the styles it is drawn with, so nothing can tell, and it gets no picture.
 */
async function isStill({ of, digest, size }: WantedPicture): Promise<boolean> {
  if (of.type === "document") return of.digest === digest;
  if (of.type !== "state") return false;
  const { stamp, book } = useDesign.getState();
  const now = await factoryClient().design(book ? stamp : null);
  const there = now.book ?? (now.stamp === stamp ? book : null);
  const at = there && atSpot(there, of.spot);
  if (!at?.state?.digest) return false;
  return keyOf(pictureOf(at.state.digest, sizeOf(at.frame, at.state))) === keyOf(pictureOf(digest, size));
}

const mayMake = () => !moving.size && !document.hidden && available();
/** Nobody waits for it, so the person has to be away from the keys, with this window in front. */
const mayMakeAhead = () => mayMake() && document.hasFocus() && Date.now() - lastInput >= STILL_MS;
const isWanted = (key: string) => [...wants.values()].some((list) => list.some((want) => keyOfWant(want) === key));

async function make(want: WantedPicture) {
  const mine = round;
  const of = pictureOf(want.digest, want.size);
  const key = keyOf(of);
  // It began to move meanwhile, or this is another project's: asked for again when it is wanted.
  const isOver = () => mine !== round || !(mayMakeAhead() || (mayMake() && isWanted(key)));
  try {
    if (!inCache.has(key)) await look([of]);
    if (inCache.get(key) || isOver()) return;
    const { document: html } = await factoryClient().drawing(want.of);
    if (isOver()) return;
    const isIt = html !== null && (await isStill(want));
    if (isOver()) return;
    const url = isIt ? await call(commands.keptPictureMake(of, frameDocument(html))) : null;
    if (url === null) refuse(key);
    else {
      notBefore.delete(key);
      inCache.set(key, true);
      show(key, url);
    }
  } catch {
    refuse(key);
  }
}

function begin(want: WantedPicture, why: "wanted" | "ahead") {
  const key = keyOfWant(want);
  making.set(key, why);
  void make(want).finally(() => {
    making.delete(key);
    makeNext();
  });
}

/** Looks again after `ms`, when nothing else says that something may be made. */
function wakeIn(ms: number) {
  window.clearTimeout(waking);
  waking = window.setTimeout(makeNext, ms);
}

/** Asks whether the computer has room, and once for each drawing whether the cache has it. */
async function askForRoom() {
  if (isAsking) return;
  isAsking = true;
  try {
    const isThere = await call(commands.keptPicturesRoom());
    const unknown = restOfBook().filter(({ key }) => !inCache.has(key));
    if (isThere && unknown.length) {
      const have = await call(commands.keptPicturesHave(unknown.map(({ want }) => pictureOf(want.digest, want.size))));
      unknown.forEach(({ key }, i) => {
        if (!inCache.has(key)) inCache.set(key, have[i] ?? false);
      });
    }
    room = { isThere, until: Date.now() + ROOM_MS };
  } catch {
    room = { isThere: false, until: Date.now() + AGAIN_MS };
  } finally {
    isAsking = false;
  }
  makeNext();
}

function makeNext() {
  if (!mayMake()) return;
  while (making.size < MOST_MADE) {
    const want = nextWanted();
    if (!want) break;
    begin(want, "wanted");
  }
  const kinds = [...making.values()];
  // What is looked at comes first, also what is still under way.
  if (middle === null || kinds.includes("wanted") || kinds.length >= MOST_AHEAD || !nextAhead()) return;
  if (!mayMakeAhead()) {
    // The focus says so itself when it comes back.
    if (document.hasFocus()) wakeIn(lastInput + STILL_MS - Date.now());
    return;
  }
  if (room.until <= Date.now()) return void askForRoom();
  if (!room.isThere) return wakeIn(room.until - Date.now());
  while (making.size < MOST_AHEAD) {
    const want = nextAhead();
    if (!want) return;
    begin(want, "ahead");
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", makeNext);
  window.addEventListener("focus", makeNext);
  const onInput = () => {
    lastInput = Date.now();
  };
  for (const type of ["keydown", "pointerdown", "wheel"])
    window.addEventListener(type, onInput, { capture: true, passive: true });
}

/** Another project: what was wanted is not its own. Pictures are by their content and stay. */
onOtherProject(() => {
  round++;
  wants.clear();
  behind.clear();
  middle = null;
  ahead = null;
});

/** For tests. */
export function forgetKeptPictures() {
  round++;
  heldSize = 0;
  middle = null;
  ahead = null;
  lastInput = 0;
  room = { isThere: false, until: 0 };
  if (typeof window !== "undefined") window.clearTimeout(waking);
  for (const all of [held, watching, asked, inCache, notBefore, since, wants, behind, moving, making]) all.clear();
}

/**
 * The picture of a drawing, as the `src` of an `<img>`; `undefined` until there is one, and always for a
 * digest of `null`. The component draws again when it arrives. This only looks: a picture is made when it is
 * wanted.
 */
export function useKeptPicture(digest: string | null, size: Size): string | undefined {
  const { width, height } = size;
  const subscribe = useCallback(
    (tell: () => void) =>
      digest === null || !available() ? () => {} : watch(pictureOf(digest, { width, height }), tell),
    [digest, width, height],
  );
  return useSyncExternalStore(subscribe, () =>
    digest === null ? undefined : held.get(keyOf(pictureOf(digest, { width, height }))),
  );
}

/**
 * How long to wait for the picture of a drawing that is wanted, in milliseconds: `null` when it is there, and 0 when
 * it does not come in time: none can be made here, it was refused, or it was asked for too long ago.
 */
export function pictureWait({ digest, size }: WantedPicture): number | null {
  const key = keyOf(pictureOf(digest, size));
  if (held.has(key)) return null;
  if (!available() || notBefore.has(key)) return 0;
  return Math.max(0, (since.get(key) ?? Date.now()) + WAIT_MS - Date.now());
}

/** Another number after each picture that was refused. */
export const usePictureRefusals = () => useRefusals((s) => s.count);

/**
 * The drawings `canvas` would like pictures of, nearest first; it replaces what that canvas wanted before, which
 * then waits behind what is wanted now.
 * To be called each time its view settles, and with an empty list when it goes. Those that have a picture
 * may be in it.
 */
export function wantKeptPictures(wanted: readonly WantedPicture[], canvas = "canvas"): void {
  // The farthest first, so that the nearest is the latest.
  for (const want of [...(wants.get(canvas) ?? [])].reverse()) {
    const key = keyOfWant(want);
    behind.delete(key);
    behind.set(key, want);
  }
  if (wanted.length) wants.set(canvas, wanted);
  else wants.delete(canvas);
  if (wanted[0]) middle = keyOfWant(wanted[0]);
  const all = new Set([...wants.values()].flat().map(keyOfWant));
  for (const key of all) behind.delete(key);
  for (const key of since.keys()) if (!all.has(key)) since.delete(key);
  for (const key of all)
    if (held.has(key)) since.delete(key);
    else if (!since.has(key)) since.set(key, Date.now());
  makeNext();
}

/**
 * Whether `canvas` pans, zooms or flies: no picture is begun while any canvas does. One that goes while
 * it moves has to say `false`.
 */
export function keptPicturesMoving(isMoving: boolean, canvas = "canvas"): void {
  if (isMoving) moving.add(canvas);
  else if (moving.delete(canvas)) makeNext();
}

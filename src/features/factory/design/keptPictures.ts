/**
 * Kept pictures: a small image of a drawing, for where a live one is too much. They are made in the
 * background from what the canvas wants, one at a time while nothing moves, and are kept in the app's
 * cache. Where none can be made (a remote or browser session, a platform that can't) there is never one.
 *
 * One picture serves every theme: a live drawing is always on light paper (`Picture.module.css`).
 */
import { useCallback, useSyncExternalStore } from "react";
import { create } from "zustand";
import { call, commands, isTauri, type DesignDrawingOf, type KeptPictureOf } from "@/platform/ipc";
import { usePlatform } from "@/platform/platformInfo";
import { isRemoteWindow } from "@/platform/remote";
import { isWebMode } from "@/platform/webBridge";
import { factoryClient } from "../client";
import { onOtherProject } from "../store";
import { frameDocument } from "./frameDocument";
import { atSpot, sizeOf } from "./model";
import { useDesign } from "./state";
import type { Size } from "./viewport";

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
const moving = new Set<string>();
let reading = false;
let making = false;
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
  void makeNext();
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

/** The nearest one without a picture, over all canvases. */
function nextWanted(): WantedPicture | undefined {
  const lists = [...wants.values()];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++)
    for (const list of lists) {
      const want = list[i];
      if (!want) continue;
      const key = keyOf(pictureOf(want.digest, want.size));
      if (!held.has(key) && !inCache.get(key) && (notBefore.get(key) ?? 0) <= Date.now()) return want;
    }
  return undefined;
}

/** Nothing would be drawn: its sheet says as much as a picture. */
function isEmpty(html: string): boolean {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  return !body.childElementCount && !body.textContent?.trim();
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

async function make(want: WantedPicture) {
  const mine = round;
  const of = pictureOf(want.digest, want.size);
  const key = keyOf(of);
  try {
    if (!inCache.has(key)) await look([of]);
    if (inCache.get(key)) return;
    const { document: html } = await factoryClient().drawing(want.of);
    const isIt = html !== null && !isEmpty(html) && (await isStill(want));
    // It began to move meanwhile, or this is another project's: asked for again when it is wanted.
    if (mine !== round || !mayMake()) return;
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

async function makeNext() {
  if (making) return;
  making = true;
  try {
    for (;;) {
      const want = mayMake() ? nextWanted() : undefined;
      if (!want) return;
      // oxlint-disable-next-line no-await-in-loop -- one at a time
      await make(want);
    }
  } finally {
    making = false;
  }
}

if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => void makeNext());

/** Another project: what was wanted is not its own. Pictures are by their content and stay. */
onOtherProject(() => {
  round++;
  wants.clear();
});

/** For tests. */
export function forgetKeptPictures() {
  round++;
  heldSize = 0;
  for (const all of [held, watching, asked, inCache, notBefore, since, wants, moving]) all.clear();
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
 * The drawings `canvas` would like pictures of, nearest first; it replaces what that canvas wanted before.
 * To be called each time its view settles, and with an empty list when it goes. Those that have a picture
 * may be in it.
 */
export function wantKeptPictures(wanted: readonly WantedPicture[], canvas = "canvas"): void {
  if (wanted.length) wants.set(canvas, wanted);
  else wants.delete(canvas);
  const all = new Set([...wants.values()].flat().map(({ digest, size }) => keyOf(pictureOf(digest, size))));
  for (const key of since.keys()) if (!all.has(key)) since.delete(key);
  for (const key of all)
    if (held.has(key)) since.delete(key);
    else if (!since.has(key)) since.set(key, Date.now());
  void makeNext();
}

/**
 * Whether `canvas` pans, zooms or flies: no picture is begun while any canvas does. One that goes while
 * it moves has to say `false`.
 */
export function keptPicturesMoving(isMoving: boolean, canvas = "canvas"): void {
  if (isMoving) moving.add(canvas);
  else if (moving.delete(canvas)) void makeNext();
}

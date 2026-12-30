/** Earlier drawings of a frame, one at a time in the frame's own place. */
import { createElement } from "react";
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { DesignBook, DesignVersion } from "@/platform/ipc";
import { lazyComponent } from "@/ui";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { LARGE_CANVAS, placementNow, showInPlace } from "./canvasApi";
import { canvasOf, useCanvas } from "./canvasStore";
import { atSpot, earlierVersions, isEditable, sizeOf, versionAt } from "./model";
import type { PlacedFrame } from "./place";
import { draw, useDesign } from "./state";

const EarlierDrawing = lazyComponent(() => import("./EarlierParts").then((m) => m.EarlierDrawing));
const EarlierSteps = lazyComponent(() => import("./EarlierParts").then((m) => m.EarlierSteps));
const EarlierWords = lazyComponent(() => import("./EarlierParts").then((m) => m.EarlierWords));

/** The place in the versions of the drawing that is there now. */
export const NOW = -1;

export interface Earlier {
  /** The key of the frame. */
  key: string;
  isEntry: boolean;
  /** Newest first, without the one of now; `null` until they are read. */
  versions: readonly DesignVersion[] | null;
  /** Why they could not be read. */
  error: string | null;
  /** In `versions`, or `NOW`. */
  at: number;
  /** The drawing of now they were read beside. */
  digest: string | null;
}

export const useEarlier = create<{ shown: Earlier | null }>(() => ({ shown: null }));
const shownNow = () => useEarlier.getState().shown;

/** One step back in time (1), or on (-1); it stops at the oldest one and at now. */
export const stepped = ({ versions, at }: Earlier, by: 1 | -1): number =>
  Math.max(NOW, Math.min((versions?.length ?? 0) - 1, at + by));

/** "1 of 4" is the oldest one. */
export const placeWord = ({ versions, at }: Earlier): string => {
  if (at === NOW || !versions) return tx("Now");
  return tx`${versions.length - at} of ${versions.length}`;
};

/** Only a page that can be changed takes a drawing back. */
export function canBring({ key, isEntry }: Earlier): boolean {
  const page = placementNow()?.frameByKey.get(key)?.frame?.split("/")[0];
  return !isEntry && isEditable(useDesign.getState().book?.pages.find((p) => p.id === page));
}

export const focusCanvas = () => canvasOf(LARGE_CANVAS)?.controls.focus();

const digestOf = (book: DesignBook, placed: PlacedFrame): string | null =>
  placed.role === "entry"
    ? JSON.stringify(book.entries.find((e) => e.id === placed.entry)?.versions.map((v) => v.digest))
    : (atSpot(book, placed.spot)?.state?.digest ?? null);

/** What stands in the frame's place, over it and under it. */
function put(shown: Earlier) {
  const { book } = useDesign.getState();
  const placed = placementNow()?.frameByKey.get(shown.key);
  if (!book || !placed) return showInPlace(null);
  useEarlier.setState({ shown });
  const { versions, at, isEntry } = shown;
  const version = versions?.[at];
  const entry = isEntry ? book.entries.find((e) => e.id === placed.entry) : undefined;
  const found = atSpot(book, placed.spot);
  const { frame, state } = found ?? {};
  const name = entry?.name ?? (frame && state && frame.states.length > 1 ? `${frame.title}, ${state.title}` : "");
  const natural = frame ? sizeOf(frame, state) : { width: entry?.width ?? 375, height: 800 };
  showInPlace({
    frame: shown.key,
    label: "Earlier Drawings",
    content: version
      ? createElement(EarlierDrawing, {
          of: isEntry
            ? { type: "entry", digest: version.digest }
            : { type: "version", spot: placed.spot, digest: version.digest },
          digest: version.digest,
          title: tx`${name || (frame?.title ?? "")}, before`,
          box: { width: placed.width, height: placed.height },
          natural,
        })
      : null,
    steps: createElement(EarlierSteps),
    under: version || versions?.length === 0 ? createElement(EarlierWords, { shown }) : null,
  });
}

/** The versions of the frame, beside what it is now. */
async function read(key: string, atMs: number | null) {
  const { book } = useDesign.getState();
  const placed = placementNow()?.frameByKey.get(key);
  if (!book || !placed) return showInPlace(null);
  const isEntry = placed.role === "entry";
  const digest = digestOf(book, placed);
  const found = (versions: readonly DesignVersion[], error: string | null = null) => {
    const first = versionAt(versions, atMs);
    put({ key, isEntry, versions, error, digest, at: first ? versions.indexOf(first) : NOW });
  };
  if (isEntry) {
    const entry = book.entries.find((e) => e.id === placed.entry);
    return found(entry ? earlierVersions(entry) : []);
  }
  const reading: Earlier = { key, isEntry, versions: null, error: null, digest, at: NOW };
  put(reading);
  let versions: DesignVersion[] = [];
  let error: string | null = null;
  try {
    versions = (await factoryClient().drawingVersions(placed.spot)).filter((v) => v.digest !== digest);
  } catch (e) {
    error = worded(e instanceof Error ? e.message : String(e));
  }
  // It was closed meanwhile, or is being read again.
  if (shownNow() === reading) found(versions, error);
}

/** Shows the drawing before this one, or the one of `atMs`. */
export async function openEarlier(key: string, atMs: number | null = null) {
  const reading = read(key, atMs);
  focusCanvas();
  await reading;
}

export function stepEarlier(by: 1 | -1) {
  const shown = shownNow();
  if (shown) put({ ...shown, at: stepped(shown, by) });
}

export function closeEarlier() {
  showInPlace(null);
  focusCanvas();
}

let isBringing = false;

/** The drawing that is shown is the one of now again. */
export async function bringBack() {
  const shown = shownNow();
  const version = shown?.versions?.[shown.at];
  const placed = shown && placementNow()?.frameByKey.get(shown.key);
  if (!version || !placed || isBringing) return;
  isBringing = true;
  const done = await draw({ type: "restore", spot: placed.spot, digest: version.digest });
  isBringing = false;
  if (done) closeEarlier();
}

/** It ends when its frame is left or gone, and is read again when the frame is drawn again. */
export function startEarlier(): () => void {
  const offs = [
    useCanvas.subscribe((s) => {
      if (!s.inPlace && shownNow()) useEarlier.setState({ shown: null });
    }),
    useDesign.subscribe((s, before) => {
      const shown = shownNow();
      if (!shown) return;
      const { key } = shown;
      const isLeft = !s.selection.includes(key) && before.selection.includes(key);
      const placed = placementNow()?.frameByKey.get(key);
      if (s.view !== "canvas" || isLeft || !s.book || !placed) return showInPlace(null);
      if (s.book !== before.book && !isBringing && digestOf(s.book, placed) !== shown.digest) void read(key, null);
    }),
  ];
  return () => {
    offs.forEach((off) => off());
    if (shownNow()) showInPlace(null);
    useEarlier.setState({ shown: null });
  };
}

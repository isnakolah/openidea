/**
 * Drawings on their way to the screen. A book has hundreds, each a whole document: they are read a few
 * at a time, those in the middle of the window first, and one that left the screen before its turn is
 * not read at all. The last ones are kept.
 */
import { useEffect, useState, type RefObject } from "react";
import type { DesignDrawing, DesignDrawingOf } from "@/platform/ipc";
import { onOtherProject } from "../store";
import { factoryClient } from "../client";

const KEPT = 60;
const AT_ONCE = 4;

interface Asked {
  key: string;
  of: DesignDrawingOf;
  /** How far each place that waits for it is from the middle of the window. */
  waiting: Map<(drawing: DesignDrawing) => void, () => number>;
  running: boolean;
}

const kept = new Map<string, DesignDrawing>();
const asked = new Map<string, Asked>();
let running = 0;
/** Another project's answers are not kept. */
let round = 0;

/** A drawing changes only with its digest, so the two together are its name. */
const keyOf = (of: DesignDrawingOf, digest: string) => `${of.type}:${"spot" in of ? of.spot : ""}:${digest}`;

export function forgetDrawings() {
  round++;
  running = 0;
  kept.clear();
  asked.clear();
}
onOtherProject(forgetDrawings);

const farOf = (a: Asked) => Math.min(...[...a.waiting.values()].map((far) => far()));

function next() {
  while (running < AT_ONCE) {
    const waiting = [...asked.values()].filter((a) => !a.running).map((a) => ({ a, far: farOf(a) }));
    if (!waiting.length) return;
    void read(waiting.reduce((near, w) => (w.far < near.far ? w : near)).a);
  }
}

async function read(a: Asked) {
  const mine = round;
  a.running = true;
  running++;
  let drawing: DesignDrawing;
  let failed = false;
  try {
    drawing = await factoryClient().drawing(a.of);
  } catch (e) {
    failed = true;
    drawing = { document: null, problem: e instanceof Error ? e.message : String(e) };
  }
  if (mine !== round) return;
  running--;
  asked.delete(a.key);
  // What could not be read is asked for again the next time it is on screen.
  if (!failed) {
    kept.set(a.key, drawing);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  }
  for (const tell of a.waiting.keys()) tell(drawing);
  next();
}

/** Asks for a drawing; the answer to give up is returned. Whoever is nearest when a place is free goes first. */
export function askFor(
  of: DesignDrawingOf,
  digest: string,
  far: () => number,
  tell: (drawing: DesignDrawing) => void,
): () => void {
  const key = keyOf(of, digest);
  let a = asked.get(key);
  if (!a) asked.set(key, (a = { key, of, waiting: new Map(), running: false }));
  a.waiting.set(tell, far);
  // All that come on screen together are asked for before the nearest is chosen.
  queueMicrotask(next);
  const on = a;
  return () => {
    on.waiting.delete(tell);
    if (!on.waiting.size && !on.running && asked.get(key) === on) asked.delete(key);
  };
}

const keptOf = (key: string): DesignDrawing | undefined => {
  const drawing = kept.get(key);
  if (drawing) {
    // The one used last is dropped last.
    kept.delete(key);
    kept.set(key, drawing);
  }
  return drawing;
};

/** How far an element is from the middle of the window. */
function farFromMiddle(el: Element | null): number {
  if (!el) return Infinity;
  const r = el.getBoundingClientRect();
  return Math.hypot(r.left + r.width / 2 - window.innerWidth / 2, r.top + r.height / 2 - window.innerHeight / 2);
}

/** The drawing shown at `place`; `undefined` until it is here. Without a digest there is none to read. */
export function useDrawing(
  of: DesignDrawingOf,
  digest: string | null,
  place: RefObject<Element | null>,
): DesignDrawing | undefined {
  const key = digest === null ? null : keyOf(of, digest);
  const [got, setGot] = useState<{ key: string; drawing: DesignDrawing } | null>(null);
  const here = key === null ? undefined : got?.key === key ? got.drawing : kept.get(key);
  useEffect(() => {
    if (key === null || digest === null) return;
    const known = keptOf(key);
    if (known) return setGot({ key, drawing: known });
    return askFor(
      of,
      digest,
      () => farFromMiddle(place.current),
      (drawing) => setGot({ key, drawing }),
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `key` says all of `of`, which is a new object each time
  }, [key]);
  return here;
}

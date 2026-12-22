/** A played clip as the host records it (`ide_game::clip`): small pictures, input, what happened. */

export interface ClipCheck {
  check: string;
  outcome: "passed" | "failed" | "notRun";
  note: string;
}

export interface Clip {
  name: string;
  width: number;
  height: number;
  durationMs: number;
  /** `jpg` is base64, or a whole data address. */
  frames: { ms: number; jpg: string }[];
  /** `ok: false` where a check failed. */
  marks: { ms: number; label: string; ok: boolean | null }[];
  input: unknown;
  checks: ClipCheck[];
}

const isClip = (value: unknown): value is Clip => {
  const clip = value as Partial<Clip> | null;
  return !!clip && Array.isArray(clip.frames) && Array.isArray(clip.marks) && typeof clip.durationMs === "number";
};

/** The clip in a proof's text; `null` when it is something else. */
export function parseClip(text: string): Clip | null {
  try {
    const value: unknown = JSON.parse(text);
    return isClip(value) ? { ...value, checks: Array.isArray(value.checks) ? value.checks : [] } : null;
  } catch {
    return null;
  }
}

/** The picture shown at `ms`: the last one taken by then. */
export function frameAt(clip: Pick<Clip, "frames">, ms: number): string | null {
  let at = 0;
  let end = clip.frames.length;
  while (at < end) {
    const middle = (at + end) >> 1;
    if (clip.frames[middle]!.ms <= ms) at = middle + 1;
    else end = middle;
  }
  const frame = clip.frames[Math.max(0, at - 1)];
  return frame ? pictureUrl(frame.jpg) : null;
}

export const pictureUrl = (jpg: string) => (jpg.startsWith("data:") ? jpg : `data:image/jpeg;base64,${jpg}`);

/** Whether both clips come from the same input, so their pictures can be compared. */
export const sameMoves = (a: Clip, b: Clip) => a.input !== null && JSON.stringify(a.input) === JSON.stringify(b.input);

/** Where a clip is first worth looking at: the moment a check failed, else its last mark. */
export function telling(clip: Clip): number {
  const mark = clip.marks.find((m) => m.ok === false && m.label.includes("expected")) ?? clip.marks.at(-1);
  return Math.min(clip.durationMs, mark ? mark.ms : 0);
}

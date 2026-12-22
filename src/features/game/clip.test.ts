import { expect, it } from "vitest";
import { frameAt, parseClip, sameMoves, telling, type Clip } from "./clip";

const clip = (over: Partial<Clip> = {}): Clip => ({
  name: "Three coins",
  width: 640,
  height: 360,
  durationMs: 3000,
  frames: [
    { ms: 0, jpg: "a" },
    { ms: 1000, jpg: "b" },
    { ms: 2000, jpg: "data:image/svg+xml,c" },
  ],
  marks: [],
  input: [{ at: 0, key: "KeyD", for: 40 }],
  checks: [],
  ...over,
});

it("shows the last picture taken by a moment", () => {
  const at = (ms: number) => frameAt(clip(), ms);
  expect([at(0), at(999), at(1000), at(9000)]).toEqual([
    "data:image/jpeg;base64,a",
    "data:image/jpeg;base64,a",
    "data:image/jpeg;base64,b",
    "data:image/svg+xml,c",
  ]);
  expect(frameAt(clip({ frames: [] }), 0)).toBeNull();
});

it("reads clips and nothing else", () => {
  const { checks: _, ...older } = clip();
  expect(parseClip(JSON.stringify(older))?.checks).toEqual([]);
  expect(["", "null", "[]", '{"frames":[]}'].map(parseClip)).toEqual([null, null, null, null]);
});

it("starts where the check failed, else at the last mark", () => {
  const plus = { ms: 1000, label: "+1", ok: false };
  const last = { ms: 2500, label: "+10", ok: null };
  expect(telling(clip({ marks: [plus, { ms: 2000, label: "12, expected 30", ok: false }, last] }))).toBe(2000);
  expect(telling(clip({ marks: [last] }))).toBe(2500);
  expect(telling(clip())).toBe(0);
});

it("compares only clips of the same input", () => {
  expect(sameMoves(clip(), clip({ name: "Other" }))).toBe(true);
  expect(sameMoves(clip(), clip({ input: [] }))).toBe(false);
  expect(sameMoves(clip({ input: null }), clip({ input: null }))).toBe(false);
});

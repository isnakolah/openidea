import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { change, measure } from "./engine";
import { EASE, EASE_LEAVE, mo, TIME, type MotionOptions, type MotionKind } from "./names";

interface Played {
  el: HTMLElement;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  cancel: ReturnType<typeof vi.fn>;
  onfinish: (() => void) | null;
  oncancel: (() => void) | null;
  currentTime: number;
}

let played: Played[] = [];

/** jsdom has neither layout nor animations: a thing is where `data-at` says, "left top width height". */
beforeEach(() => {
  played = [];
  Element.prototype.animate = function (this: HTMLElement, frames, options) {
    const anim: Played = {
      el: this,
      frames: frames as Keyframe[],
      options: options as KeyframeAnimationOptions,
      cancel: vi.fn(),
      onfinish: null,
      oncancel: null,
      currentTime: 0,
    };
    played.push(anim);
    return anim as unknown as Animation;
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [left, top, width, height] = ((this as HTMLElement).dataset.at ?? "0 0 0 0").split(" ").map(Number);
    return new DOMRect(left, top, width, height);
  });
});

afterEach(() => {
  // What still runs is over, so that the next test starts with nothing on its way.
  for (const anim of [...played]) anim.onfinish?.();
  Reflect.deleteProperty(Element.prototype, "animate");
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function thing(name: string, at: string, kind?: MotionKind, options?: MotionOptions) {
  const el = document.createElement("div");
  for (const [key, value] of Object.entries(mo(name, kind, options))) el.setAttribute(key, value);
  el.dataset.at = at;
  el.textContent = name;
  return el;
}

function scene(...children: HTMLElement[]) {
  const root = document.createElement("div");
  root.append(...children);
  document.body.append(root);
  return root;
}

const layer = () => document.querySelector("[data-mo-layer]");
const of = (el: Element) => played.filter((p) => p.el === el);
/** Every place something was moved from or to. */
const transforms = () => played.flatMap((p) => p.frames.flatMap((f) => (f.transform ? [f.transform] : [])));

it("has the durations and curves of the design tokens", () => {
  // Vitest empties an imported stylesheet, "?raw" too.
  const tokens = readFileSync("src/styles/tokens.css", "utf8");
  const token = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens)?.[1];
  expect({
    fast: token("dur-fast"),
    base: token("dur"),
    slow: token("dur-slow"),
    move: token("dur-move"),
    read: token("dur-read"),
    trace: token("dur-trace"),
  }).toEqual(Object.fromEntries(Object.entries(TIME).map(([name, ms]) => [name, `${ms}ms`])));
  expect([token("ease"), token("ease-leave")]).toEqual([EASE, EASE_LEAVE]);
});

it("moves a thing from where it was to where it is, and leaves nothing on it", () => {
  const el = thing("a", "10 10 100 20");
  const root = scene(el);
  const before = measure(root);
  el.dataset.at = "10 50 100 20";
  change(before);
  const [move] = of(el);
  expect(move!.frames).toEqual([{ transform: "translate(0px, -40px)" }, { transform: "none" }]);
  expect(move!.options).toMatchObject({ duration: TIME.slow, fill: "backwards" });
  move!.onfinish!();
  expect(move!.cancel).toHaveBeenCalled();
});

it("does not move what goes along with the thing around it", () => {
  const outer = thing("outer", "0 100 300 60");
  const inner = thing("inner", "10 110 100 20");
  outer.append(inner);
  const root = scene(outer);
  const before = measure(root);
  outer.dataset.at = "0 140 300 60";
  inner.dataset.at = "10 150 100 20";
  change(before);
  expect(of(outer)).toHaveLength(1);
  expect(of(inner)).toHaveLength(0);
});

it("a thing in another list travels there over everything else, and is itself there at once", () => {
  const first = thing("card:1", "0 40 100 60", "card", { list: "planned" });
  const root = scene(first);
  const before = measure(root);
  const second = thing("card:1", "300 40 100 60", "card", { list: "building" });
  first.replaceWith(second);
  change(before);
  // The real card is only not seen until its copy is there.
  const [hold] = of(second);
  expect(hold!.frames).toEqual([{ opacity: 0 }, { opacity: 0 }]);
  const flight = played.find((p) => p.frames[0]?.transform === "translate(-300px, 0px)")!;
  expect(layer()!.contains(flight.el)).toBe(true);
  expect(flight.options.duration).toBe(TIME.move);
  flight.onfinish!();
  expect(hold!.cancel).toHaveBeenCalled();
  expect(layer()!.childElementCount).toBe(0);
});

it("too far away it drifts 48 px and fades instead", () => {
  const first = thing("card:1", "0 40 100 60", "card", { list: "planned" });
  const root = scene(first);
  const before = measure(root);
  const second = thing("card:1", "800 40 100 60", "card", { list: "done" });
  first.replaceWith(second);
  change(before);
  expect(transforms()).toEqual(["none", "translate(48px, 0px)"]);
  expect(of(second).map((p) => p.frames)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
  for (const p of played.filter((p) => layer()!.contains(p.el))) p.onfinish?.();
  expect(layer()!.childElementCount).toBe(0);
});

it("a place that is out of sight is not flown to", () => {
  const first = thing("card:1", "0 600 100 60", "card", { list: "planned" });
  const root = scene(first);
  const before = measure(root);
  const second = thing("card:1", "0 900 100 60", "card", { list: "done" });
  first.replaceWith(second);
  change(before);
  expect(transforms()).toEqual(["none", "translate(0px, 48px)"]);
  expect(of(second)).toHaveLength(0);
});

it("what leaves is a copy that nobody can reach", () => {
  const el = thing("row:1", "0 0 200 24", "row");
  el.id = "row-1";
  el.innerHTML = '<button id="undo" name="undo" data-testid="undo">Undo</button><input value="old">';
  el.querySelector("input")!.value = "typed";
  const root = scene(el);
  const before = measure(root);
  el.remove();
  change(before);
  const copy = layer()!.querySelector("button")!;
  expect(copy.closest("[aria-hidden=true]")).toBe(layer());
  expect(layer()!.querySelectorAll("[id], [name], [data-testid], [data-mo]")).toHaveLength(0);
  expect(copy.tabIndex).toBe(-1);
  expect(layer()!.querySelector("input")!.value).toBe("typed");
  const fade = played.find((p) => p.frames.at(-1)?.opacity === 0)!;
  expect(fade.options.duration).toBe(TIME.base);
  fade.onfinish!();
  expect(layer()!.childElementCount).toBe(0);
});

it("what leaves with the thing around it does not leave twice", () => {
  const outer = thing("outer", "0 0 200 60", "row");
  outer.append(thing("inner", "0 0 100 20", "row"));
  const root = scene(outer);
  const before = measure(root);
  outer.remove();
  change(before);
  expect(layer()!.childElementCount).toBe(1);
});

it("an interrupted move goes on from where it is", () => {
  const el = thing("a", "0 0 100 20");
  const root = scene(el);
  let before = measure(root);
  el.dataset.at = "0 100 100 20";
  change(before);
  const first = of(el)[0]!;
  // Half way there something else changes.
  el.dataset.at = "0 60 100 20";
  before = measure(root);
  el.dataset.at = "0 200 100 20";
  change(before);
  expect(first.cancel).toHaveBeenCalled();
  expect(of(el)[1]!.frames[0]).toEqual({ transform: "translate(0px, -140px)" });
});

it("counts out what was scrolled in between", () => {
  const el = thing("a", "0 100 100 20");
  const other = thing("b", "0 200 100 20");
  const root = scene(el, other);
  const before = measure(root);
  root.scrollTop = 30;
  el.dataset.at = "0 70 100 20";
  other.dataset.at = "0 210 100 20";
  change(before);
  expect(of(el)).toHaveLength(0);
  expect(of(other)[0]!.frames[0]).toEqual({ transform: "translate(0px, -40px)" });
});

it("words leave the box they were written in, once", () => {
  const box = document.createElement("textarea");
  box.dataset.mo = "box";
  box.dataset.at = "0 300 200 40";
  box.value = "Which task is next?";
  const root = scene(box);
  const before = measure(root);
  box.value = "";
  const mine = thing("message:1", "0 100 200 24", "row", { from: "box" });
  root.prepend(mine);
  change(before);
  expect(transforms()).toContain("translate(0px, 200px)");
  expect(of(mine)[0]!.frames).toEqual([{ opacity: 0 }, { opacity: 0 }]);
});

it("a message that was not in the box opens where it stands", () => {
  const box = document.createElement("textarea");
  box.dataset.mo = "box";
  box.dataset.at = "0 300 200 40";
  const root = scene(box);
  const before = measure(root);
  root.prepend(thing("message:1", "0 100 200 24", "row", { from: "box" }));
  change(before);
  expect(transforms()).toEqual([]);
  expect(played[0]!.frames[0]).toMatchObject({ clipPath: "inset(0 0 100% 0)" });
});

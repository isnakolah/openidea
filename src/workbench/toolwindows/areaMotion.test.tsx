import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerToolWindow } from "../contributions";
import {
  hideToolWindow,
  loadToolWindowLayout,
  resetToolWindowLayout,
  showToolWindow,
  useToolWindowLayout,
} from "./store";
import { ToolWindowLayout } from "./ToolWindows";

interface Played {
  el: Element;
  frames: Keyframe[];
  duration: number;
  finish: () => void;
}
let played: Played[] = [];
let disposers: (() => void)[] = [];

const slid = () => played.map(({ frames, duration }) => [frames[0]!.transform, frames.at(-1)!.transform, duration]);
const area = (slot: string) => document.querySelector<HTMLElement>(`[data-toolwindow-frame] [data-slot="${slot}"]`)!;
const layer = () => document.querySelector("[data-mo-layer]");
const leaving = () => layer()?.childElementCount ?? 0;

beforeEach(() => {
  played = [];
  resetToolWindowLayout();
  useToolWindowLayout.setState((s) => ({ visible: { ...s.visible, left: null } }));
  Element.prototype.animate = function (this: Element, frames, options) {
    const anim = { cancel: vi.fn(), onfinish: null as (() => void) | null, oncancel: null };
    played.push({
      el: this,
      frames: frames as Keyframe[],
      duration: Number((options as KeyframeAnimationOptions).duration),
      finish: () => anim.onfinish?.(),
    });
    return anim as unknown as Animation;
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(1000, 0, 380, 800));
  disposers = (["left", "right", "bottom"] as const).map((anchor) =>
    registerToolWindow({
      id: `at-${anchor}`,
      title: `At ${anchor}`,
      icon: "file",
      anchor,
      requiresProject: false,
      component: () => <input aria-label={`Field ${anchor}`} />,
    }),
  );
});

afterEach(() => {
  cleanup();
  for (const { finish } of [...played]) finish();
  disposers.forEach((off) => off());
  delete document.documentElement.dataset.reduceMotion;
  Reflect.deleteProperty(Element.prototype, "animate");
  vi.restoreAllMocks();
});

it.each([
  ["left", "translateX(-100%)"],
  ["right", "translateX(100%)"],
  ["bottom", "translateY(100%)"],
])("a window at the %s comes from behind its edge and goes back there", (slot, edge) => {
  render(<ToolWindowLayout editor={null} />);
  act(() => showToolWindow(`at-${slot}`));
  expect(slid()).toEqual([[edge, "none", 220]]);
  expect(played[0]!.el).toBe(area(slot));
  expect(area(slot)).toBeVisible();

  played = [];
  act(() => hideToolWindow(`at-${slot}`));
  // It is gone at once; what leaves is a picture nobody can reach.
  expect(area(slot)).not.toBeVisible();
  expect(slid()).toEqual([["none", edge, 140]]);
  expect(layer()).toHaveAttribute("aria-hidden", "true");
  expect(layer()!.querySelector("[data-toolwindow]")).toBeNull();
  expect(layer()!.querySelector("input")).toHaveAttribute("tabindex", "-1");
  act(() => played[0]!.finish());
  expect(leaving()).toBe(0);
});

it("what was open from the start, or is of a layout that is loaded, is simply there", () => {
  showToolWindow("at-right");
  render(<ToolWindowLayout editor={null} />);
  act(() => loadToolWindowLayout("/dev/orders"));
  expect(area("right")).not.toBeVisible();
  expect(played).toEqual([]);
});

it("another window in the same place takes it without moving", () => {
  disposers.push(
    registerToolWindow({
      id: "second",
      title: "Second",
      icon: "file",
      anchor: "right",
      requiresProject: false,
      component: () => null,
    }),
  );
  showToolWindow("at-right");
  render(<ToolWindowLayout editor={null} />);
  act(() => showToolWindow("second"));
  expect(played).toEqual([]);
});

it("the picture is gone when the window is opened again before it left", () => {
  showToolWindow("at-right");
  render(<ToolWindowLayout editor={null} />);
  act(() => hideToolWindow("at-right"));
  expect(leaving()).toBe(1);
  act(() => showToolWindow("at-right"));
  expect(leaving()).toBe(0);
  expect(area("right")).toBeVisible();
});

it("only fades in with reduced motion, and is gone at once", () => {
  document.documentElement.dataset.reduceMotion = "";
  render(<ToolWindowLayout editor={null} />);
  act(() => showToolWindow("at-right"));
  expect(played.map(({ frames, duration }) => [frames, duration])).toEqual([[[{ opacity: 0 }, { opacity: 1 }], 80]]);
  played = [];
  act(() => hideToolWindow("at-right"));
  expect(played).toEqual([]);
  expect(leaving()).toBe(0);
});

it("does not move while the person resizes", () => {
  showToolWindow("at-right");
  render(<ToolWindowLayout editor={null} />);
  fireEvent(window, new Event("resize"));
  act(() => hideToolWindow("at-right"));
  expect(played).toEqual([]);
  // A press ends that.
  fireEvent.pointerDown(document.body);
});

it("keeps what was written in a window that was closed and opened", () => {
  showToolWindow("at-right");
  render(<ToolWindowLayout editor={null} />);
  const field = screen.getByRole("textbox", { name: "Field right" });
  fireEvent.change(field, { target: { value: "half a sentence" } });
  act(() => hideToolWindow("at-right"));
  act(() => showToolWindow("at-right"));
  expect(screen.getByRole("textbox", { name: "Field right" })).toBe(field);
  expect(field).toHaveValue("half a sentence");
});

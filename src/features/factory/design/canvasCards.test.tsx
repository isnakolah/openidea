import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { create } from "zustand";
import { FrameToolbar } from "./CanvasCards";
import { LARGE } from "./canvasRules";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("puts the toolbar at its place when its buttons come after it", () => {
  const told = new Set<() => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private tell: () => void) {}
      observe() {
        told.add(this.tell);
      }
      unobserve() {}
      disconnect() {
        told.delete(this.tell);
      }
    },
  );
  const buttons = (el: HTMLElement) => el.querySelectorAll("button").length;
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return buttons(this) * 100;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return buttons(this) ? 28 : 0;
  });
  const useCome = create(() => ({ come: false }));
  const Late = () => (useCome((s) => s.come) ? <button type="button">Open</button> : null);
  render(
    <FrameToolbar
      frame={{ x: 200, y: 200, width: 300, height: 300 }}
      screen={{ width: 1000, height: 700 }}
      around={LARGE}
    >
      <Late />
    </FrameToolbar>,
  );
  act(() => useCome.setState({ come: true }));
  act(() => told.forEach((tell) => tell()));
  expect(screen.getByRole("toolbar").parentElement).toHaveStyle({ left: "400px", top: "164px" });
});

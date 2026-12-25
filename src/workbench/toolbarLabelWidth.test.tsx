import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { measureLabelWidth, useToolbarLabelWidth } from "./toolbarLabelWidth";

function Bar({ clipped = false }: { clipped?: boolean }) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useToolbarLabelWidth(bar);
  return (
    <header ref={setBar} data-testid="bar">
      <div data-item="squeezed" style={{ overflowX: clipped ? "hidden" : "visible" }} />
      <div data-item="label">
        <span data-toolbar-label="">freeDebug</span>
      </div>
    </header>
  );
}

const box = (width: number) => ({
  width,
  height: 20,
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  right: width,
  bottom: 20,
  toJSON() {},
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([
  ["leaves a squeezed item the width of its content", false, "170px"],
  ["counts only the visible width of an item clipping its content", true, "198px"],
])("%s when dividing the space between labels", async (_, clipped, expected) => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "HEADER" ? 200 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
    // The squeezed item's button is 30px wide, but flex-shrink left the item 2px.
    if (this.dataset.item === "squeezed") return 30;
    return this.hasAttribute("data-toolbar-label") ? 300 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.item === "squeezed") return box(2) as DOMRect;
    return box(this.dataset.item === "label" || this.hasAttribute("data-toolbar-label") ? 100 : 0) as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() => [box(1)] as unknown as DOMRectList);
  const { getByTestId } = render(<Bar clipped={clipped} />);
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  // 200 wide, 30 (clipped: 2) for the squeezed item, the label item's other content 0: the rest for the label.
  expect(getByTestId("bar").style.getPropertyValue("--toolbar-label-width")).toBe(expected);
});

it("gives a fixed-width label its width back, whatever its text needs", async () => {
  function Fixed() {
    const [bar, setBar] = useState<HTMLElement | null>(null);
    useToolbarLabelWidth(bar);
    return (
      <header ref={setBar} data-testid="bar">
        <span
          data-toolbar-label="fixed"
          ref={(el) => {
            el?.style.setProperty("--toolbar-label-max", "160px");
          }}
        >
          api
        </span>
      </header>
    );
  }
  let available = 100;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => available);
  // Squeezed to 40px, where the short name still fits: its scrollWidth says nothing about the 160px it wants.
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => 40);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => box(40) as DOMRect);
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() => [box(1)] as unknown as DOMRectList);
  const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  const first = render(<Fixed />);
  await frame();
  expect(first.getByTestId("bar").style.getPropertyValue("--toolbar-label-width")).toBe("100px");
  first.unmount();
  available = 300;
  const { getByTestId } = render(<Fixed />);
  await frame();
  expect(getByTestId("bar").style.getPropertyValue("--toolbar-label-width")).toBe("");
});

// Issue #11665: the run widget's label alternated between two caps every frame when capping it
// moved another item's measured width by a few pixels.
it("settles on the narrower cap when capping the label asks for the previous one back", async () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "HEADER" ? 200 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-toolbar-label") ? 300 : 0;
  });
  const cap = () => document.querySelector<HTMLElement>("header")?.style.getPropertyValue("--toolbar-label-width");
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    // With the label at 170px the other item measures 3px wider, which leaves the label 167px.
    if (this.dataset.item === "squeezed") return box(cap() === "170px" ? 33 : 30) as DOMRect;
    return box(this.dataset.item === "label" || this.hasAttribute("data-toolbar-label") ? 100 : 0) as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() => [box(1)] as unknown as DOMRectList);
  const { getByTestId } = render(<Bar clipped />);
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  const bar = getByTestId("bar");
  const caps = [cap()];
  for (let i = 0; i < 4; i++) {
    measureLabelWidth(bar);
    caps.push(cap());
  }
  expect(caps).toEqual(["170px", "167px", "167px", "167px", "167px"]);
});

describe("a bar that gives things up", () => {
  /** What stands in the bar beside the name, and the step at which each goes. */
  const parts = [
    { width: 60, goes: 2 },
    { width: 40, goes: 3 },
    { width: 100, goes: 6 },
  ];
  let wide = 0;
  const step = (bar: Element) => (bar.getAttribute("data-toolbar-fit") ?? "").split(" ").filter(Boolean).length;

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "HEADER" ? wide : 0;
    });
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-toolbar-label") ? 300 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const part = parts[Number(this.dataset.part)];
      if (part) return box(step(this.parentElement!) < part.goes ? part.width : 0) as DOMRect;
      return box(this.hasAttribute("data-toolbar-label") || this.dataset.item ? 100 : 0) as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() => [box(1)] as unknown as DOMRectList);
  });

  function Full() {
    const [bar, setBar] = useState<HTMLElement | null>(null);
    useToolbarLabelWidth(bar, true);
    return (
      <header ref={setBar} data-testid="bar" style={{ fontSize: "10px" }}>
        {parts.map(({ goes }, i) => (
          <div key={goes} data-part={i} />
        ))}
        <div data-item="label">
          <span data-toolbar-label="">Orders API</span>
        </div>
      </header>
    );
  }

  it("goes as far as the name needs, and no further", async () => {
    // 200 for all parts and 50, five em, for the name.
    const seen: number[] = [];
    for (const width of [600, 250, 249, 190, 189, 150, 149, 20]) {
      wide = width;
      const { getByTestId, unmount } = render(<Full />);
      // The first measurement waits for the first paint.
      // oxlint-disable-next-line no-await-in-loop
      await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      seen.push(step(getByTestId("bar")));
      unmount();
    }
    expect(seen).toEqual([0, 0, 2, 2, 3, 3, 6, 7]);
  });

  it("has one answer for a width, whichever width it had before", () => {
    wide = 600;
    const { getByTestId } = render(<Full />);
    const bar = getByTestId("bar");
    const at = (width: number) => {
      wide = width;
      measureLabelWidth(bar, true);
      return step(bar);
    };
    expect([189, 20, 189, 600, 189].map(at)).toEqual([3, 7, 3, 0, 3]);
    // Measuring again changes nothing.
    expect([at(189), at(189)]).toEqual([3, 3]);
  });

  it("gives nothing up where it was not asked to", () => {
    wide = 20;
    const { getByTestId } = render(<Bar />);
    expect(getByTestId("bar")).not.toHaveAttribute("data-toolbar-fit");
  });
});

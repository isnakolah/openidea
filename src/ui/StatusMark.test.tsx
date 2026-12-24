import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { hasIcon } from "./icons";
import { STATUS_ICONS, StatusMark, type StatusKind } from "./StatusMark";

const kinds = Object.keys(STATUS_ICONS) as StatusKind[];

it.each(kinds)("draws %s with a shape of its own, made for each size", (kind) => {
  expect(hasIcon(STATUS_ICONS[kind])).toBe(true);
  for (const size of [12, 14, 16] as const) {
    const { container, unmount } = render(<StatusMark kind={kind} label="State" size={size} />);
    const svg = container.querySelector("svg")!;
    // Not another size's drawing scaled: its lines would fall between the pixels. The hourglass is the general icon.
    if (kind !== "waiting") expect(svg.getAttribute("viewBox")).toBe(`0 0 ${size} ${size}`);
    expect(svg.innerHTML).toContain("currentColor");
    expect(svg.innerHTML).not.toMatch(/dasharray/);
    unmount();
  }
});

it("has no two states with one shape", () => {
  const drawn = kinds.map((kind) => {
    const { container, unmount } = render(<StatusMark kind={kind} />);
    const shape = container.querySelector("svg")!.innerHTML;
    unmount();
    return shape;
  });
  expect(new Set(drawn).size).toBe(kinds.length);
});

it("never draws a state as a dashed border, which breaks to pieces at this size", () => {
  expect(readFileSync("src/ui/StatusMark.module.css", "utf8")).not.toMatch(/dashed|dotted/);
});

it("takes the row's foreground where the row is selected", () => {
  const css = readFileSync("src/ui/StatusMark.module.css", "utf8");
  expect(css).toMatch(/\[aria-selected="true"\] \.mark \{[^}]*--status: var\(--status-on-selected\)/);
});

describe("its words", () => {
  it("stand beside the mark, and are the tooltip", () => {
    render(<StatusMark kind="done" label="Done" />);
    const mark = screen.getByText("Done").closest<HTMLElement>("[data-status]")!;
    expect(mark.dataset).toMatchObject({ status: "done", tooltip: "Done" });
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("are the name of a mark that stands alone", () => {
    render(<StatusMark kind="review" label="In review" iconOnly />);
    expect(screen.getByRole("img", { name: "In review" }).dataset.tooltip).toBe("In review");
    expect(screen.queryByText("In review")).toBeNull();
  });

  it("leave the tooltip to the control around it", () => {
    const { container } = render(<StatusMark kind="todo" label="To Do" tip={null} />);
    expect(container.querySelector("[data-tooltip]")).toBeNull();
  });
});

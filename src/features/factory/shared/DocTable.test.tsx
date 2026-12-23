import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeClipboardText } from "@/platform/clipboard";
import { provideNotificationService } from "@/workbench/contributions";
import { DocTable } from "./DocTable";
import { resetColumnWidths } from "./tableColumns";

vi.mock("@/platform/clipboard", async (original) => ({
  ...(await original<typeof import("@/platform/clipboard")>()),
  writeClipboardText: vi.fn(() => Promise.resolve()),
}));

const HEAD = ["Shop", "Late orders", "What the guest saw"];
const ROWS = [
  ["Trattoria Nove", "3", "Order accepted, then a refund email"],
  ["Bar Lumen", "5", "A closed door"],
];
const notify = vi.fn();
const copied = vi.mocked(writeClipboardText);

const show = (over: Partial<Parameters<typeof DocTable>[0]> = {}) =>
  render(<DocTable id="t" caption="Orders after closing" head={HEAD} rows={ROWS} plain={[HEAD, ...ROWS]} {...over} />);

const edge = (name: string, inside: HTMLElement = document.body) =>
  within(inside).getByRole("separator", { name: `Width of ${name}` });
const widths = (inside: HTMLElement) => [...inside.querySelectorAll("col")].map((c) => c.style.width);
const inline = () => screen.getByRole("region", { name: "Orders after closing" });
const dialog = () => screen.getByRole("dialog", { name: "Orders after closing" });
const expand = () => screen.getByRole("button", { name: "Expand the Table" });

beforeEach(() => {
  notify.mockReset();
  copied.mockReset();
  copied.mockResolvedValue(undefined);
  provideNotificationService({ notify });
  // Every column is 100 wide until an edge is moved.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
});
afterEach(() => {
  vi.restoreAllMocks();
  act(() => {
    resetColumnWidths("t");
    resetColumnWidths("t:wide");
  });
});

describe("a table in a text", () => {
  it("has its name over it, its head, and an edge for each column", () => {
    const { container } = show();
    expect(container).toHaveTextContent("Orders after closing");
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
    expect(screen.getAllByRole("separator").map((s) => s.getAttribute("aria-label"))).toEqual(
      HEAD.map((h) => `Width of ${h}`),
    );
    expect(edge("Shop")).toHaveAttribute("data-tooltip", "Drag to resize. Arrow keys work too");
    expect(widths(inline())).toEqual([]);
  });

  it("without a head has none, and names its columns by their place", () => {
    show({ head: null, plain: ROWS });
    expect(screen.queryAllByRole("columnheader")).toEqual([]);
    expect(screen.getAllByRole("row")).toHaveLength(2);
    fireEvent.keyDown(edge("Column 2"), { key: "ArrowRight" });
    expect(widths(inline())).toEqual(["100px", "116px", "100px", ""]);
    fireEvent.click(expand());
    expect(within(dialog()).getByText("2 rows")).toBeInTheDocument();
  });

  it("pins every column with the first arrow key and moves only its own", () => {
    show();
    fireEvent.keyDown(edge("Late orders"), { key: "ArrowRight" });
    expect(widths(inline())).toEqual(["100px", "116px", "100px", ""]);
    fireEvent.keyDown(edge("Late orders"), { key: "ArrowLeft" });
    fireEvent.keyDown(edge("Shop"), { key: "ArrowLeft" });
    expect(widths(inline())).toEqual(["84px", "100px", "100px", ""]);
    expect(edge("Shop")).toHaveAttribute("aria-valuenow", "84");
  });

  it("makes no column narrower than the least", () => {
    show();
    for (let i = 0; i < 6; i++) fireEvent.keyDown(edge("Shop"), { key: "ArrowLeft" });
    expect(widths(inline())[0]).toBe("56px");
  });

  it("follows the mouse, with the cursor of the drag over the whole window", () => {
    show();
    const cursor = () => document.querySelector("[data-drag-cursor-surface]")?.getAttribute("data-drag-cursor-surface");
    fireEvent.mouseDown(edge("Shop"), { button: 0, buttons: 1, clientX: 200 });
    expect(cursor()).toBe("col-resize");
    fireEvent.mouseMove(window, { buttons: 1, clientX: 245 });
    expect(widths(inline())).toEqual(["145px", "100px", "100px", ""]);
    fireEvent.mouseUp(window, { clientX: 245 });
    expect(cursor()).toBeUndefined();
    fireEvent.mouseMove(window, { buttons: 1, clientX: 400 });
    expect(widths(inline())[0]).toBe("145px");
  });

  it("keeps its widths when it is drawn again", () => {
    const { unmount } = show();
    fireEvent.keyDown(edge("Shop"), { key: "ArrowRight" });
    unmount();
    show();
    expect(widths(inline())[0]).toBe("116px");
  });
});

describe("a table as wide as the window", () => {
  it("has widths of its own, which can be reset", () => {
    show();
    fireEvent.keyDown(edge("Shop"), { key: "ArrowRight" });
    fireEvent.click(expand());
    expect(within(dialog()).getByRole("heading", { name: "Orders after closing" })).toBeInTheDocument();
    expect(within(dialog()).queryByRole("button", { name: "Expand the Table" })).toBeNull();
    expect(within(dialog()).queryByRole("button", { name: "Reset Widths" })).toBeNull();
    expect(widths(dialog())).toEqual([]);

    fireEvent.keyDown(edge("Late orders", dialog()), { key: "ArrowRight" });
    expect(widths(dialog())).toEqual(["100px", "116px", "100px"]);
    const reset = within(dialog()).getByRole("button", { name: "Reset Widths" });
    reset.focus();
    fireEvent.click(reset);
    expect(widths(dialog())).toEqual([]);
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(widths(inline())[0]).toBe("116px");
  });

  it("copies itself as text with tabs and says so", async () => {
    show();
    fireEvent.click(expand());
    fireEvent.click(within(dialog()).getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ level: "info" })));
    expect(copied).toHaveBeenCalledWith(
      "Shop\tLate orders\tWhat the guest saw\n" +
        "Trattoria Nove\t3\tOrder accepted, then a refund email\n" +
        "Bar Lumen\t5\tA closed door",
    );
  });

  it("says when it could not be copied", async () => {
    copied.mockRejectedValue(new Error("No clipboard"));
    show();
    fireEvent.click(expand());
    fireEvent.click(within(dialog()).getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error" })));
  });

  it.each(["Escape", "Close"])("gives the focus back to its button on %s", (way) => {
    show();
    fireEvent.click(expand());
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    if (way === "Escape") fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    else fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(expand());
  });
});

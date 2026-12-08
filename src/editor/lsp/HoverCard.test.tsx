import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, within } from "@testing-library/react";
import type { DocEntry } from "./popupStore";

vi.mock("@/workbench/contributions", async (orig) => {
  const actual = await orig<typeof import("@/workbench/contributions")>();
  return {
    ...actual,
    editorService: () => ({ openFile: vi.fn() }),
    maybeEditorService: () => ({ openFile: vi.fn() }),
    toolWindowService: () => ({ show: vi.fn(), hide: vi.fn(), toggle: vi.fn(), isVisible: () => false }),
  };
});

const { mountHoverCard } = await import("./HoverCard");
const { hoverDoc } = await import("./docs");

const record: DocEntry = {
  markup: {
    kind: "markdown",
    value: [
      "```csharp",
      "internal sealed record App.Features.Users.CreateUser(string? Email, string? FirstName)",
      "```",
      "---",
      "Everything CreateUser can return is declared on its handler.",
    ].join("\n"),
  },
  language: "csharp",
};

function sources(over: Partial<Parameters<typeof mountHoverCard>[3]> = {}) {
  return {
    usages: vi.fn(async () => 6 as number | null),
    history: vi.fn(async () => [{ commit: "abcdef1234", summary: "Add CreateUser", author: "Ada", timeMs: 0 }]),
    openUsages: vi.fn(),
    ...over,
  };
}

const kindChip = (el: HTMLElement) => el.querySelector("[class*='kind']")?.textContent;

const mounted: Array<() => void> = [];
async function mount(entry: DocEntry, style: "standard" | "minimal", src = sources()) {
  const el = document.body.appendChild(document.createElement("div"));
  await act(async () => void mounted.push(mountHoverCard(el, hoverDoc(entry, vi.fn()), style, src)));
  return { el, src };
}

afterEach(async () => {
  await act(async () => mounted.splice(0).forEach((unmount) => unmount()));
  document.body.replaceChildren();
});

describe("hover card", () => {
  it("Standard: kind, container, signature, tabs and the usage count", async () => {
    const { el, src } = await mount(record, "standard");
    expect(kindChip(el)).toBe("record");
    expect(el.textContent).toContain("App");
    expect(el.textContent).toContain("Users");
    expect(el.textContent).toContain("CreateUser(string? Email");
    const tabs = within(el)
      .getAllByRole("tab")
      .map((t) => t.textContent);
    expect(tabs).toEqual(["Overview", "Parameters", "History"]);
    expect(within(el).getByRole("tabpanel").textContent).toContain("Everything CreateUser can return");
    const count = await within(el).findByRole("button", { name: "6 usages" });
    fireEvent.click(count);
    expect(src.openUsages).toHaveBeenCalledOnce();
  });

  it("blames the declaration only when History is opened", async () => {
    const { el, src } = await mount(record, "standard");
    expect(src.history).not.toHaveBeenCalled();
    fireEvent.click(within(el).getByRole("tab", { name: "History" }));
    expect(await within(el).findByText("Add CreateUser")).toBeInTheDocument();
    expect(el.textContent).toContain("abcdef1");
    expect(src.history).toHaveBeenCalledOnce();
  });

  it("lists parameters with their types", async () => {
    const { el } = await mount(record, "standard");
    fireEvent.click(within(el).getByRole("tab", { name: "Parameters" }));
    const panel = within(el).getByRole("tabpanel");
    expect(panel.textContent).toContain("Email");
    expect(panel.textContent).toContain("string?");
    expect(panel.textContent).toContain("FirstName");
  });

  it("moves between tabs with the arrow keys", async () => {
    const { el } = await mount(record, "standard");
    fireEvent.keyDown(within(el).getByRole("tab", { name: "Overview" }), { key: "ArrowRight" });
    expect(within(el).getByRole("tab", { name: "Parameters" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(within(el).getByRole("tab", { name: "Parameters" }), { key: "ArrowLeft" });
    expect(within(el).getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  });

  it("Minimal: no tabs and no documentation, still the kind and the usage count", async () => {
    const { el } = await mount(record, "minimal");
    expect(within(el).queryByRole("tablist")).toBeNull();
    expect(el.textContent).not.toContain("Everything CreateUser can return");
    expect(kindChip(el)).toBe("record");
    expect(await within(el).findByRole("button", { name: "6 usages" })).toBeInTheDocument();
  });

  it("hides the count when the server can't tell", async () => {
    const { el } = await mount(record, "standard", sources({ usages: vi.fn(async () => null) }));
    await act(async () => {});
    expect(within(el).queryByRole("button", { name: /usages?/ })).toBeNull();
    expect(el.textContent).not.toContain("Loading…");
  });

  it("falls back to the documentation view for a hover without a signature", async () => {
    const plain: DocEntry = { markup: { kind: "markdown", value: "Just prose." }, language: null };
    const { el } = await mount(plain, "standard");
    expect(within(el).queryByRole("tablist")).toBeNull();
    expect(el.querySelector("[data-lsp-doc]")?.textContent).toContain("Just prose.");
    expect(kindChip(el)).toBeUndefined();
  });
});

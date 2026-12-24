import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, within } from "@testing-library/react";
import type { DocEntry } from "./popupStore";

const openUrl = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/platform/openUrl", () => ({ openExternalUrl: openUrl }));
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
type Input = Parameters<typeof mountHoverCard>[1];
const { hoverDoc } = await import("./docs");
const clipboard = await import("@/platform/clipboard");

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

function sources(over: Partial<NonNullable<Input["sources"]>> = {}) {
  return {
    usages: vi.fn(async () => 6 as number | null),
    history: vi.fn(async () => [{ commit: "abcdef1234", summary: "Add CreateUser", author: "Ada", timeMs: 0 }]),
    openUsages: vi.fn(),
    pin: vi.fn(),
    ...over,
  };
}

const CS0029 = {
  severity: "error" as const,
  message:
    "Cannot implicitly convert type 'VerticalSlice.Kernel.Errors<VerticalSlice.Api.Duplicate>?' to 'VerticalSlice.Kernel.Outcome<VerticalSlice.Api.TodoViewModel, VerticalSlice.Api.Duplicate>'",
  source: "roslyn-language-server",
  code: "CS0029",
  contributed: false,
};

const mounted: Array<() => void> = [];
async function mount(over: Partial<Input> = {}) {
  const el = document.body.appendChild(document.createElement("div"));
  const input: Input = {
    doc: hoverDoc(record, vi.fn()),
    problems: [],
    symbol: "CreateUser",
    language: "csharp",
    style: "standard",
    sources: sources(),
    actions: null,
    showSource: true,
    ...over,
  };
  await act(async () => void mounted.push(mountHoverCard(el, input)));
  return { el, input };
}

afterEach(async () => {
  await act(async () => mounted.splice(0).forEach((unmount) => unmount()));
  document.body.replaceChildren();
});

describe("master hover card", () => {
  it("shows header, signature, documentation, meta and footer in order", async () => {
    const { el, input } = await mount();
    const card = within(el).getByRole("dialog", { name: "CreateUser documentation" });
    expect(card.querySelector("[class*='kind']")?.textContent).toBe("R");
    expect(card.textContent).toContain("Users");
    expect(card.textContent).toContain("CreateUser(string? Email");
    expect(card.textContent).toContain("Everything CreateUser can return");
    // Undocumented parameters are in the signature already: no Parameters row.
    expect(within(card).queryByText("Parameters")).toBeNull();
    expect(await within(card).findByText("Add CreateUser")).toBeInTheDocument();
    fireEvent.click(await within(card).findByRole("button", { name: "6 usages" }));
    expect(input.sources!.openUsages).toHaveBeenCalledOnce();
    fireEvent.click(within(card).getByRole("button", { name: "Pin" }));
    expect(input.sources!.pin).toHaveBeenCalledOnce();
  });

  it("shows a Roslyn method without its tags, its sections as meta rows", async () => {
    const method: DocEntry = {
      markup: {
        kind: "markdown",
        value: [
          "```csharp",
          "(awaitable, extension) Task IDistributedCache.SetStringAsync(string key, string value, DistributedCacheEntryOptions options, [CancellationToken token = default]) (+ 1 overload)",
          "```",
          "Asynchronously sets a string in the specified cache with the specified key.",
          "",
          "Returns:  ",
          "&nbsp;&nbsp;A task that represents the asynchronous set operation.",
          "",
          "Exceptions:  ",
          "&nbsp;&nbsp;ArgumentNullException  ",
        ].join("\n"),
      },
      language: "csharp",
    };
    const { el } = await mount({ doc: hoverDoc(method, vi.fn()), symbol: "SetStringAsync" });
    const card = within(el).getByRole("dialog");
    expect(card.querySelector("[class*='kind']")?.textContent).toBe("m");
    expect(card.textContent).toContain("IDistributedCache");
    expect(card.textContent).toContain("+1 overload");
    expect(card.textContent).not.toContain("awaitable");
    expect(card.textContent).not.toContain("IDistributedCache.SetStringAsync");
    expect(card.textContent).toContain("Task SetStringAsync(");
    expect(within(card).getByText("Returns").nextElementSibling?.textContent).toBe(
      "A task that represents the asynchronous set operation.",
    );
    expect(within(card).getByText("Throws").nextElementSibling?.textContent).toBe("ArgumentNullException");
    expect(within(card).queryByText("Parameters")).toBeNull();
    expect(card.querySelector("[class*='docs']")?.textContent).not.toContain("Returns:");
  });

  it("lays out a type mismatch as From and To, short names first, and links its rule", async () => {
    const { el } = await mount({ doc: null, sources: null, problems: [CS0029], symbol: "saveError" });
    const card = within(el).getByRole("dialog", { name: "saveError problem" });
    expect(card.textContent).toContain("Cannot implicitly convert type");
    expect(within(card).getByText("From")).toBeInTheDocument();
    expect(within(card).getByText("To")).toBeInTheDocument();
    expect(card.textContent).toContain("Errors<Duplicate>?");
    expect(card.textContent).not.toContain("VerticalSlice.Kernel.Errors");
    // The argument From lacks is marked.
    expect(card.querySelector("[class*='miss']")?.textContent).toBe("TodoViewModel");
    fireEvent.click(within(card).getByRole("button", { name: "Full names" }));
    expect(card.textContent).toContain("VerticalSlice.Kernel.Errors");
    fireEvent.click(within(card).getByRole("button", { name: /CS0029/ }));
    expect(openUrl).toHaveBeenCalledWith("https://learn.microsoft.com/dotnet/csharp/misc/cs0029");
  });

  it("shows and copies the entry's import statement under its signature", async () => {
    const copy = vi.spyOn(clipboard, "writeClipboardText").mockResolvedValue();
    const entry = { ...record, importStatement: vi.fn(async () => "from shop.pricing import total") };
    const { el } = await mount({ doc: hoverDoc(entry, vi.fn()) });
    const card = within(el).getByRole("dialog", { name: "CreateUser documentation" });
    expect(card.textContent).toContain("from shop.pricing import total");
    fireEvent.click(within(card).getByRole("button", { name: "Copy Import Statement" }));
    expect(copy).toHaveBeenCalledWith("from shop.pricing import total");
  });

  it("offers the server's quick fix as the primary action, with More actions", async () => {
    const apply = vi.fn();
    const more = vi.fn();
    const { el } = await mount({
      doc: null,
      sources: null,
      problems: [{ ...CS0029, message: "The variable 'x' is assigned but its value is never used", code: "CS0219" }],
      actions: { quickFix: async () => ({ title: "Remove unused variable", apply }), moreActions: more },
    });
    fireEvent.click(await within(el).findByRole("button", { name: /Remove unused variable/ }));
    expect(apply).toHaveBeenCalledOnce();
    fireEvent.click(within(el).getByRole("button", { name: /More actions/ }));
    expect(more).toHaveBeenCalledOnce();
    expect(el.querySelector("code")?.textContent).toBe("x");
  });

  it("Minimal: no documentation or meta, still the kind and the usage count", async () => {
    const { el } = await mount({ style: "minimal" });
    expect(el.textContent).not.toContain("Everything CreateUser can return");
    expect(within(el).queryByText("Parameters")).toBeNull();
    expect(await within(el).findByRole("button", { name: "6 usages" })).toBeInTheDocument();
  });

  it("hides the count when the server can't tell", async () => {
    const { el } = await mount({ sources: sources({ usages: vi.fn(async () => null) }) });
    await act(async () => {});
    expect(within(el).queryByRole("button", { name: /usages?/ })).toBeNull();
  });

  it("falls back to the documentation view for documentation without a signature", async () => {
    const plain: DocEntry = { markup: { kind: "markdown", value: "Just prose." }, language: null };
    const { el } = await mount({ doc: hoverDoc(plain, vi.fn()) });
    expect(el.querySelector("[data-lsp-doc]")?.textContent).toContain("Just prose.");
    expect(within(el).queryByRole("dialog")).toBeNull();
  });

  it("sizes its text one point under the editor font", async () => {
    const { el } = await mount();
    const card = within(el).getByRole("dialog") as HTMLElement;
    expect(card.style.getPropertyValue("--hc-text")).toBe("12px");
    expect(card.style.getPropertyValue("--hc-label")).toBe("11px");
  });
});

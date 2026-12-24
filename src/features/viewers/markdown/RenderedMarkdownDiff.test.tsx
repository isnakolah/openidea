import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DiffEditor } from "@/features/vcs/DiffEditor";
import { useContextMenuStore, type MenuItem } from "@/ui";
import { diffInput } from "@/features/vcs/diffInput";
import { registerDiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import { renderedMarkdownDiff } from "./RenderedMarkdownDiff";
import { Text } from "@codemirror/state";

let off: () => void;
beforeEach(() => {
  localStorage.clear();
  off = registerDiffViewerProvider({ id: "test.renderedMarkdownDiff", create: renderedMarkdownDiff });
});
afterEach(() => {
  cleanup();
  off();
});

const request = (path: string) =>
  diffInput({
    path,
    left: { type: "text", text: "# Title\n\nOld line.\n", label: "Before" },
    right: { type: "text", text: "# Title\n\nNew line.\n", label: "After" },
  });

describe("rendered Markdown diff", () => {
  it("opens on the rendered document with its changes marked, and toggles to the text diff", async () => {
    const { container } = render(<DiffEditor input={request("/p/README.md")} />);
    const doc = await screen.findByRole("document", { name: "Rendered Markdown diff" });
    await waitFor(() => expect(doc.querySelector('[data-change="added"]')?.textContent?.trim()).toBe("New line."));
    expect(doc.querySelector('[data-change="removed"]')?.textContent?.trim()).toBe("Old line.");
    expect(doc.querySelector("h1")?.textContent).toBe("Title");
    const toggle = screen.getByRole("button", { name: /Show Rendered Markdown/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.queryByRole("document", { name: "Rendered Markdown diff" })).toBeNull();
    expect(container.querySelector<HTMLElement>("[role=region]")?.hidden).toBe(false);
    cleanup();
    // The choice is kept for Markdown files.
    render(<DiffEditor input={request("/p/other.md")} />);
    await screen.findByRole("button", { name: /Show Rendered Markdown/ });
    expect(screen.queryByRole("document", { name: "Rendered Markdown diff" })).toBeNull();
  });

  it("shows the document without change colours under Do not highlight", () => {
    const left = "# Title\n\nOld line.\n";
    const right = "# Title\n\nNew line.\n";
    const data = { path: "/p/README.md", left: { type: "text", text: left }, right: { type: "text", text: right } };
    const Body = renderedMarkdownDiff(data as never)!.Body!;
    const host = {
      doc: (side: string) => Text.of((side === "left" ? left : right).split("\n")),
      changes: () => [{ left: [2, 3], right: [2, 3] }],
    } as never;
    const { container, rerender } = render(<Body host={host} highlight="words" />);
    const doc = container.querySelector('[role="document"]')!;
    const added = doc.querySelector('[data-change="added"]')!;
    expect(added.className).not.toBe("");
    rerender(<Body host={host} highlight="none" />);
    expect(doc.className).toMatch(/plain/);
  });

  describe("a long document with two changes", () => {
    const paragraphs = (name: string) => Array.from({ length: 10 }, (_, i) => `${name} ${i}.`);
    const text = (first: string, second: string) =>
      `${[...paragraphs("Top"), first, ...paragraphs("Middle"), second, ...paragraphs("End")].join("\n\n")}\n`;
    const open = async () => {
      render(
        <DiffEditor
          input={diffInput({
            path: "/p/README.md",
            left: { type: "text", text: text("Old one.", "Old two."), label: "Before" },
            right: { type: "text", text: text("New one.", "New two."), label: "After" },
          })}
        />,
      );
      const doc = await screen.findByRole("document", { name: "Rendered Markdown diff" });
      await waitFor(() => expect(doc.querySelectorAll('[data-change="added"]')).toHaveLength(2));
      const count = () => screen.getByRole("toolbar", { name: "Diff" }).textContent;
      await waitFor(() => expect(count()).toContain("1 of 2 differences"));
      return { doc, count, folds: () => [...doc.querySelectorAll<HTMLDetailsElement>("details")] };
    };

    it("folds what is unchanged while Collapse Unchanged Fragments is on", async () => {
      const { doc, folds } = await open();
      expect(folds().map((f) => [f.open, f.querySelector("summary")!.textContent])).toEqual([
        [false, "18 unchanged lines"],
        [false, "16 unchanged lines"],
        [false, "18 unchanged lines"],
      ]);
      expect(within(doc).getByText("Top 9.").closest("details")).toBeNull();
      expect(within(doc).getByText("Top 8.").closest("details")).toBe(folds()[0]);
      fireEvent.click(folds()[0]!.querySelector("summary")!);
      await waitFor(() => expect(folds()[0]!.open).toBe(true));

      // What was opened stays open after a look at the text, and folds again with the button.
      const rendered = screen.getByRole("button", { name: "Show Rendered Markdown" });
      fireEvent.click(rendered);
      fireEvent.click(rendered);
      await waitFor(() => expect(document.querySelectorAll("details[open]")).toHaveLength(1));
      const collapse = screen.getByRole("button", { name: "Collapse Unchanged Fragments" });
      fireEvent.click(collapse);
      await waitFor(() => expect(document.querySelectorAll("details")).toHaveLength(0));
      fireEvent.click(collapse);
      await waitFor(() => expect(document.querySelectorAll("details:not([open])")).toHaveLength(3));
      expect(doc.isConnected).toBe(false);
    });

    it("counts and marks the difference that the buttons and clicks go to", async () => {
      const { doc, count } = await open();
      const current = () => [...doc.querySelectorAll("[data-current]")].map((e) => e.textContent!.trim());
      expect(current()).toEqual(["Old one.", "New one."]);
      fireEvent.click(screen.getByRole("button", { name: "Next Difference" }));
      await waitFor(() => expect(count()).toContain("2 of 2 differences"));
      expect(current()).toEqual(["Old two.", "New two."]);
      expect(document.activeElement).toBe(doc);
      fireEvent.click(within(doc).getByText("Old one."));
      await waitFor(() => expect(count()).toContain("1 of 2 differences"));
      fireEvent.click(within(doc).getByText("Middle 9."));
      await waitFor(() => expect(count()).not.toContain("1 of 2"));
      expect(count()).toContain("2 differences");
    });

    /** The Highlighting Differences option Diff Options shows as chosen. */
    const highlighting = () => {
      fireEvent.click(screen.getByRole("button", { name: /^Diff Options/ }));
      const items = useContextMenuStore.getState().menu!.items as Extract<MenuItem, { id?: string }>[];
      useContextMenuStore.setState({ menu: null });
      return items.find((i) => i.id?.startsWith("highlight-") && i.checked)?.label;
    };

    it("offers only the options that the document follows", async () => {
      await open();
      const split = screen.getByRole<HTMLButtonElement>("button", { name: /^Side-by-side Viewer/ });
      const unified = screen.getByRole<HTMLButtonElement>("button", { name: /^Unified Viewer/ });
      expect([split, unified].map((b) => [b.disabled, b.getAttribute("aria-pressed")])).toEqual([
        [true, "false"],
        [true, "false"],
      ]);
      expect(split.getAttribute("aria-label")).toContain("turn off the rendered view first");
      expect(screen.queryByRole("button", { name: "Synchronize Scrolling" })).toBeNull();
      // Words are the default; the document marks whole lines.
      expect(highlighting()).toBe("Lines");
      fireEvent.click(screen.getByRole("button", { name: "Show Rendered Markdown" }));
      expect(split.disabled).toBe(false);
      expect(split.getAttribute("aria-pressed")).toBe("true");
      expect(highlighting()).toBe("Words");
    });
  });

  it("leaves other files' diffs alone", async () => {
    render(<DiffEditor input={request("/p/a.ts")} />);
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(screen.queryByRole("button", { name: /Show Rendered Markdown/ })).toBeNull();
  });
});

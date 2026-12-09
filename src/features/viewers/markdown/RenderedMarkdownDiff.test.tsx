import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DiffEditor } from "@/features/vcs/DiffEditor";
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
    const host = { doc: (side: string) => Text.of((side === "left" ? left : right).split("\n")) } as never;
    const { container, rerender } = render(<Body host={host} highlight="words" />);
    const doc = container.querySelector('[role="document"]')!;
    const added = doc.querySelector('[data-change="added"]')!;
    expect(added.className).not.toBe("");
    rerender(<Body host={host} highlight="none" />);
    expect(doc.className).toMatch(/plain/);
  });

  it("leaves other files' diffs alone", async () => {
    render(<DiffEditor input={request("/p/a.ts")} />);
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(screen.queryByRole("button", { name: /Show Rendered Markdown/ })).toBeNull();
  });
});

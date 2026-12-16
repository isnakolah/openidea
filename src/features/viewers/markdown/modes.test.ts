import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useProject } from "@/platform/project";
import { pinMarkdownMode, releaseMarkdownMode, resolveMarkdownMode, setMarkdownMode, useMarkdownModes } from "./modes";

const PATH = "/p/PLAN.md";

function fixedDefault(mode: "editor" | "split" | "live" | "preview") {
  useProject.setState({ settings: { languages: { markdown: { defaultViewMode: mode } } } as never });
}

const shown = (tabId: string, path = PATH, defaultViewMode: "remember" | "editor" = "editor") =>
  resolveMarkdownMode(useMarkdownModes.getState(), tabId, defaultViewMode, path);

describe("an initial Markdown mode (an agent's document)", () => {
  beforeEach(() => {
    localStorage.clear();
    useMarkdownModes.setState({ byTab: {}, fallback: "split" });
  });

  afterEach(() => {
    localStorage.clear();
    useProject.setState({ settings: null });
  });

  it("opens in that mode even when Default view mode is fixed, and the user can still switch", () => {
    fixedDefault("editor");
    pinMarkdownMode("t1", PATH, "preview");
    expect(shown("t1")).toBe("preview");
    setMarkdownMode("t1", "split");
    expect(shown("t1")).toBe("split");
  });

  it("opens again in that mode after the tab is closed under a fixed default", () => {
    fixedDefault("editor");
    pinMarkdownMode("t1", PATH, "preview");
    setMarkdownMode("t1", "split");
    releaseMarkdownMode("t1");
    pinMarkdownMode("t1", PATH, "preview");
    expect(shown("t1")).toBe("preview");
  });

  it("does not replace a mode the tab already has", () => {
    pinMarkdownMode("t1", PATH);
    setMarkdownMode("t1", "editor");
    pinMarkdownMode("t1", PATH, "preview");
    expect(shown("t1", PATH, "remember")).toBe("editor");
  });

  it("is clamped for MDX like any other mode", () => {
    pinMarkdownMode("t1", "/p/page.mdx", "live");
    expect(useMarkdownModes.getState().byTab.t1).toBe("split");
  });

  it("leaves a tab without one to Default view mode", () => {
    fixedDefault("editor");
    pinMarkdownMode("t1", PATH);
    expect(shown("t1")).toBe("editor");
  });
});

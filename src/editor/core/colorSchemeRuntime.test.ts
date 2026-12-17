import { afterEach, describe, expect, it, vi } from "vitest";
import { schemeInputsKey, storedSchemeCss } from "./colorSchemeRuntime";
import { useProject } from "@/platform/project";

const STORED = "openidea.schemeCss";

describe("the stored scheme stylesheet", () => {
  afterEach(() => {
    localStorage.removeItem(STORED);
    document.documentElement.removeAttribute("data-theme");
  });

  it("builds once, then a window with the same inputs takes the stored one", () => {
    const build = vi.fn(() => ":root { --syn-keyword: red !important; }");
    expect(storedSchemeCss("k", build)).toBe(":root { --syn-keyword: red !important; }");
    const next = vi.fn(() => "other");
    expect(storedSchemeCss("k", next)).toBe(":root { --syn-keyword: red !important; }");
    expect(build).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });

  it("builds again for other inputs, and from unreadable storage", () => {
    storedSchemeCss("k", () => "first");
    expect(storedSchemeCss("other", () => "second")).toBe("second");
    localStorage.setItem(STORED, "{not json");
    expect(storedSchemeCss("other", () => "third")).toBe("third");
  });

  it("has another key when the theme or the chosen scheme changes", () => {
    const root = document.documentElement;
    root.setAttribute("data-theme", "light");
    const light = schemeInputsKey(root);
    root.setAttribute("data-theme", "dark");
    const dark = schemeInputsKey(root);
    expect(dark).not.toBe(light);
    const settings = useProject.getState().settings;
    useProject.setState({
      settings: { ...settings, editor: { ...settings?.editor, colorScheme: "darcula" } } as typeof settings,
    });
    try {
      expect(schemeInputsKey(root)).not.toBe(dark);
    } finally {
      useProject.setState({ settings });
    }
  });
});

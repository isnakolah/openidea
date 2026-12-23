import { afterEach, expect, it, vi } from "vitest";

vi.mock("./mermaidFrame.ts?worker&url", () => ({ default: "/mermaidFrame.js" }));

import { loadMermaidRealm } from "./mermaidRealm";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("measures in a frame that never counts as shown over the page", () => {
  vi.stubGlobal("CSSFontFaceRule", class {});
  Object.defineProperty(document, "fonts", { value: [], configurable: true });
  // Its script never loads here.
  loadMermaidRealm().catch(() => {});
  const frame = document.body.querySelector("iframe")!;
  expect(getComputedStyle(frame).visibility).toBe("hidden");
  expect(frame.style.width).toBe("1600px");
});

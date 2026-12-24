import { afterEach, describe, expect, it } from "vitest";
import { storeSession, type SessionLayout } from "@/editor/core/model/session";
import { filesLeftOpen } from "./leftOff";

const store = (layout: SessionLayout, activePane = 0) =>
  storeSession("/w/orders", { version: 1, layout, activePane, files: {} });
const pane = (active: number, ...paths: string[]): SessionLayout => ({
  kind: "pane",
  active,
  tabs: paths.map((path) => ({ path })),
});

describe("filesLeftOpen", () => {
  afterEach(() => localStorage.clear());

  it("names the active file first, then the tabs in order, each once", () => {
    store(pane(1, "/w/orders/a.ts", "/w/orders/b.ts", "/w/orders/c.ts"));
    expect(filesLeftOpen("/w/orders")).toEqual(["/w/orders/b.ts", "/w/orders/a.ts", "/w/orders/c.ts"]);
  });

  it("starts with the active pane of a split and leaves library sources out", () => {
    const right: SessionLayout = {
      kind: "pane",
      active: 0,
      tabs: [{ path: "/w/orders/c.ts" }, { path: "/sdk/List.java", library: true }],
    };
    store({ kind: "split", dir: "row", children: [pane(0, "/w/orders/a.ts", "/w/orders/c.ts"), right] }, 1);
    expect(filesLeftOpen("/w/orders")).toEqual(["/w/orders/c.ts", "/w/orders/a.ts"]);
  });

  it("is empty for a project that was never open here", () => {
    expect(filesLeftOpen("/w/other")).toEqual([]);
  });
});

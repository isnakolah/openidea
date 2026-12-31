import { describe, expect, it } from "vitest";
import { closeTab, withShown } from "./openTabs";

const all = () => true;

describe("open conversation tabs", () => {
  it("adds a newly shown conversation at the end and keeps the order of the rest", () => {
    expect(withShown([], "a", all)).toEqual(["a"]);
    expect(withShown(["a", "b"], "c", all)).toEqual(["a", "b", "c"]);
    expect(withShown(["a", "b"], "a", all)).toEqual(["a", "b"]);
    expect(withShown(["a"], null, all)).toEqual(["a"]);
  });

  it("drops conversations whose row is gone, but never the one shown", () => {
    const listed = (key: string) => key !== "b" && key !== "c";
    expect(withShown(["a", "b", "c"], "c", listed)).toEqual(["a", "c"]);
  });

  it("shows the tab to the right of a closed shown tab, or the one before it at the end", () => {
    expect(closeTab(["a", "b", "c"], "b", "b")).toEqual({ tabs: ["a", "c"], next: "c" });
    expect(closeTab(["a", "b", "c"], "c", "c")).toEqual({ tabs: ["a", "b"], next: "b" });
  });

  it("leaves the shown conversation alone when another tab closes", () => {
    expect(closeTab(["a", "b", "c"], "a", "b")).toEqual({ tabs: ["b", "c"], next: null });
  });
});

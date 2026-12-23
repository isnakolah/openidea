import { describe, expect, it } from "vitest";
import type { IdeNotification } from "./notificationStore";
import { currentItem, isHidden, newsItems, placeLabel, stepKey, stillReported } from "./newsModel";

let next = 0;
function n(partial: Partial<IdeNotification>): IdeNotification {
  return {
    id: ++next,
    level: "info",
    title: "t",
    time: 0,
    read: false,
    balloon: true,
    sticky: false,
    group: "system",
    logged: true,
    ...partial,
  };
}

describe("status bar news", () => {
  it("lists the most severe first, newest first within a level, one item per problem", () => {
    const saved = n({ title: "Saved" });
    const build = n({
      level: "error",
      title: "Build failed",
      problems: [
        { path: "/a/Order.cs", line: 40, message: "first" },
        { path: "/a/Order.cs", line: 43, message: "second" },
      ],
    });
    const push = n({ level: "warning", title: "Push rejected" });
    const gone = n({ title: "Old", balloon: false });
    const items = newsItems([push, build, saved, gone], new Set());
    expect(items.map((i) => i.key)).toEqual([`${build.id}:0`, `${build.id}:1`, String(push.id), String(saved.id)]);
    expect(newsItems([build], new Set([`${build.id}:0`])).map((i) => i.problem?.message)).toEqual(["second"]);
  });

  it("steps around the list and lands on a neighbour when the shown item leaves", () => {
    const items = newsItems([n({ title: "a" }), n({ title: "b" }), n({ title: "c" })], new Set());
    expect(stepKey(items, items[2]!.key, 1)).toBe(items[0]!.key);
    expect(stepKey(items, items[0]!.key, -1)).toBe(items[2]!.key);
    expect(currentItem(items, { current: "gone", back: null, lastIndex: 1 })).toBe(items[1]);
    expect(currentItem(items.slice(0, 1), { current: "gone", back: null, lastIndex: 5 })).toBe(items[0]);
    expect(currentItem([], { current: null, back: null, lastIndex: 0 })).toBeNull();
    // One that came to the front gives its place back to the item it took it from.
    expect(currentItem(items, { current: "gone", back: items[2]!.key, lastIndex: 0 })).toBe(items[2]);
  });

  it("is hidden until something newer than the hide arrives", () => {
    const first = n({ title: "a" });
    const items = newsItems([first], new Set());
    expect(isHidden(items, null)).toBe(false);
    expect(isHidden(items, first.id)).toBe(true);
    const later = n({ title: "b" });
    expect(isHidden(newsItems([later, first], new Set()), first.id)).toBe(false);
  });

  it("matches a problem by its text and names its place 1-based", () => {
    const p = { path: "C:\\src\\Order.cs", line: 40, message: "'OrderStatus' has no  member 'Draft'" };
    expect(stillReported(p, [{ message: "'OrderStatus' has no member 'Draft'" }])).toBe(true);
    expect(stillReported(p, [{ message: "something else" }])).toBe(false);
    expect(placeLabel(p)).toBe("Order.cs:41");
  });
});

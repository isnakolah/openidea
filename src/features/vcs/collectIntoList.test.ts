import { describe, expect, it } from "vitest";
import type { ChangelistState } from "@/bindings";
import { collectIntoList } from "./changelists";

const base: ChangelistState = {
  lists: [
    { id: "default", name: "Changes", comment: "" },
    { id: "mine", name: "My work", comment: "" },
  ],
  active: "default",
  files: { "a.ts": "default", "b.ts": "mine" },
} as ChangelistState;

describe("collectIntoList", () => {
  it("makes the list once and moves the session's files into it", () => {
    const first = collectIntoList(base, "Fix the recompile check", ["a.ts", "c.ts"]);
    const list = first.state.lists.find((l) => l.id === first.id)!;
    expect(list.name).toBe("Fix the recompile check");
    expect(first.state.active).toBe("default");
    expect(first.state.files).toMatchObject({ "a.ts": first.id, "c.ts": first.id });
    const again = collectIntoList(first.state, "fix the recompile check", ["a.ts"]);
    expect(again.id).toBe(first.id);
    expect(again.state).toBe(first.state);
  });

  it("leaves files a person put in another list where they are", () => {
    const { state, id } = collectIntoList(base, "Session", ["b.ts", "a.ts"]);
    expect(state.files?.["b.ts"]).toBe("mine");
    expect(state.files?.["a.ts"]).toBe(id);
  });
});

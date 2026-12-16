import { expect, it } from "vitest";
import type { AgentChange, AgentEntry } from "@/bindings";
import { changeSignature, editCounts, markReviewed, useReviewed } from "./reviewed";

const change = { path: "/p/a.ts", relPath: "a.ts", kind: "modified", added: 2, removed: 1 } as AgentChange;
const edit = (status: "completed" | "failed" = "completed") =>
  ({ type: "tool", status, diffs: [{ path: "/p/a.ts", added: 2, removed: 1 }] }) as unknown as AgentEntry;

it("a file edited again after its review needs another look, even with the same line counts", () => {
  const once = changeSignature(change, editCounts([edit()]));
  markReviewed("T", change.path, once);
  expect(useReviewed.getState().byTask.get("T")?.get(change.path)).toBe(once);
  expect(changeSignature(change, editCounts([edit(), edit("failed")]))).toBe(once);
  expect(changeSignature(change, editCounts([edit(), edit()]))).not.toBe(once);
});

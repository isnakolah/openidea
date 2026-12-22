import { describe, expect, it } from "vitest";
import type { Message, TaskDetail } from "@/platform/ipc";
import { task42 } from "../sample/task42";
import { groupsOf, traceOf, type TraceEntry } from "./history";

const entry = (id: string, candidate: string | null, minor = false) => ({ id, candidate, minor }) as TraceEntry;
const ids = (rows: (TraceEntry | TraceEntry[])[]) =>
  rows.map((r) => (Array.isArray(r) ? r.map((e) => e.id).join("+") : r.id));

describe("the history of a task", () => {
  it("has a chapter for each candidate and folds the talk between what counts", () => {
    const groups = groupsOf([
      entry("a", null),
      entry("b", "A"),
      entry("c", null, true),
      entry("d", "A", true),
      entry("e", "A"),
      entry("f", "B"),
      entry("g", "B", true),
    ]);
    expect(groups.map((g) => [g.candidate, ids(g.rows)])).toEqual([
      [null, ["a"]],
      ["A", ["b", "c+d", "e"]],
      ["B", ["f", "g"]],
    ]);
  });

  it("says once that it was built, not again when it is passed on", () => {
    const detail = task42("10:58");
    const [made] = detail.candidates;
    const handoff = (id: string, author: string, text: string): Message => ({
      ...detail.messages[0]!,
      id,
      author,
      text,
      kind: "handoff",
      replyTo: null,
      candidate: made!.letter,
    });
    const messages = [
      handoff("h1", made!.by, "Done."),
      handoff("h2", "Lead", "@Tester-1 Please check it."),
      { ...handoff("h3", "Lead", "@Tester-1 Agreed."), replyTo: "h2" },
    ];
    const trace = traceOf({ ...detail, messages } as TaskDetail);
    expect(trace.map((e) => e.text)).toEqual(["Built, try A", "Please check it", "Agreed"]);
  });
});

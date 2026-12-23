import { describe, expect, it } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import { deposit, deposits, fromIda, lateOrders, lateOrdersFailed, noteOnNow, opensAt } from "../sample/activity";
import { at } from "../sample/people";
import { event, say } from "../sample/task-parts";
import { foldedOf, isUnread, isWaiting, matches, questionsOf, rowsOf, type StreamFilter } from "./stream";

const kinds = (detail: TaskDetail) =>
  rowsOf(detail, []).map((r) => (r.type === "status" ? `status:${r.state}` : `${r.type}:${r.id}`));

describe("the rows of an activity", () => {
  it("stand in the order things happened, each change of state before what follows it", () => {
    expect(kinds(lateOrders())).toEqual([
      "status:planned",
      "message:a1",
      "message:a2",
      "event:a3",
      "status:building",
      "message:a4",
      "event:a5",
      "message:a6",
      "status:testing",
      "message:a7",
      "message:a8",
      "message:a9",
      "status:review",
      "message:a10",
      "message:a11",
      "comment:note:now",
      "comment:pr:8768:12:1",
      "comment:jira:90210",
      "question:opens-at",
    ]);
  });

  it("says a move once, and leaves waiting for the person to the question", () => {
    const detail = deposits();
    const twice = { ...detail, messages: [...detail.messages, event("e", "11:20", "**Building**", { kind: "round" })] };
    expect(kinds(twice).filter((k) => k.startsWith("status") || k === "event:e")).toEqual([
      "status:planned",
      "status:building",
    ]);
  });

  it("reads the moves of a task without their record from the lines that say them", () => {
    const { messages } = lateOrdersFailed();
    const said = [
      event("m1", "14:05", "**Moved to Building**"),
      event("m2", "14:32", "**Moved to Testing**"),
      event("m3", "14:36", "**Back to Building** · sent back once", { kind: "round" }),
      event("m4", "14:37", "**You approved the plan**"),
    ];
    const detail = { ...lateOrdersFailed(), moves: undefined, messages: [...messages, ...said] };
    const rows = rowsOf(detail, []);
    expect(rows.filter((r) => r.type === "status").map((r) => [r.id, r.state, r.note])).toEqual([
      ["m1", "building", undefined],
      ["m2", "testing", undefined],
      ["m3", "building", "sent back once"],
    ]);
    expect(rows.filter((r) => r.type === "event").map((r) => r.id)).toEqual(["a3", "a5", "m4"]);
    // With the record, the lines that repeat it are left out.
    const both = kinds({ ...lateOrdersFailed(), messages: [...messages, ...said] });
    expect(both.filter((k) => /m[123]$/.test(k))).toEqual([]);
  });

  it("knows where an older task is now, without the record of its moves", () => {
    const detail = lateOrdersFailed();
    expect(kinds({ ...detail, moves: undefined }).filter((k) => k.startsWith("status"))).toEqual(["status:testing"]);
  });

  it("shows a question as one card and the answer as the person's words", () => {
    const detail = deposits();
    const asked = say("q", "Lead", "12:44", deposit.question, { kind: "decision", decision: deposit.id });
    const answer = say("y", "You", "12:50", "Decline", { kind: "decision", decision: deposit.id });
    const rows = kinds({ ...detail, messages: [...detail.messages, asked, answer] });
    expect(rows.slice(-2)).toEqual(["question:deposit", "message:y"]);
  });

  it("leaves out what the Lead was asked about a comment: the card says it", () => {
    const detail = lateOrders([{ ...fromIda, requests: ["ask"] }]);
    const asked = say("ask", "Factory", "15:03", "@Lead Ida Holm wrote…");
    expect(kinds({ ...detail, messages: [...detail.messages, asked] })).not.toContain("message:ask");
  });

  it("puts words that are not posted at the end", () => {
    const detail = lateOrders([{ ...fromIda, id: "new:1", atMs: null }]);
    expect(kinds(detail).at(-1)).toBe("comment:new:1");
  });
});

it("takes the newer copy of a question", () => {
  const answered = { ...opensAt, state: "answered" as const };
  expect(questionsOf(lateOrders(), [answered])).toEqual([answered]);
});

describe("what is shown", () => {
  const rows = rowsOf(lateOrders(), []);
  const ids = (filter: StreamFilter) => rows.filter((r) => matches(r, filter)).map((r) => r.id);

  it("narrows to one kind", () => {
    expect(ids("comments")).toEqual(["pr:8768:12:1", "jira:90210"]);
    expect(ids("you")).toEqual(["a1", "pr:8768:12:1", "jira:90210", "opens-at"]);
    expect(ids("changes").filter((id) => !id.startsWith("status"))).toEqual(["a6", "a7", "a8", "a9"]);
    expect(ids("team")).toContain(noteOnNow.id);
    expect(ids("team")).not.toContain("opens-at");
    expect(ids("all")).toHaveLength(rows.length);
  });

  it("folds up to the last change of state, but nothing that waits and nothing short", () => {
    expect(foldedOf(rows)).toBe(12);
    expect(foldedOf(rowsOf(lateOrdersFailed(), []))).toBe(6);
    expect(foldedOf(rowsOf(deposits(), []))).toBe(0);
    const early = { ...opensAt, askedMs: at("14:04") };
    expect(foldedOf(rowsOf({ ...lateOrders(), decisions: [early] }, []))).toBe(4);
  });

  it("knows what waits and what is new", () => {
    expect(rows.filter(isWaiting).map((r) => r.id)).toEqual(["jira:90210", "opens-at"]);
    expect(rows.filter((r) => isUnread(r, at("14:59"))).map((r) => r.id)).toEqual([
      "pr:8768:12:1",
      "jira:90210",
      "opens-at",
    ]);
    expect(rows.some((r) => isUnread(r, null))).toBe(false);
  });
});

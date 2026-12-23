import { describe, expect, it } from "vitest";
import type { TaskComment, TaskDetail } from "@/platform/ipc";
import { ORDER_FLOW, ORDER_SERVICE, ORDER_TESTS, task52 } from "../sample/changes";
import { comment } from "../sample/comments";
import { at } from "../sample/people";
import { candidate } from "../sample/task-parts";
import { changesThreads, fileNamed, talkOf } from "./changesThreads";

const FILES = [ORDER_SERVICE, ORDER_TESTS, ORDER_FLOW];

const withComments = (...comments: TaskComment[]): TaskDetail => ({ ...task52(), comments });

/** A note of the Reviewer; `line` is 0-based, as the record keeps it. */
const note = (id: string, path: string | null, line: number | null, over: Partial<TaskComment> = {}) =>
  comment(id, "teamReview", "Reviewer", at("14:58"), "Is this inclusive?", { role: "reviewer", path, line, ...over });

const ids = (detail: TaskDetail, letter = "B", files: readonly string[] = FILES) =>
  changesThreads(detail, letter, files).map((t) => t.comment.id);

describe("fileNamed", () => {
  it("finds a changed file by its path or by the end of it", () => {
    expect(fileNamed(ORDER_SERVICE, FILES)).toBe(ORDER_SERVICE);
    expect(fileNamed(`/${ORDER_TESTS}`, FILES)).toBe(ORDER_TESTS);
    expect(fileNamed("OrderService.cs", FILES)).toBe(ORDER_SERVICE);
    expect(fileNamed("/work/52/src/Orders/OrderService.cs", FILES)).toBe(ORDER_SERVICE);
    expect(fileNamed("Shop.cs", FILES)).toBeNull();
  });

  it("does not guess between two files of one name", () => {
    expect(fileNamed("index.ts", ["a/index.ts", "b/index.ts"])).toBeNull();
  });
});

describe("the threads of a change", () => {
  it("are the Reviewer's note and the pull request's comment, each on its line counted from 1", () => {
    const detail = task52();
    const [reviewed, asked] = detail.comments!;
    expect(reviewed).toMatchObject({ source: "teamReview", line: 56 });
    expect(asked).toMatchObject({ source: "pullRequest", author: "Noor Bakr", line: 100 });
    expect(changesThreads(detail, "B", FILES)).toEqual([
      { path: ORDER_SERVICE, line: 57, comment: reviewed },
      { path: ORDER_TESTS, line: 101, comment: asked },
    ]);
  });

  it("come in the order of the files and their lines", () => {
    const detail = withComments(
      note("flow", ORDER_FLOW, 3),
      note("late", ORDER_SERVICE, 61),
      note("tests", ORDER_TESTS, 0),
      note("early", ORDER_SERVICE, 8),
    );
    expect(ids(detail)).toEqual(["early", "late", "tests", "flow"]);
    expect(ids(detail, "B", [ORDER_FLOW, ORDER_SERVICE])).toEqual(["flow", "early", "late"]);
  });

  it("name the file as the change does", () => {
    expect(changesThreads(withComments(note("n", "OrderService.cs", 57)), "B", FILES)).toMatchObject([
      { path: ORDER_SERVICE, line: 58 },
    ]);
  });

  it("stay with the candidate they were written on, and the latest shows all that are open", () => {
    const next = candidate("C", 2, "77aa01f2", "Builder-1", "15:20", 3, 30, 2);
    const detail: TaskDetail = {
      ...withComments(
        note("on-a", ORDER_SERVICE, 56),
        note("on-b", ORDER_SERVICE, 57, { atMs: at("15:30") }),
        note("undated", ORDER_SERVICE, 58, { atMs: null }),
        note("settled", ORDER_SERVICE, 59, { thread: "resolved" }),
      ),
      candidates: [task52().candidates[1]!, next],
    };
    expect(ids(detail, "B")).toEqual(["on-a"]);
    expect(ids(detail, "C")).toEqual(["on-a", "on-b", "undated"]);
  });

  it("are gone once they are closed", () => {
    const statuses = ["active", "pending", "resolved", "wontFix", "closed"] as const;
    const detail = withComments(...statuses.map((thread, i) => note(thread, ORDER_SERVICE, i, { thread })));
    expect(ids(detail)).toEqual(["active", "pending"]);
    const kept = changesThreads(detail, "B", FILES, ({ id }) => id !== "closed").map((t) => t.comment.id);
    expect(kept).toEqual(["active", "pending", "resolved", "wontFix"]);
  });

  it("leave out Jira, what is on no line and what is about no changed file", () => {
    const detail = withComments(
      comment("jira:1", "jira", "Ida Holm", at("15:02"), "When does it open again?", { path: ORDER_SERVICE, line: 1 }),
      note("whole-change", null, null),
      note("whole-file", ORDER_SERVICE, null),
      note("elsewhere", "src/Shops/Shop.cs", 4),
    );
    expect(ids(detail)).toEqual([]);
    expect(ids(task52(), "B", [ORDER_FLOW])).toEqual([]);
    expect(ids({ ...task52(), comments: undefined })).toEqual([]);
  });
});

describe("the answers of a thread", () => {
  const said = (...roles: TaskComment["role"][]) =>
    talkOf(roles.map((role, n) => ({ n, role }))).map((part) => (Array.isArray(part) ? part.map((r) => r.n) : part.n));

  it("fold what the agents go on to tell each other after the first answer", () => {
    expect(said("builder", "reviewer", "builder", "reviewer")).toEqual([0, [1, 2, 3]]);
    expect(said("builder")).toEqual([0]);
  });

  it("show what a person writes, and the first answer to it", () => {
    expect(said("builder", "reviewer", null, "builder", "reviewer")).toEqual([0, [1], 2, 3, [4]]);
    expect(said(null, null)).toEqual([0, 1]);
  });
});

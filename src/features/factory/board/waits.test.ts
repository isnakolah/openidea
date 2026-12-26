import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { Decision, FactorySnapshot, TaskComment, TaskDetail } from "@/platform/ipc";
import { comment, draftOf } from "../sample/comments";
import { at } from "../sample/people";
import { draftedReview } from "../sample/review";
import { card, decision, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import { setNow } from "../shared/format";
import {
  isPutOff,
  laterIn,
  provideWaits,
  putOff,
  showWait,
  useOutsideWaits,
  useWaits,
  waitsOf,
  type Wait,
} from "./waits";

const NO_DETAILS: ReadonlyMap<number, TaskDetail> = new Map();
const asks = (id: string, task: number | null, time: string, over: Partial<Decision> = {}) =>
  decision(id, `Question ${id}`, at(time), { task, blocks: task === null ? [] : [task], ...over });

const factory = (decisions: Decision[], over: Partial<FactorySnapshot> = {}): FactorySnapshot => ({
  ...tableForTwo(),
  cards: [
    card(50, { state: "building", title: "Deposits" }),
    card(52, { state: "review", title: "Refuse orders" }),
    card(53, { state: "building", title: "Staff view" }),
  ],
  decisions,
  ...over,
});
const keys = (f: FactorySnapshot) => waitsOf(f, NO_DETAILS).map((w) => w.key);

beforeEach(() => {
  setNow(at("15:07"));
  localStorage.clear();
  useWaits.setState({ open: null, later: [] });
});

describe("what waits for the person", () => {
  it("has what blocks first, each kind in the order of the board", () => {
    const f = factory([
      asks("free", 53, "14:00", { blocks: [] }),
      asks("second", 50, "15:04"),
      asks("whole", null, "14:30"),
      asks("first", 52, "15:03"),
    ]);
    expect(keys(f)).toEqual(["second", "first", "whole", "free"]);
    expect(waitsOf(f, NO_DETAILS).map((w) => w.blocking)).toEqual([true, true, false, false]);
  });

  it("names the task, or the project when it is about none", () => {
    const [first, whole] = waitsOf(factory([asks("a", 52, "15:03"), asks("b", null, "15:04")]), NO_DETAILS);
    expect(first).toMatchObject({ task: 52, ref: "#52", title: "Refuse orders" });
    expect(whole).toMatchObject({ task: null, ref: null, title: "Table for Two" });
  });

  it("calls a task by the key of its ticket", () => {
    const cards = [card(52, { state: "review", title: "Refuse orders", ticket: "ORD-733" })];
    expect(waitsOf(factory([asks("a", 52, "15:03")], { cards }), NO_DETAILS)[0]).toMatchObject({ ref: "ORD-733" });
  });

  it("holds nothing up while the Committer asks about a file that stays out", () => {
    const f = factory([asks("commit-52", 52, "15:03", { kind: "choice", blocks: [] }), asks("b", 53, "15:04")]);
    expect(waitsOf(f, NO_DETAILS).map((w) => [w.key, w.blocking])).toEqual([
      ["b", true],
      ["commit-52", false],
    ]);
  });

  it("names a review by its pull request", () => {
    const review = draftedReview().card;
    const [wait] = waitsOf(factory([asks("a", review.id, "15:03")], { cards: [review] }), NO_DETAILS);
    expect(wait).toMatchObject({ task: review.id, ref: `PR ${review.review!.pullRequest}` });
  });

  it("has what was put off as such, unless it blocks", () => {
    const f = factory([asks("free", 53, "14:00", { blocks: [] }), asks("stuck", 52, "15:03")]);
    const later = new Set(["free", "stuck"]);
    expect(waitsOf(f, NO_DETAILS).map((w) => [w.key, isPutOff(w, later)])).toEqual([
      ["stuck", false],
      ["free", true],
    ]);
  });

  it("has a result that waits to be looked at, once", () => {
    const cards = [card(47, { state: "needsYou", title: "Email", line: "Ready for you." })];
    expect(waitsOf(factory([], { cards }), NO_DETAILS)).toMatchObject([
      { task: 47, question: "Ready for you.", blocking: true, decision: null, need: null },
    ]);
    expect(keys(factory([asks("q", 47, "15:00")], { cards }))).toEqual(["q"]);
  });

  it("has what waits in Jira and on the pull request of a task that was read: every draft, and the first who asks", () => {
    const f = factory([asks("q", 53, "15:03")]);
    const said = (id: string, who: string, text: string, over: Partial<TaskComment> = {}) =>
      comment(id, "jira", who, at("15:00"), text, over);
    const draft = draftOf("On Friday.", { id: "d1" });
    const read = detailOf(f.cards[0]!, {
      comments: [
        said("jira:1", "Anna Lind", "Does it hold at 23:00 too?"),
        said("jira:2", "Omar Reyes", "And at noon?"),
        said("jira:3", "Ida Holm", "When?", { state: "replyWaits", draft }),
      ],
    });
    const waits = waitsOf(f, new Map([[50, read]]));
    expect(waits.map((w) => [w.key, w.task, w.question, w.blocking, w.need?.kind ?? null])).toEqual([
      ["q", 53, "Question q", true, null],
      ["draft:d1", 50, "Your reply to Ida Holm waits for your OK", false, "draft"],
      ["asks:jira:1", 50, "Anna Lind asks in Jira: Does it hold at 23:00 too?", false, "asks"],
    ]);
    // Nobody works on a planned task yet: who asks there is answered when it is begun.
    const planned = { ...f, cards: [card(50, { state: "planned", title: "Deposits" }), ...f.cards.slice(1)] };
    expect(waitsOf(planned, new Map([[50, read]])).map((w) => w.key)).toEqual(["q", "draft:d1"]);
  });

  it("goes by the board when a task's own copy still has the question", () => {
    const f = factory([]);
    const old = detailOf(f.cards[0]!, { decisions: [asks("a", 50, "15:03")] });
    expect(waitsOf(f, new Map([[50, old]]))).toEqual([]);
  });

  it("is nothing where nothing can be answered", () => {
    const f = factory([asks("a", 52, "15:03")]);
    expect(keys({ ...f, external: "inspect" })).toEqual([]);
    expect(keys({ ...f, host: { ...f.host, connected: false } })).toEqual([]);
  });
});

describe("what waits from outside the board", () => {
  const outside = (key: string): Wait => ({
    key,
    task: null,
    ref: null,
    title: "Azure",
    question: `Question ${key}`,
    why: null,
    blocking: false,
    decision: null,
    need: null,
  });

  it("comes after what blocks, once, and also where the board cannot be answered", () => {
    const f = factory([asks("free", 53, "14:00", { blocks: [] }), asks("first", 52, "15:03")]);
    const waits = waitsOf(f, NO_DETAILS, undefined, [outside("azure:1"), outside("first"), outside("azure:2")]);
    expect(waits.map((w) => [w.key, w.blocking])).toEqual([
      ["first", true],
      ["azure:1", false],
      ["azure:2", false],
      ["free", false],
    ]);
    expect(
      waitsOf({ ...f, external: "inspect" }, NO_DETAILS, undefined, [outside("azure:1")]).map((w) => w.key),
    ).toEqual(["azure:1"]);
  });

  it("is what each source said last, until it says nothing", () => {
    const { result } = renderHook(() => useOutsideWaits());
    act(() => provideWaits("azure", [outside("a"), outside("b")]));
    act(() => provideWaits("other", [outside("c")]));
    expect(result.current.map((w) => w.key)).toEqual(["a", "b", "c"]);
    const before = result.current;
    act(() => provideWaits("azure", [outside("d")]));
    expect(result.current.map((w) => w.key)).toEqual(["c", "d"]);
    expect(result.current).not.toBe(before);
    act(() => {
      provideWaits("azure", []);
      provideWaits("other", []);
    });
    expect(result.current).toEqual([]);
  });
});

describe("Later", () => {
  it("is remembered per project, until the question is asked for", () => {
    putOff("p", "a");
    putOff("q", "b");
    expect([...laterIn(useWaits.getState().later, "p")]).toEqual(["a"]);
    expect(JSON.parse(localStorage.getItem("openidea.factory.later")!)).toEqual(["p:a", "q:b"]);
    showWait("p", "a");
    expect(useWaits.getState()).toMatchObject({ open: "a", later: ["q:b"] });
    putOff("p", "a");
    putOff("p", "c");
    showWait("p", "c", "a");
    expect(useWaits.getState()).toMatchObject({ open: "c", later: ["q:b"] });
  });
});

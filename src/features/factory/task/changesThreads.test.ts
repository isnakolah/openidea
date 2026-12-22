import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import { ORDER_FLOW, ORDER_SERVICE, ORDER_TESTS, task52 } from "../sample/changes";
import { candidate, delivery, say } from "../sample/task-parts";
import { changesThreads, fileNamed } from "./changesThreads";

const did = vi.hoisted(() => ({ act: vi.fn(async () => ({})), lead: vi.fn(), team: vi.fn() }));
vi.mock("../store", async (load) => ({ ...(await load<object>()), act: did.act }));
vi.mock("../board/leadAsk", () => ({ askLeadAbout: did.lead }));
vi.mock("./askLine", () => ({ askTeamAboutLine: did.team }));

const FILES = [ORDER_SERVICE, ORDER_TESTS, ORDER_FLOW];
const withMessages = (messages: TaskDetail["messages"]): TaskDetail => ({ ...task52(), messages, rounds: [] });

beforeEach(() => vi.clearAllMocks());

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
  it("puts the Reviewer's note on its line, with the answer and what the agents told each other", () => {
    const [note] = changesThreads(task52(), "A", FILES);
    expect(note).toMatchObject({ path: ORDER_SERVICE, line: 57 });
    expect(note!.view).toMatchObject({
      source: "teamReview",
      role: "reviewer",
      body: "Short, and nothing here the task does not need. Is the `now` variable needed?",
    });
    expect(note!.view.replies.map((r) => r.author)).toEqual(["Builder 1"]);
    expect(note!.talk.map((l) => l.who)).toEqual(["Reviewer → Builder 1", "Builder 1 → Reviewer", "Reviewer"]);
  });

  it("puts the pull request's comments on theirs", () => {
    const thread = changesThreads(task52(), "A", FILES)[1]!;
    expect(thread).toMatchObject({ path: ORDER_TESTS, line: 101 });
    expect(thread.view).toMatchObject({
      source: "pullRequest",
      author: "Noor Bakr",
      ref: { label: "8768" },
      body: "Please add the minute before closing too, 21:59 should pass.",
      state: { label: "The team is on it" },
    });
    expect(thread.view.resolve).toBeUndefined();
  });

  it("belongs to the candidate it was said about", () => {
    const detail = task52();
    const next = candidate("B", 2, "77aa01f2", "Builder-1", "15:20", 3, 30, 2);
    const later = { ...detail, candidates: [...detail.candidates, next] };
    expect(changesThreads(later, "B", FILES)).toEqual([]);
    expect(changesThreads(later, "A", FILES)[1]!.view.state).toMatchObject({ label: "Answered in B", tone: "ok" });
  });

  it("splits one message that names several lines", () => {
    const text = `Two things:\n- ${ORDER_SERVICE}:58: Is this inclusive?\n- OrderServiceShould.cs:91 Good name.`;
    const found = changesThreads(withMessages([say("r", "Reviewer", "14:58", text)]), "A", FILES);
    expect(found.map((t) => [t.path, t.line, t.view.body])).toEqual([
      [ORDER_SERVICE, 58, "Is this inclusive?"],
      [ORDER_TESTS, 91, "Good name."],
    ]);
  });

  it("keeps a note written to an agent when it is all there is, also as an answer to a request", () => {
    const asked = say("q", "Lead", "14:52", "@Reviewer Please read the change.");
    const note = say("r", "Reviewer", "14:58", "OrderService.cs:58 should say at or after.", {
      replyTo: "q",
      deliveries: [delivery("Builder-1", "Builder-1", "queued", "14:58")],
    });
    const found = changesThreads(withMessages([asked, note]), "A", FILES);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ line: 58, view: { body: "should say at or after." }, talk: [] });
  });

  it("leaves out what is settled and what is about no changed file", () => {
    const detail = task52();
    const messages = detail.messages.map((m) => (m.pin ? { ...m, pin: { ...m.pin, state: "resolved" as const } } : m));
    expect(changesThreads({ ...detail, messages }, "A", FILES).map((t) => t.view.source)).toEqual(["pullRequest"]);
    expect(changesThreads(detail, "A", [ORDER_FLOW])).toEqual([]);
  });

  it("asks the team, asks the Lead and resolves", () => {
    const { view } = changesThreads(task52(), "A", FILES)[0]!;
    view.reply!();
    expect(did.team).toHaveBeenCalledWith({ task: 52, path: ORDER_SERVICE, line: 57 });
    view.askLead!();
    expect(did.lead).toHaveBeenCalledWith(expect.objectContaining({ label: "OrderService.cs:57", task: 52 }));
    view.resolve!();
    expect(did.act).toHaveBeenCalledWith({ type: "resolvePin", message: "o5" });
  });
});

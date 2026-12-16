import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentEntry, WorkflowCard } from "@/bindings";
import { registerChatCardRenderer } from "@/workbench/contributions";
import {
  cardActionMessage,
  cardKey,
  readCardMessage,
  recordCardAnswer,
  reopenCard,
  useCardAnswers,
} from "./cardAnswers";
import { chatRequests, nextRequest, waitingAfter } from "./requests";

const card = (id: string, patch: Partial<WorkflowCard> = {}): WorkflowCard => ({
  id,
  kind: "decision",
  title: `Card ${id}`,
  state: "active",
  data: { ask: id },
  actions: [],
  updatedMs: 100,
  ...patch,
});
const cardEntry = (c: WorkflowCard): AgentEntry => ({ type: "card", card: c });
const said = (text: string, sentMs: number): AgentEntry => ({
  type: "user",
  text,
  attachments: [],
  steered: false,
  sentMs,
});
const permission = (id: number, chosen: string | null = null): AgentEntry => ({
  type: "permission",
  id,
  title: `Run ls ${id}`,
  command: `ls ${id}`,
  options: [{ id: "once", name: "Allow Once", kind: "allow_once" }],
  chosen,
});
const question = (id: string): AgentEntry => ({
  type: "question",
  id,
  title: id,
  chosen: null,
  questions: [{ answerKey: id, header: "", question: `${id}?`, multiSelect: false, options: [] }],
});

const task = { id: "T", queue: [], workflow: null };
const all = (entries: AgentEntry[], more: Partial<Parameters<typeof chatRequests>[0]> = {}) =>
  chatRequests({ ...task, ...more }, entries, [], "Claude");
const open = (entries: AgentEntry[]) => all(entries).flatMap((r) => (r.open ? [r.id] : []));

let off: () => void;
beforeEach(() => {
  off = registerChatCardRenderer(
    "decision",
    () => null,
    (c) =>
      c.state === "active" ? { title: c.title ?? "", parts: String((c.data as { ask: string }).ask).split(",") } : null,
  );
});
afterEach(() => {
  off();
  useCardAnswers.setState({ answers: new Map(), reopened: new Set(), busy: new Set() });
});

describe("the queue", () => {
  it("holds every open request in the order they arrived", () => {
    const requests = all([cardEntry(card("a")), question("q"), permission(1), permission(2, "Allow Once")]);
    expect(requests.map((r) => [r.id, r.title, r.open, r.blocking])).toEqual([
      ["card:a", "Card a", true, false],
      ["question:q", "q?", true, false],
      ["permission:1", "Run ls 1", true, true],
      ["permission:2", "Run ls 2", false, true],
    ]);
  });

  it("goes on with what pauses the agent, then the next that arrived, then back to the first", () => {
    const requests = all([cardEntry(card("a")), cardEntry(card("b")), cardEntry(card("c")), permission(1)]);
    expect(nextRequest(requests, "card:a")?.id).toBe("permission:1");
    const calm = requests.slice(0, 3);
    expect(nextRequest(calm, "card:b")?.id).toBe("card:c");
    expect(nextRequest(calm, "card:c")?.id).toBe("card:a");
    expect(waitingAfter(requests, "card:b").map((r) => r.id)).toEqual(["permission:1", "card:c", "card:a"]);
    // It jumped the queue, so the oldest one is next, wherever it stood.
    expect(waitingAfter(requests, "permission:1").map((r) => r.id)).toEqual(["card:a", "card:b", "card:c"]);
    expect(nextRequest([], null)).toBeNull();
  });
});

describe("a card's answer", () => {
  it("is read back from the message that told the agent, so it outlives a restart", () => {
    const c = card("a", { title: 'Say "hi"?' });
    expect(readCardMessage(cardActionMessage(c, "Yes, do", "option a"))).toEqual({
      label: "Yes, do",
      title: 'Say "hi"?',
      card: "a",
    });
    const request = all([cardEntry(c), said(cardActionMessage(c, "Yes"), 200)])[0]!;
    expect([request.open, request.answer]).toEqual([false, "Yes"]);
  });

  it("closes it until the agent asks something the answer didn't cover", () => {
    const key = cardKey("T", "a");
    recordCardAnswer(key, { label: "Fix 2", parts: ["f1", "f2"], final: false });
    expect(open([cardEntry(card("a", { data: { ask: "f1" } }))])).toEqual([]);
    expect(open([cardEntry(card("a", { data: { ask: "f1,f3" } }))])).toEqual(["card:a"]);
  });

  it("can be changed unless the IDE acted on it", () => {
    const key = cardKey("T", "a");
    const entries = [cardEntry(card("a"))];
    recordCardAnswer(key, { label: "Commit", parts: ["a"], final: true });
    expect(all(entries)[0]!.changeable).toBe(false);
    recordCardAnswer(key, { label: "Not now", parts: ["a"], final: false });
    expect(all(entries)[0]!.changeable).toBe(true);
    reopenCard(key);
    expect(open(entries)).toEqual(["card:a"]);
  });

  it("waits while its message is still in the queue", () => {
    const c = card("a");
    const queue = [{ id: 1, prompt: { text: cardActionMessage(c, "Yes"), files: [], images: [] } }] as never;
    expect(all([cardEntry(c)], { queue })[0]?.open ?? false).toBe(false);
  });

  it("isn't asked again in an old chat where the user wrote on past it", () => {
    const once = [cardEntry(card("a")), said("Something else", 200)];
    expect(open(once)).toEqual(["card:a"]);
    expect(open([...once, said("And more", 300)])).toEqual([]);
    // The agent posting it anew asks again.
    expect(open([...once, said("And more", 300), cardEntry(card("a", { updatedMs: 400 }))].slice(1))).toEqual([
      "card:a",
    ]);
  });
});

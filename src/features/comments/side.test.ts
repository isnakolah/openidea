import { beforeEach, describe, expect, it, vi } from "vitest";
import { replyInThread, sendToClaude } from "./claude";
import { type CommentThread, parseThreads, serializeThreads } from "./model";
import { excerpt, readSideAnswer, sideQuestion } from "./side";
import { threadById, useComments } from "./store";

const run = vi.hoisted(() => vi.fn());
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeActionOrThrow: run,
}));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  call: (p: Promise<unknown>) => p,
  commands: { fsReadText: async () => "one\ntwo\nthree\n" },
}));

interface Aside {
  text: string;
  onAnswer: (answer: string) => void;
}

/** Answers side questions with `answer` (null: no chat can), and collects what reaches the chat. */
function claude(answer: (question: string) => string | null) {
  const chat: { text: string }[] = [];
  const asked: string[] = [];
  run.mockImplementation(async (id: string, arg: Aside) => {
    if (id === "agents.enqueue") return void chat.push(arg);
    asked.push(arg.text);
    const a = answer(arg.text);
    if (a !== null) arg.onAnswer(a);
  });
  return { chat, asked };
}

function thread(id: string, text: string): CommentThread {
  return {
    id,
    path: "/p/a.cs",
    target: { kind: "line", start: 1, end: 1, text: "two", before: "one", after: "three" },
    section: [],
    messages: [{ id: `m-${id}`, author: "user", text: `@Claude ${text}`, at: 1 }],
    status: "draft",
    createdAt: 1,
    updatedAt: 1,
  };
}

const show = (...threads: CommentThread[]) =>
  useComments.setState({ root: null, loaded: true, threads, composers: [], active: null });

beforeEach(() => {
  run.mockReset();
});

describe("comments beside the chat", () => {
  it("answers a question in the thread without the chat", async () => {
    const { chat, asked } = claude(() => "It is the second line.");
    show(thread("a", "what is this?"));
    await expect(sendToClaude(["a"])).resolves.toBe(true);
    expect(asked[0]).toContain("what is this?");
    expect(asked[0]).toContain("one\ntwo\nthree");
    expect(chat).toEqual([]);
    const t = threadById("a")!;
    expect([t.status, t.aside, t.messages.at(-1)?.text]).toEqual(["replied", undefined, "It is the second line."]);
  });

  it("queues the comments that need the chat, in one message and in order", async () => {
    const { chat } = claude((q) => (q.includes("why") ? "Because." : "[chat] I'll rename it."));
    show(thread("a", "rename this"), thread("b", "why?"), thread("c", "drop this"));
    await sendToClaude(["a", "b", "c"]);
    expect(chat).toHaveLength(1);
    expect(chat[0]!.text).toMatch(/\(thread a\)[\s\S]*rename this[\s\S]*\(thread c\)[\s\S]*drop this/);
    expect(chat[0]!.text).not.toContain("(thread b)");
    expect(threadById("a")).toMatchObject({ status: "sent", aside: undefined });
    expect(threadById("a")!.messages.at(-1)).toMatchObject({ author: "claude", text: "I'll rename it." });
    expect(threadById("b")!.status).toBe("replied");
  });

  it("goes to the chat when no chat can answer aside, or asking fails", async () => {
    const { chat } = claude(() => null);
    show(thread("a", "what is this?"));
    await sendToClaude(["a"]);
    expect(chat).toHaveLength(1);

    run.mockImplementation(async (id: string, arg: Aside) => {
      if (id !== "agents.enqueue") throw new Error("timed out");
      chat.push(arg);
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    show(thread("b", "what is this?"));
    await sendToClaude(["b"]);
    expect(chat).toHaveLength(2);
  });

  it("gives the chat what was said aside when a follow-up needs it", async () => {
    const { chat, asked } = claude((q) => (q.includes("do that") ? "[chat] Doing it." : "You could inline it."));
    show(thread("a", "can this be shorter?"));
    await sendToClaude(["a"]);
    await replyInThread("a", "@Claude do that then");
    expect(asked[1]).toContain("Claude: You could inline it.");
    expect(chat[0]!.text).toContain("do that then");
    expect(chat[0]!.text).toContain("Claude: You could inline it.");
  });

  it("answers a reply without @Claude in a thread Claude answered", async () => {
    const { asked } = claude((q) => (q.includes("is it new") ? "No, it was there before." : "From Optional<T>."));
    show(thread("a", "@Claude where is this optional from?"));
    await sendToClaude(["a"]);
    await replyInThread("a", "so is it new?");
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain("so is it new?");
  });

  it("leaves a thread resolved meanwhile out of the chat", async () => {
    const { chat } = claude(() => {
      useComments.setState((s) => ({ threads: s.threads.map((t) => ({ ...t, status: "resolved" as const })) }));
      return "[chat] I'll do it.";
    });
    show(thread("a", "rename this"));
    await sendToClaude(["a"]);
    expect(chat).toEqual([]);
  });

  it("can be sent again when the window closed before the answer", () => {
    const waiting: CommentThread = { ...thread("a", "what is this?"), status: "sent", aside: true };
    expect(parseThreads(serializeThreads([waiting]))[0]).toMatchObject({ status: "draft" });
    const queued: CommentThread = { ...thread("b", "rename"), status: "sent" };
    expect(parseThreads(serializeThreads([queued]))[0]).toMatchObject({ status: "sent" });
  });
});

describe("what goes with a side question", () => {
  it("cuts a long file at lines around the comment", () => {
    const lines = Array.from({ length: 5_000 }, (_, i) => `line ${i}`);
    const t = thread("a", "why?");
    t.target = { kind: "line", start: 2_500, end: 2_500, text: "line 2500", before: "", after: "" };
    const cut = excerpt(t, lines.join("\n"));
    expect(cut.length).toBeLessThanOrEqual(12_000);
    const got = cut.split("\n");
    expect(got).toContain("line 2500");
    expect(got.every((l) => lines.includes(l))).toBe(true);
    expect(sideQuestion(t, "why?", "a.cs", lines.join("\n"))).toContain("The file around it");
  });

  it("reads an answer handed to the chat", () => {
    expect(readSideAnswer(" [Chat] I'll rename it.")).toEqual({ text: "I'll rename it.", forChat: true });
    expect(readSideAnswer("The [chat] tag is a marker.").forChat).toBe(false);
  });
});

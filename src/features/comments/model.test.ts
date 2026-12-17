import { describe, expect, it } from "vitest";
import {
  type CommentThread,
  claudeTagLength,
  drafts,
  goesToClaude,
  groupByFile,
  openCount,
  parseThreads,
  reduceThreads,
  serializeThreads,
  withoutClaudeTag,
} from "./model";

function thread(id: string, text = "@Claude tighten this", patch: Partial<CommentThread> = {}): CommentThread {
  return {
    id,
    path: "/p/README.md",
    target: { kind: "text", quote: { exact: "words", prefix: "", suffix: "", start: 0, end: 5 } },
    section: [],
    messages: [{ id: `${id}-m`, author: "user", text, at: 1 }],
    status: "draft",
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

describe("the @Claude rule", () => {
  it("sends a comment to Claude only when it starts with @Claude", () => {
    expect(goesToClaude("@Claude make this shorter")).toBe(true);
    expect(goesToClaude("  @claude\nmake this shorter")).toBe(true);
    expect(goesToClaude("@CLAUDE")).toBe(true);
    expect(goesToClaude("make this shorter, @Claude")).toBe(false);
    expect(goesToClaude("@Claudette, look")).toBe(false);
    expect(goesToClaude("email@claude.ai")).toBe(false);
    expect(goesToClaude("")).toBe(false);
  });

  it("measures and strips the tag", () => {
    expect(claudeTagLength(" @Claude hi")).toBe(8);
    expect(claudeTagLength("hi")).toBe(0);
    expect(withoutClaudeTag("@Claude  fix the typo ")).toBe("fix the typo");
    expect(withoutClaudeTag("@Claude ")).toBe("");
  });
});

describe("reduceThreads", () => {
  it("adds a thread once", () => {
    const t = thread("a");
    const once = reduceThreads([], { type: "add", thread: t });
    expect(reduceThreads(once, { type: "add", thread: t })).toBe(once);
  });

  it("goes draft → sent → replied → resolved, and reopens where it was", () => {
    let s = [thread("a")];
    s = reduceThreads(s, { type: "send", ids: ["a"], at: 2 });
    expect(s[0]!.status).toBe("sent");
    s = reduceThreads(s, {
      type: "claudeReply",
      id: "a",
      message: { id: "r", author: "claude", text: "Done.", at: 3 },
    });
    expect(s[0]!.status).toBe("replied");
    s = reduceThreads(s, { type: "resolve", id: "a", summary: "Tightened", at: 4 });
    expect(s[0]).toMatchObject({ status: "resolved", reopenTo: "replied", summary: "Tightened" });
    s = reduceThreads(s, { type: "reopen", id: "a", at: 5 });
    expect(s[0]).toMatchObject({ status: "replied", summary: undefined });
  });

  it("marks a suggested criterion added", () => {
    let s = [thread("a")];
    s = reduceThreads(s, {
      type: "claudeReply",
      id: "a",
      message: { id: "r", author: "claude", text: "Add it?", at: 3, criterion: "An empty round is removed." },
    });
    s = reduceThreads(s, { type: "criterionAdded", id: "a", messageId: "r", at: 4 });
    expect(s[0]!.messages.at(-1)).toMatchObject({ criterion: "An empty round is removed.", criterionAdded: true });
  });

  it("puts threads whose send failed back to drafts", () => {
    let s = [thread("a"), thread("b", "plain", { status: "replied" })];
    s = reduceThreads(s, { type: "send", ids: ["a"], at: 2 });
    s = reduceThreads(s, { type: "unsend", ids: ["a", "b"], at: 3 });
    expect(s.map((t) => t.status)).toEqual(["draft", "replied"]);
  });

  it("sends every reply of a thread with Claude to Claude, tag or not", () => {
    let s = [
      thread("a", "@Claude where is this from?", {
        status: "replied",
        messages: [
          { id: "m", author: "user", text: "@Claude where is this from?", at: 1 },
          { id: "c", author: "claude", text: "From Optional<T>.", at: 2 },
        ],
      }),
    ];
    s = reduceThreads(s, {
      type: "reply",
      id: "a",
      message: { id: "x", author: "user", text: "so is it new?", at: 3 },
    });
    expect(s[0]!.status).toBe("sent");
    // Resolved, then answered again: still a conversation with Claude.
    s = reduceThreads(s, { type: "resolve", id: "a", summary: "done", at: 4 });
    s = reduceThreads(s, { type: "reply", id: "a", message: { id: "y", author: "user", text: "hey", at: 5 } });
    expect(s[0]!.status).toBe("sent");
  });

  it("sends a reply that starts with @Claude, keeps a plain one where it was", () => {
    let s = [thread("a", "plain note")];
    s = reduceThreads(s, { type: "reply", id: "a", message: { id: "x", author: "user", text: "another note", at: 2 } });
    expect(s[0]!.status).toBe("draft");
    s = reduceThreads(s, {
      type: "reply",
      id: "a",
      message: { id: "y", author: "user", text: "@Claude do it", at: 3 },
    });
    expect(s[0]!.status).toBe("sent");
  });

  it("records a choice once, in range, and waits for Claude again", () => {
    let s = [
      thread("a", "@Claude which?", {
        status: "replied",
        messages: [
          { id: "m", author: "user", text: "@Claude which?", at: 1 },
          { id: "q", author: "claude", text: "Pick one", at: 2, choices: ["A", "B"] },
        ],
      }),
    ];
    expect(reduceThreads(s, { type: "choose", id: "a", messageId: "q", index: 5, at: 3 })[0]!.messages[1]!.chosen).toBe(
      undefined,
    );
    s = reduceThreads(s, { type: "choose", id: "a", messageId: "q", index: 1, at: 3 });
    expect(s[0]!.messages[1]!.chosen).toBe(1);
    expect(s[0]!.status).toBe("sent");
  });

  it("retargets only when asked, keeping the section unless given", () => {
    const s = [thread("a", "x", { section: ["Intro"] })];
    const target = { kind: "text" as const, quote: { exact: "new", prefix: "", suffix: "", start: 9, end: 12 } };
    const next = reduceThreads(s, { type: "retarget", id: "a", target, at: 2 });
    expect(next[0]).toMatchObject({ target, section: ["Intro"] });
    expect(reduceThreads(s, { type: "retarget", id: "missing", target, at: 2 })).toBe(s);
  });
});

describe("lists", () => {
  it("counts open comments, drafts and groups by file in name order", () => {
    const s = [
      thread("a", "plain"),
      thread("b", "@Claude x", { status: "sent" }),
      thread("c", "plain", { status: "resolved", path: "/p/b.md" }),
      thread("d", "plain", { path: "/p/b.md" }),
    ];
    expect(openCount(s)).toBe(3);
    expect(openCount(s, "/p/b.md")).toBe(1);
    expect(drafts(s).map((t) => t.id)).toEqual(["a", "d"]);
    expect(groupByFile(s).map((g) => [g.path, g.threads.length])).toEqual([
      ["/p/b.md", 2],
      ["/p/README.md", 2],
    ]);
  });

  it("round-trips through storage and drops malformed threads", () => {
    const s = [thread("a")];
    expect(parseThreads(serializeThreads(s))).toEqual(s);
    expect(parseThreads('{"version":1,"threads":[{"id":1},null]}')).toEqual([]);
    expect(parseThreads("not json")).toEqual([]);
    expect(parseThreads(null)).toEqual([]);
  });
});

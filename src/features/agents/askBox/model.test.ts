import { describe, expect, it } from "vitest";
import type { AgentChange, AgentEntry, AgentTask } from "@/bindings";
import type { ContextMenuTarget } from "@/workbench/contributions";
import { contextMenuAskEnabled } from "@/platform/agentSettings";
import {
  askContexts,
  askPlaceholder,
  contextLabel,
  enqueueMessage,
  readMessage,
  isEnqueueArg,
  pickSession,
  type SessionPick,
} from "./model";

const FILE = "/w/src/Domain/ApplicationUser.cs";

const editor = (from: number, to: number, selection: boolean): ContextMenuTarget => ({
  place: "editor",
  path: FILE,
  lines: { from, to },
  selection,
  text: "public string FirstName",
});

describe("the ask box's placeholder and context, by where the menu opened", () => {
  it("names the selected lines, the caret line, the file or the failure", () => {
    expect(askPlaceholder(editor(30, 33, true), "Claude")).toBe("Ask Claude about these 4 lines…");
    expect(askPlaceholder(editor(39, 39, false), "Claude")).toBe("Ask Claude about line 39…");
    // A selection inside one line is about that line.
    expect(askPlaceholder(editor(12, 12, true), "Codex")).toBe("Ask Codex about line 12…");
    expect(askPlaceholder({ place: "projectFile", path: FILE }, "Claude")).toBe("Ask Claude about ApplicationUser.cs…");
    const failure = async () => ({ name: "Creates_user", output: [] });
    expect(askPlaceholder({ place: "failedTest", name: "Creates_user", failure }, "Claude")).toBe(
      "Ask Claude why this failed…",
    );
  });

  it("attaches the selected lines, the caret line or the file", async () => {
    expect(await askContexts(editor(30, 33, true))).toEqual([
      { label: "ApplicationUser.cs:30–33", path: FILE, startLine: 30, endLine: 33 },
    ]);
    expect(await askContexts(editor(39, 39, false))).toEqual([
      { label: "ApplicationUser.cs:39", path: FILE, startLine: 39, endLine: 39 },
    ]);
    expect(await askContexts({ place: "projectFile", path: FILE })).toEqual([
      { label: "ApplicationUser.cs", path: FILE },
    ]);
    expect(contextLabel("C:\\w\\a.cs", { from: 1, to: 2 })).toBe("a.cs:1–2");
  });

  it("attaches a failed test's source line, values and output", async () => {
    const [context] = await askContexts({
      place: "failedTest",
      name: "Creates_user",
      failure: async () => ({
        name: "Creates_user",
        path: "/w/tests/UserTests.cs",
        line: 21,
        expected: "201",
        actual: "500",
        output: ["", "Assert.Equal() Failure", ""],
      }),
    });
    expect(context).toMatchObject({ label: "Creates_user", path: "/w/tests/UserTests.cs", startLine: 21, endLine: 21 });
    expect(context!.body).toBe(
      "The test Creates_user failed.\n\nExpected: 201\nActual: 500\n\n```\nAssert.Equal() Failure\n```",
    );
    // Without a resolved source file there is no line to point at.
    const [unlocated] = await askContexts({
      place: "failedTest",
      name: "t",
      failure: async () => ({ name: "t", path: null, line: 3, output: [] }),
    });
    expect(unlocated).toEqual({ label: "t", body: "The test t failed." });
  });
});

describe("the enqueued message", () => {
  it("leads with the references, then the question, then the details", () => {
    const mention = (c: { path?: string; startLine?: number; endLine?: number }) =>
      c.path ? `@${c.path.slice(3)}${c.startLine ? `:${c.startLine}-${c.endLine}` : ""}` : null;
    expect(
      enqueueMessage(
        "  Why is FullName trimmed? ",
        [{ label: "ApplicationUser.cs:30–33", path: FILE, startLine: 30, endLine: 33 }],
        mention,
      ),
    ).toBe("@src/Domain/ApplicationUser.cs:30-33\n\nWhy is FullName trimmed?");
    expect(enqueueMessage("Why?", [{ label: "t", body: "The test t failed." }], mention)).toBe(
      "Why?\n\nThe test t failed.",
    );
    expect(enqueueMessage("  ", [], mention)).toBe("");
  });

  it("marks long details, so the chat can fold them, and reads them back", () => {
    const long = "GET /todos\n".repeat(80).trim();
    const code = `x\n</context>\n${long}`;
    const message = enqueueMessage(
      "Build flows",
      [
        { label: 'The "Todos" group', body: long },
        { label: "Code", body: code },
      ],
      () => null,
    );
    expect(readMessage(message)).toEqual({
      text: "Build flows",
      attached: [
        { label: "The 'Todos' group", body: long },
        { label: "Code", body: code },
      ],
    });
  });

  it("leaves every other message as it was written", () => {
    for (const text of ["Why?", "Why?\n\nThe test t failed.", 'See\n\n<context label="x">\nnot closed'])
      expect(readMessage(text)).toEqual({ text, attached: [] });
  });

  it("accepts the shared contract's argument only", () => {
    expect(isEnqueueArg({ text: "Why?", origin: "askBox" })).toBe(true);
    expect(isEnqueueArg({ text: "Why?", origin: "comment", context: [{ label: "a.md:3" }] })).toBe(true);
    expect(isEnqueueArg({ text: "Why?", origin: "menu" })).toBe(false);
    expect(isEnqueueArg({ text: "Why?", origin: "askBox", context: [{ path: "/a" }] })).toBe(false);
    expect(isEnqueueArg(null)).toBe(false);
  });
});

describe("where an enqueued message goes", () => {
  const task = (id: string, updatedMs: number, status: AgentTask["status"] = "running") =>
    ({ id, status, updatedMs, queue: [] }) as unknown as AgentTask;
  const change = (path: string) => ({ path }) as AgentChange;
  const pick = (patch: Partial<SessionPick> = {}): SessionPick => ({
    tasks: new Map([
      ["active", task("active", 1)],
      ["writer", task("writer", 5)],
      ["older", task("older", 2)],
      ["gone", task("gone", 9, "archived")],
    ]),
    active: "active",
    open: new Set(["active", "writer", "older", "gone"]),
    changes: new Map(),
    turnChanges: new Map(),
    entries: new Map(),
    ...patch,
  });

  it("goes to the chat the user is in, or none when that's New Task", () => {
    expect(pickSession(pick())).toBe("active");
    expect(pickSession(pick({ active: null }))).toBeNull();
    expect(pickSession(pick({ active: "gone" }))).toBeNull();
  });

  it("prefers the open session that wrote the file, the latest first", () => {
    const changes = new Map([
      ["older", [change(FILE)]],
      ["writer", [change(FILE)]],
      ["gone", [change(FILE)]],
    ]);
    expect(pickSession(pick({ changes }), FILE)).toBe("writer");
    // Closed sessions don't count.
    expect(pickSession(pick({ changes, open: new Set(["active", "older"]) }), FILE)).toBe("older");
    // An edit in the conversation counts as writing it.
    const edit = { type: "tool", kind: "edit", locations: [FILE] } as unknown as AgentEntry;
    expect(pickSession(pick({ entries: new Map([["older", [edit]]]) }), FILE)).toBe("older");
    expect(pickSession(pick({ turnChanges: new Map([["writer", [change(FILE)]]]) }), FILE)).toBe("writer");
    // Nobody wrote it: the chat the user is in.
    expect(pickSession(pick(), FILE)).toBe("active");
  });

  it("goes to the task recorded as the document's author first, open or not, unless it was archived", () => {
    const changes = new Map([["writer", [change(FILE)]]]);
    const open = new Set(["active", "writer"]);
    const author = (path: string) => (path === FILE ? "older" : null);
    expect(pickSession(pick({ changes, open, author }), FILE)).toBe("older");
    expect(pickSession(pick({ changes, open, author: () => "gone" }), FILE)).toBe("writer");
    expect(pickSession(pick({ changes, open, author: () => "missing" }), FILE)).toBe("writer");
    expect(pickSession(pick({ author }), "/other.md")).toBe("active");
  });
});

describe("Settings › Agents › Ask box in context menus", () => {
  it("is on unless turned off, also in settings written before it existed", () => {
    expect(contextMenuAskEnabled(undefined)).toBe(true);
    expect(contextMenuAskEnabled({})).toBe(true);
    expect(contextMenuAskEnabled({ contextMenuAsk: false } as never)).toBe(false);
    expect(contextMenuAskEnabled({ contextMenuAsk: true } as never)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import type { AgentEntry } from "@/bindings";
import { checkKind, summarizeWork, thoughtDurations, toolDuration, toolRun, turnReport, workParts } from "./timeline";

const user = (text: string, extra: Partial<Extract<AgentEntry, { type: "user" }>> = {}): AgentEntry => ({
  type: "user",
  text,
  attachments: [],
  sentMs: 1000,
  doneMs: 5000,
  ...extra,
});
const tool = (kind: string, extra: Partial<Extract<AgentEntry, { type: "tool" }>> = {}): AgentEntry => ({
  type: "tool",
  id: kind,
  title: kind,
  kind,
  status: "completed",
  locations: [],
  output: null,
  diffs: [],
  ...extra,
});

describe("summarizeWork", () => {
  it("counts tool calls by what they did and edits by file", () => {
    const s = summarizeWork([
      { type: "thought", text: "hmm" },
      tool("read"),
      tool("read"),
      tool("search"),
      tool("edit", { diffs: [{ path: "/a.ts", added: 3, removed: 1 }] }),
      tool("edit", { diffs: [{ path: "/a.ts", added: 2, removed: 0 }] }),
      tool("edit", { locations: ["/b.ts"] }),
      tool("execute", { title: "git status" }),
      tool("execute", { title: "pnpm test" }),
      tool("mcp_custom"),
    ]);
    expect(s).toMatchObject({ thoughts: 1, read: 2, search: 1, edited: 2, run: 2, other: 1, added: 5, removed: 1 });
    expect(workParts(s)).toEqual([
      { text: "Edited {count} files", count: 2 },
      { text: "Ran {count} commands", count: 2 },
      { text: "Read {count} files", count: 2 },
      { text: "Searched once", count: 1 },
      { text: "1 other tool call", count: 1 },
    ]);
  });
});

// Fragments of a real Hermes 0.22.2 ACP stream (`hermes acp`), as the timeline folds them.
describe("Hermes tool calls", () => {
  type Tool = Extract<AgentEntry, { type: "tool" }>;
  const call = (kind: string, extra: Partial<Tool> = {}) => tool(kind, extra) as Tool;
  const terminal = call("execute", {
    title: "terminal: echo ok + 2 commands",
    output:
      "$ echo ok >> notes.txt && wc -l notes.txt && cat notes.txt\n" +
      "terminal result\n- **output:** 3 notes.txt\nline1\nline2\nok\n- **exit_code:** 0",
    startedMs: 1000,
    endedMs: 2400,
  });

  it("splits a terminal call into its command, output and exit code", () => {
    expect(toolRun(terminal)).toEqual({
      command: "echo ok >> notes.txt && wc -l notes.txt && cat notes.txt",
      output: "3 notes.txt\nline1\nline2\nok",
      exitCode: 0,
    });
    expect(toolRun({ ...terminal, output: "$ false\nterminal result\n- **output:**\n- **exit_code:** 1" })).toEqual({
      command: "false",
      output: "",
      exitCode: 1,
    });
  });

  it("keeps plain output of other agents as it is", () => {
    expect(toolRun(call("execute", { output: "ok" }))).toEqual({ command: null, output: "ok", exitCode: null });
  });

  it("times a call once it ended", () => {
    expect(toolDuration(terminal)).toBe(1400);
    expect(toolDuration({ ...terminal, endedMs: null })).toBeNull();
    expect(toolDuration(call("read"))).toBeNull();
  });

  it("times each thought until what came next or the end of its turn", () => {
    const entries: AgentEntry[] = [
      user("go", { doneMs: 9000 }),
      { type: "thought", text: "plan", startedMs: 1000 },
      tool("search", { startedMs: 2500 }),
      { type: "thought", text: "done", startedMs: 6000 },
      { type: "agent", text: "ok" },
      { type: "thought", text: "old" },
    ];
    expect([...thoughtDurations(entries)]).toEqual([
      [1, 1500],
      [3, 3000],
    ]);
  });
});

describe("checkKind", () => {
  it.each([
    "cargo test -p ide-agent",
    "cargo nextest run --workspace",
    "dotnet test",
    "go test ./...",
    "pnpm test",
    "pnpm vitest run src/features/agents",
    "npm run test:unit",
    "npm test",
    "yarn e2e",
    "pnpm -C web test",
    "npx jest --watch=false",
    "pytest -q tests/",
    "python -m pytest",
    "uv run pytest",
    "./gradlew :app:test",
    "gradle test",
    "mvn -q verify",
    "make check",
    "cd web && pnpm test 2>&1 | tail -20",
    "RUST_LOG=debug cargo test",
    "pnpm build && pnpm test",
  ])("reads `%s` as running tests", (command) => {
    expect(checkKind(command)).toBe("test");
  });

  it.each([
    "cargo build --release",
    "cargo clippy --workspace --all-targets -- -D warnings",
    "dotnet build",
    "go vet ./...",
    "pnpm build",
    "pnpm lint",
    "pnpm typecheck",
    "pnpm docs:build",
    "npm run build",
    "pnpm exec tsc --noEmit",
    "npx eslint src",
    "ruff check .",
    "mvn compile",
    "./gradlew build",
  ])("reads `%s` as a check", (command) => {
    expect(checkKind(command)).toBe("check");
  });

  it.each(["ls -la", "git status", "pnpm install", "pnpm dev:app", "cargo run", "cat test.txt", "make", "rg test src"])(
    "ignores `%s`",
    (command) => {
      expect(checkKind(command)).toBeNull();
    },
  );
});

describe("turnReport", () => {
  const diff = (path: string, added: number, removed: number, texts: { oldText?: string; newText?: string } = {}) => ({
    path,
    added,
    removed,
    ...texts,
  });

  it("is null without a prompt", () => {
    expect(turnReport([tool("edit", { diffs: [diff("/p/a.ts", 1, 0)] })])).toBeNull();
  });

  it("sums the latest turn's files, most changed first, and keeps how each changed", () => {
    const report = turnReport([
      user("earlier", { sentMs: 0, doneMs: 10 }),
      tool("edit", { diffs: [diff("/p/old.ts", 50, 0)] }),
      user("now", { sentMs: 1000, doneMs: 1_921_000 }),
      tool("edit", { diffs: [diff("/p/a.ts", 3, 1)] }),
      tool("edit", { diffs: [diff("/p/new.ts", 40, 0, { oldText: "", newText: "x" })] }),
      user("steer", { steered: true }),
      tool("edit", { diffs: [diff("/p/a.ts", 2, 2)] }),
      tool("edit", { status: "failed", diffs: [diff("/p/b.ts", 9, 9)] }),
      tool("delete", { locations: ["/p/gone.ts"] }),
      { type: "agent", text: "Done" },
    ])!;
    expect(report.prompt).toBe(2);
    expect(report.files).toEqual([
      { path: "/p/new.ts", change: "added", added: 40, removed: 0 },
      { path: "/p/a.ts", change: "modified", added: 5, removed: 3 },
      { path: "/p/gone.ts", change: "deleted", added: 0, removed: 0 },
    ]);
    expect(report).toMatchObject({ added: 45, removed: 3, commands: 0, checks: [], tookMs: 1_920_000 });
  });

  it("lists the last run of each check with its result, from the exit code where the output names it", () => {
    const report = turnReport([
      user("go"),
      tool("execute", { id: "1", command: "pnpm test", status: "failed" }),
      tool("execute", { id: "2", command: "git status" }),
      tool("execute", { id: "3", command: "pnpm lint" }),
      tool("execute", { id: "4", command: "pnpm test" }),
      tool("execute", {
        id: "5",
        title: "terminal",
        output: "$ cargo build\nterminal result\n- **output:** error\n- **exit_code:** 101",
      }),
    ])!;
    expect(report.commands).toBe(5);
    expect(report.checks).toEqual([
      { command: "pnpm lint", kind: "check", passed: true },
      { command: "pnpm test", kind: "test", passed: true },
      { command: "cargo build", kind: "check", passed: false },
    ]);
    expect(report.tookMs).toBe(4000);
  });
});

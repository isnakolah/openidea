import { beforeEach, describe, expect, it, vi } from "vitest";

/** Roslyn's answers by line: the statement's range, `null` for no code, or no answer at all. */
const answers = new Map<
  number,
  { start: { line: number; col: number }; end: { line: number; col: number } } | null | "never"
>();
const lspBreakableRange = vi.fn(async (_doc: number, range: { start: { line: number } }) => {
  const answer = answers.get(range.start.line);
  if (answer === "never") return new Promise(() => {});
  return { status: "ok" as const, data: answer ?? null };
});
vi.mock("@/platform/ipc", async (orig) => {
  const actual = await orig<typeof import("@/platform/ipc")>();
  return { ...actual, commands: { ...actual.commands, lspBreakableRange } };
});

const { breakpointsOf, loadBreakpoints } = await import("../breakpoints/store");
const { breakableLine, toggleBreakpointSmart } = await import("../breakpoints/toggle");

const src = [
  "class A",
  "{",
  "    void Run()",
  "    {",
  "        Console.WriteLine(",
  '            "hi");',
  "    }",
  "}",
].join("\n");
const span = (line: number) => ({ start: { line, col: 8 }, end: { line: line + 1, col: 18 } });

beforeEach(() => {
  localStorage.clear();
  loadBreakpoints("/p");
  answers.clear();
  lspBreakableRange.mockClear();
});

describe("C# breakpoints go where Roslyn would stop", () => {
  it("moves a breakpoint on a statement's second line up to where it starts", async () => {
    answers.set(5, span(4));
    toggleBreakpointSmart("/p/A.cs", 5, "csharp", src, { doc: 7 });
    await vi.waitFor(() => expect(breakpointsOf("/p/A.cs").map((b) => b.line)).toEqual([4]));
    expect(lspBreakableRange).toHaveBeenCalledWith(7, { start: { line: 5, col: 0 }, end: { line: 5, col: 18 } });
  });

  it("places none on a line with no code to stop at, and says so", async () => {
    answers.set(2, null);
    const onNoCode = vi.fn();
    toggleBreakpointSmart("/p/A.cs", 2, "csharp", src, { doc: 7, onNoCode });
    await vi.waitFor(() => expect(onNoCode).toHaveBeenCalled());
    expect(breakpointsOf("/p/A.cs")).toEqual([]);
  });

  it("keeps the line when Roslyn can't answer in time", async () => {
    answers.set(4, "never");
    expect(await breakableLine(7, src, 4, 20)).toBe(4);
  });

  it("removes an existing breakpoint without asking", () => {
    answers.set(4, span(4));
    toggleBreakpointSmart("/p/A.cs", 4, "csharp", src);
    expect(breakpointsOf("/p/A.cs").map((b) => b.line)).toEqual([4]);
    toggleBreakpointSmart("/p/A.cs", 4, "csharp", src, { doc: 7 });
    expect(breakpointsOf("/p/A.cs")).toEqual([]);
    expect(lspBreakableRange).not.toHaveBeenCalled();
  });
});

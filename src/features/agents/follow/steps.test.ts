import { describe, expect, it } from "vitest";
import type { AgentEntry } from "@/bindings";
import type { ToolEntry } from "./model";
import { captionOf, placeInTurn, readTime, stepOfCall, stepsOf, undoEdits } from "./steps";

const user = (text = "Go"): AgentEntry => ({ type: "user", text, attachments: [] });
const say = (text: string): AgentEntry => ({ type: "agent", text });
let n = 0;
const tool = (over: Partial<ToolEntry> & { tool?: string }): ToolEntry => {
  const { tool: name, ...rest } = over;
  return {
    type: "tool",
    id: `c${++n}`,
    title: "Tool",
    kind: "execute",
    status: "completed",
    locations: [],
    output: null,
    diffs: [],
    ...(name ? { attribution: { mcpTool: name } } : {}),
    ...rest,
  } as ToolEntry;
};
const edit = (path: string, over: Partial<ToolEntry> = {}) =>
  tool({ kind: "edit", surface: "editor", title: `Edit ${path}`, locations: [path] as never, ...over });

describe("steps", () => {
  it("take what the agent said before a call as their caption", () => {
    const steps = stepsOf([
      user(),
      tool({ kind: "read", surface: "editor" }),
      say("Refuses a title that is taken. It looks the title up before saving."),
      edit("/p/a.cs"),
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      title: "Refuses a title that is taken",
      why: "It looks the title up before saving.",
      place: "code",
      path: "/p/a.cs",
    });
  });

  it("don't take what was said about another kind of step as their reason", () => {
    const steps = stepsOf([
      user(),
      say("Now the test."),
      edit("/p/a.js"),
      edit("/p/b.js"),
      tool({ surface: "run", title: "Run npm test" }),
    ]);
    expect(steps.map((s) => [s.title, s.why])).toEqual([
      ["Now the test", ""],
      ["Edit /p/b.js", "Now the test"],
      ["Run npm test", ""],
    ]);
  });

  it("are called after their latest call when the agent said nothing", () => {
    const query = (title: string) => tool({ surface: "database", title });
    const [run] = stepsOf([user(), query("Run a"), query("Run b")]);
    expect(run).toMatchObject({ title: "Run b", why: "" });
    const [said] = stepsOf([user(), say("Now the tests."), edit("/p/a"), edit("/p/a", { title: "Edit again" })]);
    expect(said!.title).toBe("Now the tests");
  });

  it("leave out a number the agent gave the step", () => {
    expect(captionOf("**Step 1:** Adds remove(id). It says whether one went.")).toEqual({
      title: "Adds remove(id)",
      why: "It says whether one went.",
    });
    expect(captionOf("Step 2: opening the page.")?.title).toBe("Opening the page");
    expect(captionOf("opening the page.")?.title).toBe("opening the page");
  });

  it("skip a call the IDE kept from running for the user", () => {
    const held = JSON.stringify({
      file: "a.cs",
      note: "The user is working in a.cs, so this call did not run. Go on.",
    });
    const later =
      "The user gave the file back. Your call to edit_file (Edit a.cs) did not run while they worked in it.";
    const steps = stepsOf([
      user(),
      edit("/p/a.cs", { output: held }),
      edit("/p/a.cs", { output: later }),
      edit("/p/b.cs", { output: "Replaced 1 occurrence in b.cs." }),
    ]);
    expect(steps.map((s) => s.path)).toEqual(["/p/b.cs"]);
  });

  it("join calls on one page until the agent says something", () => {
    const steps = stepsOf([
      user(),
      edit("/p/a.cs"),
      edit("/p/a.cs"),
      edit("/p/b.cs"),
      tool({ kind: "fetch", surface: "browser" }),
      tool({ kind: "other", surface: "browser" }),
      say("Now the other way."),
      tool({ kind: "other", surface: "browser" }),
    ]);
    expect(steps.map((s) => [s.place, s.calls.length])).toEqual([
      ["code", 2],
      ["code", 1],
      ["browser", 2],
      ["browser", 1],
    ]);
  });

  it("keep two runs apart, and wait with the run they wait for", () => {
    const run = tool({ surface: "run", tool: "run_command" });
    const steps = stepsOf([
      user(),
      run,
      tool({ surface: "run", tool: "wait_for_run", status: "running" }),
      tool({ surface: "run", tool: "run_tests" }),
    ]);
    expect(steps.map((s) => [s.calls.length, s.running])).toEqual([
      [2, true],
      [1, false],
    ]);
  });

  it("leave out what shows nothing", () => {
    const search = () => tool({ kind: "search", surface: "find" });
    expect(
      stepsOf([
        user(),
        search(),
        tool({ kind: "execute", surface: null }),
        edit("/p/a.cs", { status: "failed" }),
        tool({ kind: "other", surface: "git", title: "Check out main" }),
      ]),
    ).toEqual([]);
    expect(stepsOf([user(), say("Only one place makes todos."), search()])).toHaveLength(1);
  });

  it("are counted within the user's message", () => {
    const [a, b, c] = [edit("/p/a"), edit("/p/b"), edit("/p/c")];
    const steps = stepsOf([user(), a, user(), b, c]);
    expect(placeInTurn(steps, a.id)).toEqual({ n: 1, of: 1 });
    expect(placeInTurn(steps, c.id)).toEqual({ n: 2, of: 2 });
    expect(placeInTurn(steps, "gone")).toBeNull();
    expect(stepOfCall(steps, b.id)?.id).toBe(b.id);
  });
});

describe("a caption", () => {
  it("is plain text, and keeps names with a dot whole", () => {
    expect(captionOf("Some thinking.\n\n**Changes** `TodoHandler.Create` first: ")).toEqual({
      title: "Changes TodoHandler.Create first",
      why: "",
    });
    expect(captionOf("  \n ")).toBeNull();
  });
});

describe("reading time", () => {
  it("grows with what there is to read, within bounds", () => {
    const of = (added: number) =>
      readTime(stepsOf([user(), edit("/p/a", { diffs: [{ path: "/p/a", added, removed: 0 }] as never })])[0]!);
    expect(of(1)).toBeGreaterThanOrEqual(4_000);
    expect(of(20)).toBeGreaterThan(of(4));
    expect(of(5_000)).toBe(45_000);
  });
});

describe("undoing a step's edits", () => {
  it("gives the text before them", () => {
    expect(
      undoEdits("one\nTWO\nTHREE\n", [
        { oldText: "two", newText: "TWO" },
        { oldText: "three", newText: "THREE" },
      ]),
    ).toBe("one\ntwo\nthree\n");
  });
  it("gives up when an edit can't be placed", () => {
    expect(undoEdits("x x", [{ oldText: "y", newText: "x" }])).toBeNull();
    expect(undoEdits("x", [{ oldText: "gone", newText: "" }])).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emitLocalIdeEvent, type BuildMark, type BuildMessage, type RunOwner } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { publishWorkPlaces, type WorkPlace } from "@/workbench/contributions";
import {
  YOU,
  beginMark,
  buildSentence,
  buildSign,
  endMark,
  markOf,
  namesBuild,
  placeBuildState,
  refreshMarks,
  resetMarks,
  setMarksReader,
  shareMark,
  useBuildMarks,
  watchMarks,
  windowSentence,
  workPlaceNow,
  worktreeOfPath,
} from "./places";

const ROOT = "/work/orders";
const TREE = "/work/orders.worktrees/CRT-733";
const NOW = new Date(2026, 11, 23, 15, 30);
const at = (hour: number, minute: number, day = 23) => new Date(2026, 11, day, hour, minute).getTime();

const builder: RunOwner = { ...YOU, kind: "member", name: "Builder", role: "builder", task: 52 };
const mark = (over: Partial<BuildMark> = {}): BuildMark => ({
  root: TREE,
  running: false,
  share: null,
  result: "passed",
  endedMs: at(14, 49),
  by: builder,
  problems: [],
  more: 0,
  changedSince: null,
  known: true,
  ...over,
});
const problem = { file: "File.cs", line: 30, column: 4, message: "No member" };
const failed = (over: Partial<BuildMark> = {}) => mark({ result: "failed", endedMs: at(15, 4), ...over });
const error = (path: string): BuildMessage => ({
  severity: "error",
  text: "No member",
  path,
  range: { start: { line: 30, col: 4 }, end: { line: 30, col: 4 } },
  code: null,
});

const task: WorkPlace = {
  id: "task:52",
  root: TREE,
  ref: "CRT-733",
  title: "Refuse orders after closing",
  branch: "CRT-733",
  task: 52,
  isProject: false,
  order: 1,
};

let host: BuildMark[];
let asked: number;
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  host = [];
  asked = 0;
  setMarksReader(() => {
    asked++;
    return Promise.resolve(host);
  });
  useProject.setState({ project: { root: ROOT, name: "orders" } as never });
});
afterEach(() => {
  resetMarks();
  setMarksReader(null);
  publishWorkPlaces({ factory: false, tab: null, places: [] });
  useProject.setState({ project: null });
  vi.useRealTimers();
});

describe("the sentence of a mark", () => {
  it.each<[string, BuildMark | null]>([
    ["Up to date, built at 14:49 by the Builder", mark()],
    ["2 errors, built at 15:04 by you", failed({ by: YOU, problems: [problem, problem] })],
    ["1 error, built at 15:04 by the Builder", failed({ problems: [problem] })],
    ["23 errors, built at 15:04 by the Builder", failed({ problems: Array(20).fill(problem), more: 3 })],
    ["Failed at 15:04, built by the Builder", failed()],
    ["Failed at 15:04, built by Claude Code", failed({ by: { ...YOU, kind: "agent", name: "Claude Code" } })],
    ["Being built by the Builder", mark({ running: true })],
    ["Being built by the Builder, 57%", mark({ running: true, share: 0.57 })],
    ["Not built. Shop.cs changed after the last build", mark({ changedSince: "Shop.cs" })],
    ["Not built. Nobody has built it here yet", mark({ known: false, result: null })],
    ["Not built. Nobody has built it here yet", null],
    ["Not built. The last build was stopped", mark({ result: "stopped" })],
    ["Not built. The last build was stopped", mark({ result: "stopped", endedMs: null })],
  ])("%s", (sentence, of) => expect(buildSentence(of)).toBe(sentence));

  it("names the day of an older build", () => {
    expect(buildSentence(mark({ endedMs: at(14, 49, 21) }))).toMatch(
      /^Up to date, built on .*21.* at 14:49 by the Builder$/,
    );
  });

  it("says in the window where it was", () => {
    const build = { status: "failed", endedMs: at(15, 4), by: builder, share: null } as const;
    expect(windowSentence(build, "CRT-733")).toBe("Failed at 15:04, in CRT-733, built by the Builder");
    expect(windowSentence({ ...build, by: YOU }, null)).toBe("Failed at 15:04, built by you");
    expect(windowSentence({ ...build, status: "success" }, "CRT-733")).toBe(
      "Built at 15:04, in CRT-733, by the Builder",
    );
    expect(windowSentence({ ...build, status: "cancelled" }, null)).toBe("Stopped");
  });

  it("gives the hammer a sign only for what is certain", () => {
    expect(buildSign(mark())).toBe("passed");
    expect(buildSign(failed())).toBe("failed");
    for (const none of [null, mark({ changedSince: "Shop.cs" }), mark({ running: true }), mark({ result: "stopped" })])
      expect(buildSign(none)).toBe("none");
  });
});

it("tells the menu of places what matters", () => {
  const said = (of: BuildMark) => {
    useBuildMarks.setState({ marks: [of] });
    return placeBuildState(TREE);
  };
  expect(said(mark({ running: true }))).toEqual({ text: "building", tone: "info" });
  expect(said(failed({ problems: [problem], more: 1 }))).toEqual({ text: "2 errors", tone: "danger" });
  expect(said(failed())).toEqual({ text: "build failed", tone: "danger" });
  expect(said(mark())).toBeNull();
  expect(placeBuildState(ROOT)).toBeNull();
});

describe("the marks", () => {
  it("are kept by folder, and a worktree nobody built has none", async () => {
    host = [mark({ root: ROOT, by: YOU })];
    await refreshMarks();
    expect(buildSentence(markOf(ROOT))).toBe("Up to date, built at 14:49 by you");
    expect(markOf(TREE)).toBeNull();
  });

  it("show a build of this window at once, then what the host wrote down", async () => {
    host = [failed()];
    await refreshMarks();
    beginMark(TREE, true);
    shareMark(TREE, 0.25);
    expect(markOf(TREE)).toMatchObject({ running: true, share: 0.25, by: { kind: "you" } });
    host = [mark({ by: YOU, changedSince: "Shop.cs" })];
    endMark(TREE, "passed", [], true);
    expect(markOf(TREE)).toMatchObject({ running: false, result: "passed", changedSince: null });
    await settle();
    expect(markOf(TREE)).toMatchObject({ changedSince: "Shop.cs" });
  });

  it("know only this window's builds where the host keeps no record", async () => {
    setMarksReader(() => Promise.reject(new Error("unknown command")));
    beginMark(TREE, true);
    endMark(TREE, "failed", Array<BuildMessage>(22).fill(error(`${TREE}/src/File.cs`)), true);
    await settle();
    const known = markOf(TREE)!;
    expect(known).toMatchObject({ result: "failed", more: 2 });
    expect(known.problems).toHaveLength(20);
    expect(known.problems[0]).toMatchObject({ file: "src/File.cs", line: 30 });
  });

  it("stay as they were after one module that passes", async () => {
    host = [failed({ problems: [problem] })];
    await refreshMarks();
    beginMark(TREE, true);
    endMark(TREE, "passed", [], false);
    expect(markOf(TREE)).toEqual(host[0]);
    beginMark(TREE, true);
    endMark(TREE, "failed", [error(`${TREE}/Other.cs`)], false);
    expect(markOf(TREE)).toMatchObject({ problems: [{ file: "Other.cs" }] });
  });

  it("are asked for on an event, on focus, and while somebody else builds", async () => {
    const off = watchMarks();
    await settle();
    expect(asked).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toBe(1);

    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(asked).toBe(2);

    host = [mark({ running: true, share: 0.1 })];
    emitLocalIdeEvent({ type: "buildsChanged", root: TREE });
    await settle();
    expect(asked).toBe(3);
    host = [mark({ running: true, share: 0.6 })];
    await vi.advanceTimersByTimeAsync(2_000);
    expect(markOf(TREE)?.share).toBe(0.6);

    host = [mark()];
    await vi.advanceTimersByTimeAsync(2_000);
    const before = asked;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toBe(before);
    off();
  });

  it("are asked for while a worktree is shown, whose files nobody watches", async () => {
    const off = watchMarks();
    await settle();
    publishWorkPlaces({ factory: true, tab: "task:52", places: [task] });
    await settle();
    expect(asked).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toBe(3);
    off();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toBe(3);
  });
});

it("finds the place Build works in", () => {
  expect(workPlaceNow()).toMatchObject({ root: ROOT, isProject: true });
  publishWorkPlaces({ factory: true, tab: "task:52", places: [task] });
  expect(workPlaceNow()).toMatchObject({ root: TREE });
  expect(worktreeOfPath(`${TREE}/src/File.cs`)).toBe(TREE);
  expect(worktreeOfPath(`${ROOT}/src/File.cs`)).toBeNull();
});

it.each([
  [["pom.xml"], true],
  [["build.gradle.kts"], true],
  [["build.sbt"], true],
  [["orders.sln"], true],
  [["Cargo.toml"], true],
  [["go.mod"], true],
  [["CMakeLists.txt"], true],
  [["package.json", "tsconfig.json"], true],
  [["package.json"], false],
  [["pyproject.toml"], false],
  [["Shop.uproject", "Shop.sln"], false],
])("whether %j can be built: %s", (files, builds) => {
  expect(namesBuild(new Set(files))).toBe(builds);
});

// @vitest-environment node
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { boardFile } from "./board.ts";
import { pageId } from "./convert.ts";
import { jobsOf, readSorted, type Asked, type SortedEntry } from "./sorted.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const sorted = readSorted();
const next = sorted.filter((entry) => entry.wanted === "next");

describe("sorted.json", () => {
  it("has the boards of SORTING.md that go to Coming Next, group by group", () => {
    expect(next.map((entry) => [entry.group, entry.boards!.length])).toEqual([
      ["Azure: Live in the board", 37],
      ["Azure: Popups", 60],
      ["Azure: Review", 49],
      ["Azure: Agents, followed", 41],
      ["Game studio", 73],
      ["Hover card", 2],
      ["Agent workbench", 1],
    ]);
    expect(next.every((entry) => entry.why)).toBe(true);
  });

  /** The board that names each page of a group. */
  const pagesOf = (entry: SortedEntry): string[] => {
    const inside = new Set([
      ...Object.keys(entry.statesOf ?? {}),
      ...(entry.choices ?? []).flatMap(({ options }) => options.slice(1).map(({ board }) => board)),
    ]);
    return entry.boards!.filter((board) => !inside.has(board));
  };

  it("makes 250 pages of them, each with an id of its own", () => {
    expect(next.map((entry) => pagesOf(entry).length)).toEqual([33, 55, 45, 41, 73, 2, 1]);
    const ids = next.flatMap((entry) => pagesOf(entry).map((board) => pageId(entry.topic, board)));
    expect(new Set(ids).size).toBe(250);
  });

  it("has eight choices, each between the plan and one idea", () => {
    const choices = next.flatMap((entry) => entry.choices ?? []);
    const boards = choices.map(({ options }) => options.map(({ board }) => board));
    expect(boards).toEqual([
      ["Azure", "AzureIdea"],
      ["Upcoming", "UpcomingIdea"],
      ["PopFixes", "PopFixesIdea"],
      ["PopBoard", "PopBoardIdea"],
      ["PopAsk", "PopNewsIdea"],
      ["PopGrid", "PopGridIdea"],
      ["PopStatus", "PopStatusIdea"],
      ["PrQueue", "PrQueueIdea"],
    ]);
    for (const { question, options } of choices) {
      expect(question).toMatch(/\?$/);
      expect(options.every(({ title, tradeoff }) => title && tradeoff)).toBe(true);
    }
  });

  it("puts a board of a folder in one pile only", () => {
    const named = sorted.flatMap((entry) => (entry.boards ?? []).map((board) => `${entry.folder} ${board}`));
    expect(named.filter((name, index) => named.indexOf(name) !== index)).toEqual([]);
    const rests = sorted.filter((entry) => !entry.boards).map((entry) => `${entry.topic} ${entry.folder}`);
    expect(new Set(rests).size).toBe(rests.length);
  });

  it("names only boards it has, in what it says about them", () => {
    for (const entry of sorted) {
      const about = [
        ...(entry.unsure ?? []).flatMap(({ boards }) => boards),
        ...Object.entries(entry.statesOf ?? {}).flat(),
        ...Object.keys(entry.becomes ?? {}),
        ...Object.keys(entry.parts ?? {}),
        ...(entry.choices ?? []).flatMap(({ options }) => options.map(({ board }) => board)),
      ];
      expect(about.filter((board) => !entry.boards?.includes(board))).toEqual([]);
    }
  });

  it("names boards and folders this checkout has, but for those on a branch", () => {
    const gone = sorted
      .filter((entry) => entry.folder && !entry.branch)
      .flatMap((entry) => [
        ...(entry.pictures ?? []),
        ...(entry.boards ?? [""]).map((board) => path.posix.join(entry.folder!, board && boardFile(board))),
      ])
      .filter((file) => !existsSync(path.join(ROOT, file)));
    expect(gone).toEqual([]);
  });
});

describe("the jobs", () => {
  const entries: SortedEntry[] = [
    {
      topic: "a",
      folder: "design/a",
      group: "First",
      wanted: "next",
      why: "The first round.",
      boards: ["One", "Two", "Alone", "Alike"],
      statesOf: { Two: "One" },
      choices: [
        {
          question: "Which?",
          options: [
            { board: "One", title: "One", tradeoff: "Small." },
            { board: "Alike", title: "Alike", tradeoff: "Large." },
          ],
        },
      ],
    },
    { topic: "a", folder: "design/a", group: "A", wanted: "dropped", why: "", boards: ["Old"] },
    { topic: "b", group: "Second", wanted: "next", why: "", boards: ["Three"], pictures: ["pics"] },
  ];
  const asked = (more: Partial<Asked> = {}): Asked => ({
    root: "/r",
    folders: { b: "/boards" },
    pictures: [],
    ...more,
  });

  it("are what is wanted, from the folder that was given for a topic", () => {
    const jobs = jobsOf(entries, asked());
    expect(jobs.map((job) => [job.group, job.folder])).toEqual([
      ["First", path.resolve("/r/design/a")],
      ["Second", path.resolve("/boards")],
    ]);
    expect(jobs[1]!.pictures).toEqual([path.resolve("/r/pics")]);
    expect(jobs[0]!.why).toBe("The first round.");
    expect(jobs[0]).not.toHaveProperty("wanted");
  });

  it("can be one topic, or some boards", () => {
    expect(jobsOf(entries, asked({ topic: "b" })).map((job) => job.group)).toEqual(["Second"]);
    const [one, ...more] = jobsOf(entries, asked({ boards: ["Alone"], group: "Elsewhere" }));
    expect(more).toEqual([]);
    expect([one!.group, one!.boards, one!.statesOf, one!.choices]).toEqual(["Elsewhere", ["Alone"], {}, []]);
    expect(jobsOf(entries, asked({ boards: ["Old"] }))).toEqual([]);
  });

  it("bring all that stands on a page along with one board of it", () => {
    for (const board of ["One", "Two", "Alike"]) {
      const [job] = jobsOf(entries, asked({ boards: [board] }));
      expect(job!.boards).toEqual(["One", "Two", "Alike"]);
      expect(job!.statesOf).toEqual({ Two: "One" });
      expect(job!.choices).toHaveLength(1);
    }
  });

  it("say what is missing", () => {
    expect(() => jobsOf(entries, asked({ topic: "c" }))).toThrow("no topic “c”. It has a, b");
    expect(() => jobsOf(entries, asked({ folders: {} }))).toThrow("b: say where its boards are");
  });
});

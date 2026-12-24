import { describe, expect, it } from "vitest";
import type { CommitSheet } from "@/platform/ipc";
import { ORDER_FLOW, ORDER_SERVICE, ORDER_TESTS } from "../../sample/changes";
import { parsePatch } from "../patch";
import { longWhy, shortWhy } from "./reasons";
import {
  askedFile,
  counterOf,
  filesIn,
  leavingOf,
  leftOutIn,
  nextOf,
  rowsOf,
  secretLines,
  secretText,
  sheetLine,
  sinceOf,
  withoutLeaving,
} from "./sheet";
import {
  API_TEST,
  BUNDLE,
  ENV,
  file,
  left,
  leftFiles,
  MAPPER,
  PICTURE,
  secretAt,
  SETTINGS,
  SHOP,
  sheetOf,
} from "./__tests__/testSheet";
import { mayReadBefore, textsOf } from "./texts";

const places = (sheet: CommitSheet) => rowsOf(sheet).map((r) => [r.group, r.name]);
const eitherWay = () => left(SETTINGS, { reason: "eitherWay", why: "A fixed clock" });
const asks = () => sheetOf({ state: "asks", decision: "commit-1", left: [left(PICTURE), eitherWay()] });

describe("rowsOf", () => {
  it("lists the commits, then what is left out", () => {
    const rows = rowsOf(sheetOf());
    expect(rows.map((r) => [r.group, r.path, r.commit])).toEqual([
      ["commit", ORDER_SERVICE, "7c1e04c"],
      ["commit", ORDER_TESTS, "7c1e04c"],
      ["commit", ORDER_FLOW, "7c1e04d"],
      ...[MAPPER, SHOP, ENV, PICTURE, BUNDLE].map((path) => ["left", path, null]),
    ]);
  });

  it("puts what waits for the person first and what is being added after the commits", () => {
    const sheet = asks();
    expect(places(sheet)).toEqual([
      ["waits", "appsettings.Development.json"],
      ["commit", "OrderService.cs"],
      ["commit", "OrderServiceShould.cs"],
      ["commit", "place-an-order.http"],
      ["left", "refused-order.png"],
    ]);
    const adding = { ...sheet, left: [left(PICTURE, { decision: "included" })], adding: [PICTURE], decision: null };
    expect(places(adding).at(-1)).toEqual(["adding", "refused-order.png"]);
  });

  it("has a second file that could go either way wait too, though one is asked about at a time", () => {
    const sheet = { ...asks(), left: [eitherWay(), left(MAPPER, { reason: "eitherWay" })] };
    expect(askedFile(sheet)?.file.path).toBe(SETTINGS);
    expect(rowsOf(sheet).filter((r) => r.group === "waits")).toHaveLength(2);
  });

  it("holds back for the file with the secret, not for one that is only named like one", () => {
    const named = left(ENV, { reason: "secret", secrets: [secretAt(0, { kind: "fileName" })] });
    const api = left(API_TEST, { reason: "secret", why: "Holds a key", secrets: [secretAt(8)] });
    const sheet = sheetOf({ state: "heldBack", decision: "commit-2", commits: [], left: [named, api] });
    expect(places(sheet)).toEqual([
      ["waits", "OrderApiShould.cs"],
      ["left", ".env.test"],
    ]);
  });

  it("has only the files to sort while they are sorted", () => {
    const sorting = [file(ORDER_SERVICE), file(MAPPER)];
    const sheet = sheetOf({ state: "sorting", sorting });
    expect(rowsOf(sheet).map((r) => r.group)).toEqual(["sorting", "sorting"]);
    expect(filesIn(sheet)).toBe(2);
  });

  it("drops a file that was moved away or discarded", () => {
    const gone = [left(MAPPER, { decision: "moved", movedTo: 58 }), left(PICTURE, { decision: "discarded" })];
    expect(rowsOf(sheetOf({ left: gone })).filter((r) => r.group === "left")).toEqual([]);
  });

  it("counts a file of two commits once", () => {
    const { commits } = sheetOf();
    const twice = commits.map((c) => ({ ...c, files: [file(ORDER_SERVICE)] }));
    expect(filesIn(sheetOf({ commits: twice }))).toBe(1);
    expect(filesIn(sheetOf())).toBe(3);
  });
});

describe("the counter", () => {
  it("counts the kept files and the left ones by themselves", () => {
    const rows = rowsOf(sheetOf());
    expect([0, 2, 3, 7].map((i) => counterOf(rows, i))).toEqual([
      "Kept, 1/3 files",
      "Kept, 3/3 files",
      "Left out, 1/5 files",
      "Left out, 5/5 files",
    ]);
  });

  it("counts among all where a file waits", () => {
    const rows = rowsOf(asks());
    expect([0, 1].map((i) => counterOf(rows, i))).toEqual(["File 1/5", "Kept, 1/3 files"]);
  });
});

it("goes on with the next file of the same list, else with the one before", () => {
  const rows = rowsOf(sheetOf());
  expect(nextOf(rows, 0)?.path).toBe(ORDER_TESTS);
  expect(nextOf(rows, 2)?.path).toBe(ORDER_TESTS);
  expect(nextOf(rows, 7)?.path).toBe(PICTURE);
  expect(nextOf(rowsOf(asks()), 0)).toBeUndefined();
});

describe("sheetLine", () => {
  const said = (sheet: CommitSheet) => sheetLine(sheet)?.text;
  it("says in each state what there is", () => {
    expect(sheetLine(null)).toBeNull();
    expect(sheetLine(sheetOf())).toEqual({ text: "2 commits, 5 left out", open: null });
    // What waits for the person is what the words lead to.
    expect(sheetLine(asks())).toEqual({ text: "2 commits, 1 to decide, 1 left out", open: SETTINGS });
    const secret = left(API_TEST, { reason: "secret", secrets: [secretAt(8)] });
    expect(said(sheetOf({ state: "heldBack", decision: "d", commits: [], left: [secret] }))).toBe("1 file held back");
    expect(said(sheetOf({ state: "sorting", sorting: [file(MAPPER), file(SHOP)] }))).toBe("Sorting 2 files");
    const adding = sheetOf({ left: [left(MAPPER, { decision: "included" })], adding: [MAPPER] });
    expect(said(adding)).toBe("2 commits, 1 more being added");
  });
});

describe("a secret", () => {
  it("is on the line that an editor shows: the host counts from 0", () => {
    expect(secretLines([secretAt(8), secretAt(0), secretAt(8), secretAt(3, { kind: "fileName" })])).toEqual([1, 9]);
  });

  it("is told by its line and kind, never by its letters", () => {
    const text = (...secrets: ReturnType<typeof secretAt>[]) => secretText(left(ENV, { reason: "secret", secrets }));
    const texts = [
      text(secretAt(1)),
      text(secretAt(1, { kind: "password" })),
      text(secretAt(1, { kind: "looksRandom" })),
      text(secretAt(1), secretAt(4)),
      text(secretAt(0, { kind: "fileName" })),
    ];
    expect(texts).toEqual([
      "Line 2 holds a key. It was never in a commit.",
      "Line 2 holds a password. It was never in a commit.",
      "Line 2 looks like it holds a secret. It was never in a commit.",
      "Lines 2, 5 hold secrets. They were never in a commit.",
      "Files with this name often hold secrets. It was never in a commit.",
    ]);
    expect(texts.join()).not.toMatch(/EXAM|•/);
  });
});

it("says that the key goes first, unless it is none", () => {
  const adding = (decision: "included" | null) => {
    const file = left(API_TEST, { reason: "secret", secrets: [secretAt(8)], decision });
    return longWhy(rowsOf(sheetOf({ commits: [], left: [file], adding: [API_TEST] }))[0]!);
  };
  expect(adding(null)).toMatch(/^The Builder moves the key out of the file first/);
  expect(adding("included")).toBe("It gets a commit of its own.");
});

describe("a file on its way out of a commit", () => {
  const sheet = sheetOf();
  const leaving = [{ path: ORDER_FLOW, since: sinceOf(sheet) }];

  it("stands with what is left out at once, and its empty commit is gone", () => {
    const now = withoutLeaving(sheet, leavingOf(sheet, leaving));
    expect(now.commits.map((c) => c.commit)).toEqual(["7c1e04c"]);
    const row = rowsOf(now).find((r) => r.path === ORDER_FLOW)!;
    expect([row.group, shortWhy(row), longWhy(row)]).toEqual(["left", "You left it out", "It stays in the folder."]);
  });

  it("is where the sheet says once the commits are new, or when it could not be done", () => {
    const { commits } = sheet;
    expect(leavingOf({ ...sheet, commits: commits.map((c) => ({ ...c, commit: `${c.commit}0` })) }, leaving)).toEqual(
      [],
    );
    expect(leavingOf({ ...sheet, note: "It could not be left out." }, leaving)).toEqual([]);
  });
});

it("keeps what a file is when the person leaves it out again", () => {
  const why = (reason: "yours" | "generated" | "onlySpaces") => {
    const sheet = sheetOf({ left: [left("a.cs", { reason, why: "Your edit, 14:20", decision: "leftOut" })] });
    return longWhy(rowsOf(sheet).find((r) => r.path === "a.cs")!);
  };
  const row = rowsOf(sheetOf({ left: [left("a.cs", { reason: "yours", decision: "leftOut" })] })).at(-1)!;
  expect(shortWhy(row)).not.toBe("You left it out");
  expect(why("yours")).toBe("It stays in the folder.");
  expect(why("generated")).toContain("Your edit, 14:20");
  expect(why("onlySpaces")).toBe("It stays in the folder.");
});

it("counts what is left out as the list does", () => {
  const sheet = sheetOf();
  expect(leftOutIn(sheet)).toBe(rowsOf(sheet).filter((r) => r.group === "left").length);
  expect(leftOutIn(sheet)).toBe(5);
});

it("ends every reason with one full stop", () => {
  const rows = rowsOf(sheetOf({ left: [...leftFiles(), left("a.cs", { why: "Not needed." })] }));
  const of = (path: string) => longWhy(rows.find((r) => r.path === path)!);
  expect(of(MAPPER)).toBe("Only reformatted.");
  expect(of("a.cs")).toBe("Not needed.");
});

describe("the texts of a file that is in no commit", () => {
  const patch = (...lines: string[]) =>
    parsePatch(["diff --git a/a.cs b/a.cs", "--- a/a.cs", "+++ b/a.cs", ...lines].join("\n"))[0]!;
  const changed = patch("@@ -3,3 +3,3 @@", " three", "-four", "+4", " five");
  const before = "one\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix\r\n";

  it("are whole with the file before the change", () => {
    expect(textsOf(changed, before)).toEqual({
      left: "one\ntwo\nthree\nfour\nfive\nsix\n",
      right: "one\ntwo\nthree\n4\nfive\nsix\n",
    });
  });

  it("keep their line numbers without it, or when it is another text", () => {
    const right = "…\n…\nthree\n4\nfive";
    expect(textsOf(changed).right).toBe(right);
    expect(textsOf(changed, "something else").right).toBe(right);
  });

  it("are never filled up where the host masked a secret", () => {
    const masked = patch("@@ -3,1 +3,2 @@", " three", `+KEY=EXAM${"•".repeat(8)}`);
    expect([mayReadBefore(changed), mayReadBefore(masked)]).toEqual([true, false]);
  });
});

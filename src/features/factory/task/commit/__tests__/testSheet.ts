/** A sheet of CRT-733 for the tests: two commits, and one file for each reason to leave one out. */
import type { CommitSheet, LeftFile, SecretFound, SheetFile } from "@/platform/ipc";
import { ORDER_FLOW, ORDER_SERVICE, ORDER_TESTS } from "../../../sample/changes";

export const file = (path: string, over: Partial<SheetFile> = {}): SheetFile => ({
  path,
  from: null,
  state: "modified",
  added: 3,
  removed: 1,
  ...over,
});

export const left = (path: string, over: Partial<LeftFile> = {}, of: Partial<SheetFile> = {}): LeftFile => ({
  file: file(path, of),
  reason: "notPartOfTask",
  why: "Only reformatted",
  by: null,
  secrets: [],
  decision: null,
  canDiscard: true,
  movedTo: null,
  ...over,
});

/** `line` as the host counts: from 0. */
export const secretAt = (line: number, over: Partial<SecretFound> = {}): SecretFound => ({
  line,
  masked: `EXAM${"•".repeat(8)}`,
  kind: "token",
  print: `print-${line}`,
  ...over,
});

export const MAPPER = "src/Orders/OrderMapper.cs";
export const SHOP = "src/Shops/Shop.cs";
export const ENV = ".env.test";
export const PICTURE = "test-results/refused-order.png";
export const BUNDLE = "web/dist/app.js";
export const SETTINGS = "src/Orders/appsettings.Development.json";
export const API_TEST = "tests/Orders/OrderApiShould.cs";

export const leftFiles = (): LeftFile[] => [
  left(MAPPER, { reason: "onlySpaces" }),
  left(SHOP, { reason: "yours", why: "You changed it yourself", by: "You", canDiscard: false }),
  left(ENV, { reason: "secret", why: "Holds a key", secrets: [secretAt(1)] }, { state: "added" }),
  left(PICTURE, { reason: "made", why: "A picture of a trial" }, { state: "added" }),
  left(BUNDLE, { reason: "generated", why: "Build output, 1.4 MB" }),
];

export const sheetOf = (over: Partial<CommitSheet> = {}): CommitSheet => ({
  state: "ready",
  candidate: "B",
  commits: [
    {
      commit: "7c1e04c",
      subject: "CRT-733 Refuse orders once the shop has closed",
      body: "The clock is read once.",
      files: [file(ORDER_SERVICE), file(ORDER_TESTS)],
      pushed: false,
    },
    {
      commit: "7c1e04d",
      subject: "CRT-733 Try closing time in the order flow",
      body: null,
      files: [file(ORDER_FLOW)],
      pushed: false,
    },
  ],
  left: leftFiles(),
  sorting: [],
  adding: [],
  decision: null,
  note: null,
  undo: null,
  pushed: false,
  atMs: 1,
  ...over,
});

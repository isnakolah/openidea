/** The tests of a task as the Run tool window shows a run, each with the check it proves, and the checks no test proves. */
import type { CandidateState, CheckState, FactorySnapshot, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import type { RecordedLocation, RecordedRun, RecordedTest, RecordedTestReader } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { runOf, type RunLog } from "./log";
import type { PatchFile } from "./patch";
import { checkState, currentCandidate } from "./places";
import { roleOf } from "../shared/ui";
import { nameIn } from "./usageWords";

/** A test run a check has as proof. */
export interface ReadRun {
  proof: Proof;
  log: RunLog;
  /** The folder the command went to first, from where it started; "" when it stayed. */
  dir: string;
  recorded: RecordedRun;
}

type TestStatus = RecordedTest["status"];

export interface TestRow {
  kind: "test";
  key: string;
  name: string;
  test: RecordedTest;
  run: ReadRun;
  /** A group's is what the tests shown in it say. */
  status: TestStatus;
  /** The checks it proves. */
  checks: TaskCheck[];
  /** The task's change adds this test. */
  added: boolean;
  children: (TestRow | MoreRow)[];
}
/** A check with no test in the runs, or one that ended otherwise than its test did. */
export interface CheckRow {
  kind: "check";
  key: string;
  name: string;
  check: TaskCheck;
  state: CheckState;
  children: [];
}
/** The rest of a long list. */
export interface MoreRow {
  kind: "more";
  key: string;
  count: number;
  of: "tests" | "classes" | "files" | null;
  status: TestStatus;
  children: TestRow[];
}
export type Row = CheckRow | TestRow | MoreRow;

const CD = /^\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))\s*(?:&&|;)/;

/** `null` for a log that is no run of the factory, or one that shows no tests. */
export function readRun(proof: Proof, text: string, reader: RecordedTestReader): ReadRun | null {
  const log = runOf(text);
  if (!log) return null;
  const code = /^exit code (-?\d+)/.exec(log.result);
  const recorded = reader.read(log.command, log.output, code ? Number(code[1]) : null);
  if (!recorded.tests.length) return null;
  const cd = CD.exec(log.command);
  const dir = (cd?.[1] ?? cd?.[2] ?? cd?.[3] ?? "").replace(/^\.\//, "").replace(/\/+$/, "");
  return { proof, log, dir: dir === "." ? "" : dir, recorded };
}

/** Words alone: `tests/notes.test.js › adds a note` and `tests/notes.test.js > adds a note` are one test. */
const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The tests `named` means: a file with all of its tests, a suite or one test. */
export function testsNamed(tests: readonly RecordedTest[], named: string): RecordedTest[] {
  const want = words(named);
  if (!want) return [];
  return tests.flatMap((t) => {
    const whole = words(t.path.join(" "));
    // A run in a folder of the project prints its files without that folder.
    const same = whole === want || whole.endsWith(` ${want}`) || (!!whole && want.endsWith(` ${whole}`));
    return same ? [t] : testsNamed(t.children, named);
  });
}

const leavesOf = (tests: readonly RecordedTest[]): RecordedTest[] =>
  tests.flatMap((t) => (t.children.length ? leavesOf(t.children) : [t]));

const firstFailed = (tests: readonly RecordedTest[]): RecordedTest | undefined =>
  leavesOf(tests).find((t) => t.status === "failed") ?? tests.find((t) => t.status === "failed");

const logsOf = (check: TaskCheck) => check.proof.filter((p) => p.kind === "log" && p.available).reverse();

/** The checks as they stand for the newest candidate. */
export const checksNow = (detail: TaskDetail): { check: TaskCheck; state: CheckState }[] => {
  const letter = currentCandidate(detail)?.letter;
  return detail.checks.map((check) => ({ check, state: checkState(check, letter) }));
};

/** The digests of the runs the checks have as proof, each once. */
export const runsOf = (detail: TaskDetail): string[] => [
  ...new Set(
    checksNow(detail).flatMap(({ check, state }) => (state === "notRun" ? [] : logsOf(check).map((p) => p.digest))),
  ),
];

/** The run that shows how a check went, and which of its tests did. */
function provenBy(check: TaskCheck, state: CheckState, runs: ReadonlyMap<string, ReadRun>) {
  const found = logsOf(check)
    .flatMap((p) => runs.get(p.digest) ?? [])
    .map((run) => {
      const { tests } = run.recorded;
      // A check that names no test is proven by a run of a single one.
      return { run, tests: check.test ? testsNamed(tests, check.test) : leavesOf(tests).length === 1 ? tests : [] };
    })
    .filter((f) => f.tests.length > 0);
  return (state === "failed" && found.find((f) => firstFailed(f.tests))) || found[0];
}

const ORDER: Record<CheckState, number> = { failed: 0, running: 1, noRunner: 2, notRun: 3, passed: 4 };

/** The runs of the newest candidate, the newest first. */
function runsNow(detail: TaskDetail, runs: ReadonlyMap<string, ReadRun>): ReadRun[] {
  const checks = checksNow(detail)
    .filter((c) => c.state !== "notRun")
    .map((c) => c.check)
    .sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0));
  return [...new Set(checks.flatMap((c) => logsOf(c).flatMap((p) => runs.get(p.digest) ?? [])))];
}

interface Merged {
  test: RecordedTest;
  run: ReadRun;
  /** It failed without a failed test in it: its setup did. */
  hurt: boolean;
  inside: Map<string, Merged>;
}

/** Puts `tests` into `into`, those that `from` takes from this run. */
function merge(
  into: Map<string, Merged>,
  tests: readonly RecordedTest[],
  run: ReadRun,
  from: ReadonlyMap<string, ReadRun>,
) {
  for (const test of tests) {
    const group = test.children.length > 0;
    if (!group && from.get(test.id) !== run) continue;
    let node = into.get(test.id);
    if (!node) {
      const hurt = group && test.status === "failed" && !leavesOf(test.children).some((t) => t.status === "failed");
      node = { test, run, hurt, inside: new Map() };
      into.set(test.id, node);
    }
    merge(node.inside, test.children, run, from);
    if (group && !node.inside.size && !node.hurt) into.delete(test.id);
  }
}

/** What a group says is what the tests shown in it say. */
function statusOf(rows: readonly { status: TestStatus }[]): TestStatus {
  const has = (status: TestStatus) => rows.some((r) => r.status === status);
  return has("failed") ? "failed" : has(null) ? null : has("passed") ? "passed" : "skipped";
}

/** `Acme.Orders.Tests.OrderServiceShould` by the name of the class. */
const shortName = (name: string) => /^(?:[\w$]+\.)+([A-Z][\w$+]*)$/.exec(name)?.[1] ?? name;

function testRows(
  nodes: ReadonlyMap<string, Merged>,
  proves: ReadonlyMap<string, TaskCheck[]>,
  added: (test: RecordedTest) => boolean,
  above: TaskCheck[] = [],
): TestRow[] {
  return [...nodes.values()].map(({ test, run, hurt, inside }) => {
    const checks = [...new Set([...above, ...(proves.get(test.id) ?? [])])];
    const children = testRows(inside, proves, added, checks);
    return {
      kind: "test",
      key: `test:${test.id}`,
      name: test.children.length ? shortName(test.name) : test.name,
      test,
      run,
      status: hurt ? "failed" : children.length ? statusOf(children) : test.status,
      checks,
      added: !test.children.length && added(test),
      children,
    };
  });
}

/** Whether a row is about this task: it failed, the task added it or it proves one of its checks. */
export const matters = (row: Row): boolean =>
  row.kind === "test" &&
  (row.status === "failed" || row.added || row.checks.length > 0 || row.children.some((c) => matters(c)));

/** A list longer than this shows what is about the task and a few more, the rest in one row. */
const LONG = 8;
const SHOWN = { tests: 4, groups: 5 };

function kindOf(rows: readonly TestRow[]): MoreRow["of"] {
  if (rows.every((r) => !r.children.length)) return "tests";
  if (rows.every((r) => /[^.]\.\w{1,5}$/.test(r.name) && !/\.[A-Z]\w*$/.test(r.name))) return "files";
  return rows.every((r) => /^[A-Z][\w$+]*$/.test(r.name)) ? "classes" : null;
}

function folded(rows: readonly TestRow[], within: string): (TestRow | MoreRow)[] {
  const inside = rows.map((r) => ({ ...r, children: folded(r.children as TestRow[], r.key) }));
  if (inside.length <= LONG) return inside;
  const keep = new Set(inside.filter(matters));
  const most = inside.some((r) => r.children.length) ? SHOWN.groups : SHOWN.tests;
  for (const row of inside) if (keep.size < most) keep.add(row);
  const rest = inside.filter((r) => !keep.has(r));
  if (rest.length < 2) return inside;
  return [
    ...inside.filter((r) => keep.has(r)),
    {
      kind: "more",
      key: `more:${within}`,
      count: rest.length,
      of: kindOf(rest),
      status: statusOf(rest),
      children: rest,
    },
  ];
}

const withoutPassed = (rows: readonly TestRow[]): TestRow[] =>
  rows.flatMap((r) => (r.status === "passed" ? [] : [{ ...r, children: withoutPassed(r.children as TestRow[]) }]));

/** Whether a check stands as its tests ended; one that has not run says nothing yet. */
const agrees = (state: CheckState, tests: readonly RecordedTest[]) =>
  state === "notRun" || state === (firstFailed(tests) ? "failed" : "passed");

/**
 * The checks that no test speaks for, then the tests of the runs, what failed first. A test that several
 * runs had is shown once, as the newest shows it. `passed`: whether what passed is shown too.
 */
export function rowsOf(
  detail: TaskDetail,
  runs: ReadonlyMap<string, ReadRun>,
  { added = () => false, passed = true }: { added?: (test: RecordedTest) => boolean; passed?: boolean } = {},
): Row[] {
  const newest = runsNow(detail, runs);
  const from = new Map<string, ReadRun>();
  const proves = new Map<string, TaskCheck[]>();
  const alone: CheckRow[] = [];
  for (const { check, state } of checksNow(detail).sort((a, b) => ORDER[a.state] - ORDER[b.state])) {
    const proven =
      state === "notRun"
        ? newest
            .map((run) => ({ run, tests: check.test ? testsNamed(run.recorded.tests, check.test) : [] }))
            .find((f) => f.tests.length > 0)
        : provenBy(check, state, runs);
    if (proven && state !== "notRun")
      for (const t of leavesOf(proven.tests)) if (!from.has(t.id)) from.set(t.id, proven.run);
    if (proven && agrees(state, proven.tests))
      for (const t of proven.tests) proves.set(t.id, [...(proves.get(t.id) ?? []), check]);
    else alone.push({ kind: "check", key: `check:${check.id}`, name: check.text, check, state, children: [] });
  }
  const merged = new Map<string, Merged>();
  for (const run of newest) for (const t of leavesOf(run.recorded.tests)) if (!from.has(t.id)) from.set(t.id, run);
  for (const run of newest) merge(merged, run.recorded.tests, run, from);
  const every = testRows(merged, proves, added);
  const rank = (r: TestRow) => (r.status === "failed" ? 0 : matters(r) ? 1 : 2);
  const tests = (passed ? every : withoutPassed(every)).sort((a, b) => rank(a) - rank(b));
  return [...(passed ? alone : alone.filter((r) => r.state !== "passed")), ...folded(tests, "")];
}

/** The tests of a row, itself when it is one. */
export const leafRows = (row: Row): TestRow[] =>
  row.kind === "test" && !row.children.length ? [row] : row.children.flatMap((c) => leafRows(c));

export const failedRow = (rows: readonly Row[]): TestRow | undefined =>
  rows.flatMap(leafRows).find((r) => r.status === "failed");

/** The row that shows how a check stands: the test that failed, else the test or the file it names, else its own. */
export function rowForCheck(rows: readonly Row[], check: string): Row | undefined {
  const own = rows.find((r) => r.kind === "check" && r.check.id === check);
  if (own) return own;
  const about: TestRow[] = [];
  const visit = (row: Row) => {
    if (row.kind === "test" && row.checks.some((c) => c.id === check)) about.push(row);
    row.children.forEach(visit);
  };
  rows.forEach(visit);
  return about.find((r) => !r.children.length && r.status === "failed") ?? about[0];
}

/** What the view shows until something is picked: what failed, else what is about the task. */
export const firstRow = (rows: readonly Row[]): Row | undefined =>
  failedRow(rows) ??
  rows.find((r) => r.kind === "check" && r.state === "failed") ??
  rows.flatMap(leafRows).find(matters) ??
  rows[0];

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Tells the tests a change adds: their name is declared on a line it adds and on none it takes away. */
export function addedTests(change: readonly PatchFile[]): (test: RecordedTest) => boolean {
  const files = change.map((f) => {
    const text = (kind: "added" | "removed") =>
      f.hunks.flatMap((h) => h.lines.filter((l) => l.kind === kind).map((l) => l.text)).join("\n");
    return { path: f.path, added: text("added"), removed: text("removed") };
  });
  return (test) => {
    // One case of a parameterized test is as new as the test.
    const name = test.name.replace(/(\S)[([].*$/s, "$1");
    if (!name) return false;
    const [first = ""] = test.path;
    // The outermost group is a file for some runners, a class or a package for others.
    const file = /[/\\]|\.(?:[cm]?[jt]sx?|py|rb|php)$/.test(first) ? first.replace(/\\/g, "/") : null;
    const declared = new RegExp(`(["'\`])${escaped(name)}\\1|(?:^|\\W)${escaped(name)}\\s*[(<]`, "m");
    const has = (text: string) => text.includes(name) && declared.test(text);
    const mine = files.filter(
      (f) => !file || f.path === file || f.path.endsWith(`/${file}`) || file.endsWith(`/${f.path}`),
    );
    return mine.some((f) => has(f.added)) && !mine.some((f) => has(f.removed));
  };
}

export function countOf(rows: readonly Row[]): { passed: number; failed: number; total: number } {
  const all = rows.flatMap(leafRows);
  return {
    passed: all.filter((r) => r.status === "passed").length,
    failed: all.filter((r) => r.status === "failed").length,
    total: all.length,
  };
}

export const rowWith = (rows: readonly Row[], key: string): Row | undefined => {
  for (const row of rows) {
    if (row.key === key) return row;
    const inside = rowWith(row.children, key);
    if (inside) return inside;
  }
  return undefined;
};

/** Passed and all checks of the newest candidate: what the tab of the view says. */
export function tallyOf(detail: TaskDetail): { passed: number; failed: number; total: number } {
  const states = checksNow(detail).map((c) => c.state);
  return {
    passed: states.filter((s) => s === "passed").length,
    failed: states.filter((s) => s === "failed").length,
    total: states.length,
  };
}

const RUNNABLE: readonly CandidateState[] = ["testing", "passed"];

/** Whether the factory would run checks again now, by the rules it refuses with. */
export function canRunAgain(detail: TaskDetail, factory: FactorySnapshot | null | undefined): boolean {
  const candidate = currentCandidate(detail);
  if (!candidate || !detail.checks.length || !factory?.host.connected) return false;
  if (detail.card.state === "testing") return RUNNABLE.includes(candidate.state);
  const asks = [...factory.decisions, ...detail.decisions].some(
    (d) => d.task === detail.card.id && d.state === "waiting" && d.kind === "result",
  );
  return detail.card.state === "needsYou" && candidate.state === "passed" && asks;
}

/** Where the files of a task are. */
export interface Files {
  /** The project in the task's checkout, or this window's project. */
  root: string;
  /** The top of that checkout. */
  top: string;
  /** Checkouts the runs were made in; their paths mean the same file here. */
  others: string[];
}

export function filesOf(detail: TaskDetail, project: string, folder = ""): Files {
  const { state, path } = detail.workspace;
  const root = (state === "ready" && path) || project;
  const top = folder && root.endsWith(`/${folder}`) ? root.slice(0, -folder.length - 1) : root;
  return { root, top, others: detail.people.flatMap((p) => p.worktree ?? []) };
}

/** `root` with `path`, its `.` and `..` followed. */
function joined(root: string, path: string): string {
  const out = root.split("/");
  for (const part of path.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

/** The files a printed path may mean, the likeliest first. */
export function pathsOf(files: Files, path: string, dir = ""): string[] {
  const plain = path.replace(/\\/g, "/").replace(/^file:\/\//, "");
  if (/^(?:\/|[A-Za-z]:\/)/.test(plain)) {
    const there = files.others.find((w) => plain.startsWith(`${w}/`));
    const rest = there && plain.slice(there.length + 1);
    return rest ? [...new Set([joined(files.top, rest), joined(files.root, rest), plain])] : [plain];
  }
  return [
    ...new Set([
      joined(files.root, plain),
      ...(dir && !dir.startsWith("/") ? [joined(files.root, `${dir}/${plain}`)] : []),
      joined(files.top, plain),
    ]),
  ];
}

export interface FoundFile {
  path: string;
  text: string;
  /** 0-based; `null` when the place names no line and the test isn't found in the text. */
  line: number | null;
}

/** Where a test is: what its runner printed, else its file. */
export const placeOf = (test: RecordedTest): RecordedLocation | null =>
  test.location ??
  (/\.\w+$/.test(test.path[0] ?? "") && test.path.length > 1
    ? { path: test.path[0]!, resolve: "path", test: test.path.slice(1) }
    : null);

/** Reads the file a printed place names, when its path says which one it is. */
export async function findFile(files: Files, place: RecordedLocation, dir: string): Promise<FoundFile | null> {
  if (place.resolve !== "path") return null;
  for (const path of pathsOf(files, place.path, dir)) {
    // oxlint-disable-next-line no-await-in-loop -- the first one that is there is the file
    const text = await factoryClient()
      .readFile(path)
      .catch(() => null);
    if (text === null) continue;
    const name = place.test?.at(-1);
    const at = place.line ? place.line - 1 : name ? text.split("\n").findIndex((l) => l.includes(name)) : -1;
    return { path, text, line: at < 0 ? null : at };
  }
  return null;
}

const FRAME = /^\s*(?:at |❯ |→ )/;
const VALUE = /^\s*(?:[-+]\s*)?(?:Expected|Actual|Received|But was)\s*:/i;

/**
 * What a test printed without what is shown beside it: both values of a comparison, and of its stack the
 * line it failed at and what is in no file.
 */
export function messageOf(test: RecordedTest, links: RecordedTestReader["links"]): string[] {
  const { comparison, location } = test;
  const values = new Set(
    comparison ? [comparison.expected, comparison.actual].flatMap((v) => v.split("\n").map((l) => l.trim())) : [],
  );
  const kept = test.output.filter((line) => {
    if (comparison && (VALUE.test(line) || values.has(line.trim()))) return !line.trim();
    if (!FRAME.test(line)) return true;
    const files = links(line);
    return files.some((f) => f.location.path !== location?.path || f.location.line !== location.line);
  });
  const text = kept.filter((line, i) => line.trim() || kept[i - 1]?.trim());
  while (text.length && !text.at(-1)!.trim()) text.pop();
  const indent = Math.min(...text.filter((l) => l.trim()).map(indentOf));
  return text.map((l) => l.slice(indent));
}

const indentOf = (line: string) => /^\s*/.exec(line)![0].length;
/** An attribute, annotation or decorator above a test. */
const MARK = /^\s*(?:\[|@|#\[)/;
/** A longer test shows only what is around the line. */
const WHOLE = 30;

/** The lines of the test called `name` with its attributes; around `line` when it is long or stands elsewhere. */
export function windowOf(text: string, line: number, name: string): { from: number; to: number } {
  const lines = text.split("\n");
  const last = lines.length - 1;
  const plain = name.replace(/(\S)[([].*$/s, "$1");
  let begins = -1;
  for (let i = Math.min(line, last); i >= Math.max(0, line - 200) && begins < 0; i--)
    if (lines[i]!.includes(plain)) begins = i;
  if (begins < 0) return { from: Math.max(0, line - 5), to: Math.min(last, line + 4) };
  const indent = indentOf(lines[begins]!);
  let ends = begins;
  for (let i = begins + 1; i <= last; i++) {
    const at = lines[i]!;
    if (!at.trim() || /^\s*\{\s*$/.test(at)) continue;
    if (indentOf(at) <= indent) {
      // A closing bracket is the test's own last line.
      if (/^\s*[)}\]]/.test(at) || /^\s*end\b/.test(at)) ends = i;
      break;
    }
    ends = i;
  }
  let from = begins;
  while (from > 0 && MARK.test(lines[from - 1]!)) from--;
  if (ends < line) ends = Math.min(last, line + 3);
  if (ends - from < WHOLE) return { from, to: ends };
  return { from: Math.max(from, line - 12), to: Math.min(ends, line + 6) };
}

/** "Tester", or "Tester 2" when more than one of them tried the checks. */
export function whoIn({ people, checks }: TaskDetail, name: string): string {
  const names = new Set([name, ...people.map((p) => p.name), ...checks.flatMap((c) => c.by ?? [])]);
  return nameIn(
    [...names].map((member) => ({ member, role: roleOf(member) })),
    name,
  );
}

/** The checks of a task as a tree: each check with the tests that prove it, then the other tests of the same runs. */
import type { CandidateState, CheckState, FactorySnapshot, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import type { RecordedLocation, RecordedRun, RecordedTest, RecordedTestReader } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { runOf, type RunLog } from "./log";
import { checkState, currentCandidate } from "./places";

/** A test run a check has as proof. */
export interface ReadRun {
  proof: Proof;
  log: RunLog;
  /** The folder the command went to first, from where it started; "" when it stayed. */
  dir: string;
  recorded: RecordedRun;
}

interface TestRow {
  kind: "test";
  key: string;
  test: RecordedTest;
  run: ReadRun;
  /** The check it proves. */
  check: TaskCheck | null;
  children: TestRow[];
}
export interface CheckRow {
  kind: "check";
  key: string;
  check: TaskCheck;
  state: CheckState;
  run: ReadRun | null;
  children: TestRow[];
}
export type Row = CheckRow | TestRow;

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

export const leavesOf = (tests: readonly RecordedTest[]): RecordedTest[] =>
  tests.flatMap((t) => (t.children.length ? leavesOf(t.children) : [t]));

export const firstFailed = (tests: readonly RecordedTest[]): RecordedTest | undefined =>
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
function provenBy(check: TaskCheck, state: CheckState, runs: ReadonlyMap<string, ReadRun>, shared: Set<string>) {
  const mine = logsOf(check).flatMap((p) => runs.get(p.digest) ?? []);
  const found = mine.map((run) => {
    const named = check.test ? testsNamed(run.recorded.tests, check.test) : [];
    return { run, tests: named.length || shared.has(run.proof.digest) ? named : run.recorded.tests };
  });
  return (
    (state === "failed" && found.find((f) => firstFailed(f.tests))) || found.find((f) => f.tests.length) || found[0]
  );
}

const ORDER: Record<CheckState, number> = { failed: 0, running: 1, noRunner: 2, notRun: 3, passed: 4 };

const testRows = (tests: readonly RecordedTest[], run: ReadRun, check: TaskCheck | null): TestRow[] =>
  tests.map((test) => ({
    kind: "test",
    key: `${check?.id ?? "other"}:${run.proof.digest}:${test.id}`,
    test,
    run,
    check,
    children: testRows(test.children, run, check),
  }));

/** `tests` without those in `taken`, and without the groups that leaves empty. */
const without = (tests: readonly RecordedTest[], taken: ReadonlySet<string>): RecordedTest[] =>
  tests.flatMap((t) => {
    if (taken.has(t.id)) return [];
    if (!t.children.length) return [t];
    const children = without(t.children, taken);
    return children.length ? [{ ...t, children }] : [];
  });

const failing = (rows: readonly TestRow[]): TestRow[] =>
  rows.flatMap((r) => {
    if (r.test.status === "passed") return [];
    const children = failing(r.children);
    // A file whose failed test stands under its check has nothing left to show.
    return r.children.length && !children.length ? [] : [{ ...r, children }];
  });

/** What failed first, then in the order of the task; `passed`: whether what passed is shown too. */
export function rowsOf(detail: TaskDetail, runs: ReadonlyMap<string, ReadRun>, passed = true): Row[] {
  const now = checksNow(detail);
  const count = new Map<string, number>();
  for (const { check, state } of now)
    if (state !== "notRun") for (const p of logsOf(check)) count.set(p.digest, (count.get(p.digest) ?? 0) + 1);
  const shared = new Set([...count].filter(([, n]) => n > 1).map(([digest]) => digest));
  // A test that a later run repeated is shown once, as it went there.
  const taken = new Set<string>();
  const checks = now
    .map(({ check, state }): CheckRow => {
      const proven = state === "notRun" ? undefined : provenBy(check, state, runs, shared);
      for (const t of leavesOf(proven?.tests ?? [])) taken.add(t.id);
      return {
        kind: "check",
        key: `check:${check.id}`,
        check,
        state,
        run: proven?.run ?? null,
        children: proven ? testRows(proven.tests, proven.run, check) : [],
      };
    })
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const others: TestRow[] = [];
  for (const run of [...runs.values()].filter((r) => count.has(r.proof.digest)).reverse()) {
    const rest = without(run.recorded.tests, taken);
    others.push(...testRows(rest, run, null));
    for (const t of leavesOf(rest)) taken.add(t.id);
  }
  others.sort((a, b) => Number(b.test.status === "failed") - Number(a.test.status === "failed"));
  if (passed) return [...checks, ...others];
  return [
    ...checks.filter((r) => r.state !== "passed").map((r) => ({ ...r, children: failing(r.children) })),
    ...failing(others),
  ];
}

/** Every test of `rows` once. */
export function countOf(rows: readonly Row[]): { passed: number; failed: number; total: number } {
  const seen = new Map<string, RecordedTest>();
  const visit = (row: Row) => {
    if (row.kind === "test" && !row.children.length) seen.set(row.test.id, row.test);
    row.children.forEach(visit);
  };
  rows.forEach(visit);
  const all = [...seen.values()];
  return {
    passed: all.filter((t) => t.status === "passed").length,
    failed: all.filter((t) => t.status === "failed").length,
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

/** The lines of a test around `line`: from where its name stands, when that is near. */
export function windowOf(text: string, line: number, name: string): { from: number; to: number } {
  const lines = text.split("\n");
  let from = Math.max(0, line - 5);
  for (let i = line; i >= Math.max(0, line - 30); i--)
    if (lines[i]?.includes(name)) {
      from = i;
      break;
    }
  return { from, to: Math.min(lines.length - 1, Math.max(line + 3, from + 6)) };
}

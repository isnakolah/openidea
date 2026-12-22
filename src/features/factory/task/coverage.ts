/** What the tests of a candidate ran of the lines it adds or changes. */
import type { CoverageSuite, FactoryCoverage, FileCoverage, LineCoverage } from "@/platform/ipc";

export type Mark = "covered" | "partial" | "uncovered";

export const markOf = (line: LineCoverage): Mark =>
  line.hits === 0 ? "uncovered" : line.branchesCovered < line.branchesTotal ? "partial" : "covered";

/** Lines beside each other that no test reached, or reached in part. */
export interface Gap {
  /** 0-based, both included. */
  from: number;
  to: number;
  mark: "partial" | "uncovered";
  /** Branches in them that were not taken. */
  branches: number;
}

export interface ChangedFile {
  /** From the top of the repository. */
  path: string;
  file: FileCoverage;
  /** The changed lines that can run. */
  lines: LineCoverage[];
  covered: number;
  partial: number;
  missed: number;
  branches: number;
  branchesMissed: number;
  gaps: Gap[];
}

export interface Covered {
  /** The files with the least coverage first. */
  files: ChangedFile[];
  /** Changed files the report says nothing about. */
  unmeasured: string[];
  lines: number;
  covered: number;
  branchesMissed: number;
  whole: { covered: number; total: number };
}

/** Whole percent, rounded down: 100% only when nothing is missed. `null` when there is nothing to cover. */
export const percentOf = (covered: number, total: number): number | null =>
  total > 0 ? Math.floor((covered * 100) / total) : null;

const sum = (of: readonly number[]) => of.reduce((a, b) => a + b, 0);
const missedIn = (line: LineCoverage) => line.branchesTotal - line.branchesCovered;

function gapsOf(lines: readonly LineCoverage[]): Gap[] {
  const gaps: Gap[] = [];
  for (const line of lines) {
    const mark = markOf(line);
    if (mark === "covered") continue;
    const last = gaps.at(-1);
    if (last && last.mark === mark && last.to === line.line - 1) {
      last.to = line.line;
      last.branches += missedIn(line);
    } else gaps.push({ from: line.line, to: line.line, mark, branches: missedIn(line) });
  }
  return gaps;
}

export function coverageOf({ suite, changed }: Pick<FactoryCoverage, "suite" | "changed">): Covered {
  const byPath = new Map(suite.files.map((f) => [f.path, f]));
  const files: ChangedFile[] = [];
  const unmeasured: string[] = [];
  for (const { path, lines: at } of changed) {
    const file = byPath.get(path);
    if (!file) {
      unmeasured.push(path);
      continue;
    }
    const wanted = new Set(at);
    const lines = file.lines.filter((l) => wanted.has(l.line));
    if (!lines.length) continue;
    const marks = lines.map(markOf);
    files.push({
      path,
      file,
      lines,
      covered: marks.filter((m) => m === "covered").length,
      partial: marks.filter((m) => m === "partial").length,
      missed: marks.filter((m) => m === "uncovered").length,
      branches: sum(lines.map((l) => l.branchesTotal)),
      branchesMissed: sum(lines.map(missedIn)),
      gaps: gapsOf(lines),
    });
  }
  const reached = (f: ChangedFile) => (f.covered + f.partial) / f.lines.length;
  files.sort((a, b) => reached(a) - reached(b) || b.partial - a.partial || a.path.localeCompare(b.path));
  return {
    files,
    unmeasured,
    lines: sum(files.map((f) => f.lines.length)),
    covered: sum(files.map((f) => f.covered + f.partial)),
    branchesMissed: sum(files.map((f) => f.branchesMissed)),
    whole: { covered: sum(suite.files.map((f) => f.linesCovered)), total: sum(suite.files.map((f) => f.linesTotal)) },
  };
}

/** The parts of a file to show: `lines` with what is around them; parts that touch are one. */
export function windowsOf(lines: readonly number[], around = 3): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const line of [...lines].sort((a, b) => a - b)) {
    const [from, to] = [Math.max(0, line - around), line + around];
    const last = out.at(-1);
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
    else out.push({ from, to });
  }
  return out;
}

/** The report with whole paths, for the editor and the Coverage tool window. */
export const suiteAt = (suite: CoverageSuite, top: string): CoverageSuite => ({
  ...suite,
  files: suite.files.map((f) => ({ ...f, path: `${top}/${f.path}` })),
});

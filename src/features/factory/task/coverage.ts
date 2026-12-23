/** What the tests of a candidate ran of the lines it adds or changes. */
import type { CoverageSuite, FactoryCoverage, FileCoverage, LineCoverage } from "@/platform/ipc";
import { TEST } from "./snippet";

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

/** Lines of a file with how much of them ran. */
interface Reached {
  lines: LineCoverage[];
  covered: number;
  partial: number;
  missed: number;
  branches: number;
  branchesMissed: number;
  gaps: Gap[];
}

export interface MeasuredFile {
  kind: "file";
  /** From the top of the repository. */
  path: string;
  name: string;
  file: FileCoverage;
  /** The lines the task changes that can run; `null` when it changes none of them. */
  changed: Reached | null;
}
interface MeasuredFolder {
  kind: "folder";
  path: string;
  name: string;
  /** Of all files in it. */
  total: Counts;
  changed: boolean;
  children: Measured[];
}
export type Measured = MeasuredFile | MeasuredFolder;

export type Counts = Pick<FileCoverage, "linesTotal" | "linesCovered" | "branchesTotal" | "branchesCovered">;
export const countsOf = (node: Measured): Counts => (node.kind === "file" ? node.file : node.total);

export interface Covered {
  /** Every file of the report in its folders. */
  roots: Measured[];
  /** The changed files with the least coverage first. */
  files: (MeasuredFile & { changed: Reached })[];
  /** Changed files of the product the report says nothing about. */
  unmeasured: string[];
  lines: number;
  covered: number;
  branchesMissed: number;
  whole: { covered: number; total: number };
}

/** Whole percent; 100 only when nothing is missed, 0 only when nothing ran. `null` when there is nothing to cover. */
export const percentOf = (covered: number, total: number): number | null =>
  total <= 0
    ? null
    : covered === 0 || covered === total
      ? (covered / total) * 100
      : Math.min(99, Math.max(1, Math.round((covered * 100) / total)));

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

export function reachedOf(lines: LineCoverage[]): Reached {
  const marks = lines.map(markOf);
  return {
    lines,
    covered: marks.filter((m) => m === "covered").length,
    partial: marks.filter((m) => m === "partial").length,
    missed: marks.filter((m) => m === "uncovered").length,
    branches: sum(lines.map((l) => l.branchesTotal)),
    branchesMissed: sum(lines.map(missedIn)),
    gaps: gapsOf(lines),
  };
}

const added = (of: readonly Counts[]): Counts => ({
  linesTotal: sum(of.map((c) => c.linesTotal)),
  linesCovered: sum(of.map((c) => c.linesCovered)),
  branchesTotal: sum(of.map((c) => c.branchesTotal)),
  branchesCovered: sum(of.map((c) => c.branchesCovered)),
});

const isChanged = (node: Measured) => (node.kind === "folder" ? node.changed : node.changed !== null);

/** Files in their folders, folders and what changed first; a folder that holds only another one is a row with it. */
function treeOf(files: readonly MeasuredFile[], within = ""): Measured[] {
  const inside = new Map<string, MeasuredFile[]>();
  const here: MeasuredFile[] = [];
  for (const file of files) {
    const at = file.path.indexOf("/", within.length);
    if (at < 0) here.push(file);
    else {
      const folder = file.path.slice(0, at + 1);
      inside.set(folder, [...(inside.get(folder) ?? []), file]);
    }
  }
  const folders = [...inside].map(([path, of]): MeasuredFolder => {
    const name = path.slice(within.length, -1);
    const children = treeOf(of, path);
    const only = children.length === 1 ? children[0]! : null;
    if (only?.kind === "folder") return { ...only, name: `${name}/${only.name}` };
    return {
      kind: "folder",
      path: path.slice(0, -1),
      name,
      total: added(children.map(countsOf)),
      changed: of.some(isChanged),
      children,
    };
  });
  const byName = (a: Measured, b: Measured) =>
    Number(isChanged(b)) - Number(isChanged(a)) || a.name.localeCompare(b.name);
  return [...folders.sort(byName), ...here.sort(byName)];
}

const typeOf = (path: string) => /\.\w+$/.exec(path)?.[0] ?? "";

export function coverageOf({ suite, changed }: Pick<FactoryCoverage, "suite" | "changed">): Covered {
  const wanted = new Map(changed.map((c) => [c.path, new Set(c.lines)]));
  const all = suite.files.map((file): MeasuredFile => {
    const at = wanted.get(file.path);
    const lines = at ? file.lines.filter((l) => at.has(l.line)) : [];
    const name = file.path.slice(file.path.lastIndexOf("/") + 1);
    return { kind: "file", path: file.path, name, file, changed: lines.length ? reachedOf(lines) : null };
  });
  const files = all.filter((f): f is MeasuredFile & { changed: Reached } => f.changed !== null);
  const share = ({ changed: c }: { changed: Reached }) => (c.covered + c.partial) / c.lines.length;
  files.sort((a, b) => share(a) - share(b) || b.changed.partial - a.changed.partial || a.path.localeCompare(b.path));
  const measured = new Set(suite.files.map((f) => f.path));
  const types = new Set(suite.files.map((f) => typeOf(f.path)));
  const whole = added(suite.files);
  return {
    roots: treeOf(all),
    files,
    // Tests, texts and settings are in no report.
    unmeasured: changed.map((c) => c.path).filter((p) => !measured.has(p) && types.has(typeOf(p)) && !TEST.test(p)),
    lines: sum(files.map((f) => f.changed.lines.length)),
    covered: sum(files.map((f) => f.changed.covered + f.changed.partial)),
    branchesMissed: sum(files.map((f) => f.changed.branchesMissed)),
    whole: { covered: whole.linesCovered, total: whole.linesTotal },
  };
}

/** "98%" and "(42/43)", with a space between thousands; "–" when there is nothing to cover. */
export function shareOf(covered: number, total: number): [percent: string, of: string] {
  const spaced = (n: number) => String(n).replace(/\B(?=(?:\d{3})+$)/g, "\u00a0");
  return total > 0 ? [`${percentOf(covered, total)}%`, `(${spaced(covered)}/${spaced(total)})`] : ["–", ""];
}

/** The parts of a file to show: `lines` with what leads to them; parts that touch are one. */
export function windowsOf(lines: readonly number[], before = 3, after = 1): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const line of [...lines].sort((a, b) => a - b)) {
    const [from, to] = [Math.max(0, line - before), line + after];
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

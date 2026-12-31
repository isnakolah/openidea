/**
 * What .NET tests and code have to do with each other, read from the tests' source: the members a
 * test calls, and the tests that call a member. By name, so it is there before anything runs.
 */
import { create } from "zustand";
import { lspRequest } from "@/editor/lsp/lsp";
import { withDocument } from "@/editor/lsp/files";
import { call, commands, nextRequestId, type Location } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { dirname, useProject } from "@/platform/project";

export interface CalledName {
  name: string;
  /** 0-based. */
  line: number;
  col: number;
}

export interface TestSource {
  /** The class the file declares the test in, and the test. */
  className: string;
  method: string;
  path: string;
  /** 0-based line of the test's name. */
  line: number;
  calls: CalledName[];
  /** Every name in the file: a member is only this test's when its type is among them. */
  words: ReadonlySet<string>;
}

export interface Covered {
  /** `OrderService.Total`. */
  name: string;
  path: string;
  /** 0-based. */
  line: number;
}

const KEYWORDS = new Set(
  "if for foreach while switch catch using lock return new await nameof typeof sizeof default when throw base this".split(
    " ",
  ),
);
const MAX_COVERED = 4;
const MAX_ASKED = 40;

/** The text with comments and strings blanked, every character in its place. */
const blanked = (text: string) =>
  text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|@"(?:[^"]|"")*"|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)+'/g, (s) =>
    s.replace(/[^\n]/g, " "),
  );

/** Where the member that starts at `from` ends: after its body, or its `=> …;`. */
function endOf(code: string, from: number): number {
  let depth = 0;
  let round = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === "(") round++;
    else if (c === ")") round--;
    else if (c === "{") depth++;
    else if (c === "}" && --depth <= 0) return i + 1;
    else if (c === ";" && depth === 0 && round === 0) return i + 1;
  }
  return code.length;
}

const TEST =
  /\[\s*(?:Xunit\.|NUnit\.Framework\.)?(?:Fact|Theory|Test|TestCase|TestCaseSource|TestMethod|DataTestMethod)\b/;

/** The tests `text` declares, with what each calls. */
export function testsIn(path: string, text: string): TestSource[] {
  const code = blanked(text);
  if (!TEST.test(code)) return [];
  const words = new Set(code.match(/[A-Za-z_]\w*/g) ?? []);
  const starts = [0];
  for (let i = code.indexOf("\n"); i >= 0; i = code.indexOf("\n", i + 1)) starts.push(i + 1);
  const place = (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo, col: offset - starts[lo]! };
  };
  const classes = [...code.matchAll(/\b(?:class|record|struct)\s+([A-Za-z_]\w*)/g)];
  const out: TestSource[] = [];
  const method = /\b(?:public|internal)\s+(?:[\w<>[\],.?]+\s+)+([A-Za-z_]\w*)\s*\(/g;
  for (const m of code.matchAll(method)) {
    const above = code.slice(Math.max(0, m.index - 2000), m.index);
    // Its attributes: what stands between the member before it and this one.
    if (!TEST.test(above.slice(Math.max(above.lastIndexOf("}"), above.lastIndexOf(";"), above.lastIndexOf("{")) + 1)))
      continue;
    const nameAt = m.index + m[0].lastIndexOf(m[1]!, m[0].length - 1);
    const bodyFrom = m.index + m[0].length;
    const body = code.slice(bodyFrom, endOf(code, bodyFrom - 1));
    const calls = [...body.matchAll(/([A-Za-z_]\w*)\s*(?:<[\w\s,.<>?]*>)?\s*\(/g)]
      .filter((c) => !KEYWORDS.has(c[1]!))
      .map((c) => ({ name: c[1]!, ...place(bodyFrom + c.index) }));
    const owner = classes.findLast((c) => c.index < m.index)?.[1];
    if (owner) out.push({ className: owner, method: m[1]!, path, line: place(nameAt).line, calls, words });
  }
  return out;
}

/** The members `text` declares, by line, with the type each is in. */
export function membersIn(text: string): { type: string; name: string; line: number }[] {
  const out: { type: string; name: string; line: number }[] = [];
  let type: string | null = null;
  blanked(text)
    .split("\n")
    .forEach((code, line) => {
      const declared = /\b(?:class|record|struct|interface)\s+([A-Za-z_]\w*)/.exec(code)?.[1];
      if (declared) type = declared;
      const name =
        /^\s*(?:(?:public|internal|protected|static|virtual|override|sealed|async|partial|abstract|extern|unsafe|new)\s+)+(?:[\w<>[\],.?()]+\s+)+([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(/.exec(
          code,
        )?.[1];
      if (type && name && !declared) out.push({ type, name, line });
    });
  return out;
}

/** The tests that call `member`: its name, in a file that names its type or the interface called after it. */
export const testsOf = (tests: readonly TestSource[], { type, name }: { type: string; name: string }): TestSource[] =>
  tests.filter((t) => (t.words.has(type) || t.words.has(`I${type}`)) && t.calls.some((c) => c.name === name));

export const useTestSources = create<{ tests: readonly TestSource[]; dirs: readonly string[] }>(() => ({
  tests: [],
  dirs: [],
}));
let reading = 0;

/** Reads the sources of the test projects in `dirs` again. */
export async function readTestSources(dirs: readonly string[]): Promise<void> {
  const mine = ++reading;
  const files: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    const found = await call(commands.fsReadDir(dir)).catch(() => []);
    await Promise.all(
      found.map((e) => {
        if (e.kind !== "dir") return void (/\.cs$/i.test(e.name) && files.push(e.path));
        return e.excluded || /^(?:\.|bin$|obj$)/.test(e.name) ? undefined : visit(e.path);
      }),
    );
  };
  await Promise.all(dirs.map(visit));
  const tests: TestSource[] = [];
  for (const path of files.sort()) {
    if (mine !== reading) return;
    // oxlint-disable-next-line no-await-in-loop -- one file at a time: this is not urgent
    const text = await call(commands.fsReadText(path)).catch(() => null);
    if (text !== null) tests.push(...testsIn(path, text));
  }
  if (mine === reading) useTestSources.setState({ tests, dirs });
}

export function resetTestSources() {
  reading++;
  useTestSources.setState({ tests: [], dirs: [] });
}

/** The source of the test `Ns.Class.Method`. */
export function sourceOf(name: string): TestSource | undefined {
  const [className, method] = name.split(/[.+]/).slice(-2);
  return useTestSources.getState().tests.find((t) => t.className === className && t.method === method);
}

/** The project's own members a test calls, by the language server's definition of each. */
export async function coveredBy(test: TestSource): Promise<Covered[]> {
  const root = useProject.getState().project?.root;
  if (!root) return [];
  const names = [...new Map(test.calls.map((c) => [c.name, c])).values()].slice(0, MAX_ASKED);
  if (!names.length) return [];
  const found = await withDocument(test.path, (doc) =>
    lspRequest(() =>
      commands.lspGotos(
        nextRequestId(),
        doc,
        "definition",
        names.map(({ line, col }) => ({ line, col })),
      ),
    ),
  ).catch((): Location[][] => []);
  const { dirs } = useTestSources.getState();
  const out = new Map<string, Covered>();
  for (const [i, places] of found.entries()) {
    const at = places[0];
    if (!at || !isSameOrInside(at.path, root) || dirs.some((d) => isSameOrInside(at.path, d))) continue;
    const { line } = at.range.start;
    const { name } = names[i]!;
    // oxlint-disable-next-line no-await-in-loop -- a handful of files, most often the same one
    const text = await call(commands.fsReadText(at.path)).catch(() => "");
    const type = membersIn(text).find((m) => m.line === line)?.type;
    out.set(`${at.path}:${line}`, { name: type ? `${type}.${name}` : name, path: at.path, line });
    if (out.size === MAX_COVERED) break;
  }
  return [...out.values()];
}

export const testDirs = (root: string, projects: readonly { project: string }[]) =>
  projects.map((p) => dirname(`${root}/${p.project}`));

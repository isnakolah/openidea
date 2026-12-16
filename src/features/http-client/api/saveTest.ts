/** Flows as tests of the project's own suite: find its style, write the file, run it, follow the flow. */
import { create } from "zustand";
import { executeActionOrThrow } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { relativePath } from "@/platform/project";
import { runOutput } from "@/workbench/contributions";
import {
  bestExample,
  csharpTest,
  needsOthers,
  originOf,
  readStyle,
  testClass,
  usedCode,
  type TestStyle,
} from "./csharpTest";
import { csharpType, readerOf, routeConstants, type CsType, type ProjectCode } from "./csharpTypes";
import type { Flow } from "./flowFile";
import { operationOf, resolve } from "./openapi";
import { readText, removeFile, writeText } from "./files";
import { findByText, useApi, type ApiFile } from "./project";
import { relativeFrom, resolveFrom } from "./setup";

export interface TestFile {
  path: string;
  className: string;
  /** The flow's file, relative to the project. */
  flow: string;
  edited: boolean;
}

export interface TestRun {
  compiles: boolean;
  passed: boolean;
  running: boolean;
  /** The first failure or compile error. */
  message: string | null;
  /** How long the tests took. */
  ms: number | null;
  at: number;
}

/** Tests written from flows, by the flow's project-relative path, and how each last ran, by class. */
export const useFlowTests = create<{
  byFlow: Readonly<Record<string, TestFile>>;
  runs: Readonly<Record<string, TestRun>>;
}>(() => ({ byFlow: {}, runs: {} }));

/** Where other stacks keep their tests. */
const OTHER_TESTS = [
  "test_*.py",
  "*_test.py",
  "*Test.java",
  "*Tests.java",
  "*IT.java",
  "*Test.kt",
  "*Tests.kt",
  "*.test.ts",
  "*.spec.ts",
  "*.test.js",
  "*.spec.js",
  "*Test.php",
  "*_spec.rb",
  "*_test.go",
];

export async function loadFlowTests(): Promise<void> {
  const paths = await findByText(String.raw`^(?://|#) Written from \S+\.http\.`, ["*.cs", ...OTHER_TESTS]).catch(
    () => [],
  );
  const byFlow: Record<string, TestFile> = {};
  for (const path of [...new Set(paths)]) {
    // oxlint-disable-next-line no-await-in-loop -- a few small files
    const text = await readText(path);
    const origin = text && originOf(text);
    // pytest and Jest name no class: the file says which test it is.
    const className =
      text && (/\bclass\s+(\w+)/.exec(text)?.[1] ?? path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, ""));
    if (origin && className) byFlow[origin.flow] = { path, className, flow: origin.flow, edited: origin.edited };
  }
  useFlowTests.setState({ byFlow });
}

export interface TestPlan {
  path: string;
  rel: string;
  className: string;
  code: string;
  /** The same test with plain addresses and JSON, for when the project's own types don't compile in it. */
  plain: string | null;
  /** The routes and types of the project `code` names. */
  uses: readonly string[];
  example: string;
  /** What it uses of the project's own: the base class, routes, types, the sign-in helpers. */
  taken: string[];
  /** What the generated test can't do by itself, in words. */
  notes: string[];
}

/** The test new ones are written like: the chosen one, or the .NET test that says most about the project's style. */
export async function exampleTest(profile: string | null = null): Promise<string | null> {
  const { dir, setup } = useApi.getState();
  if (setup?.tests?.example) return resolveFrom(dir, setup.tests.example);
  const paths = [
    ...new Set(
      await findByText(String.raw`\.(?:Get|Post|Put|Patch|Delete|Send)\w*Async\s*\(`, [
        "*Test*/**/*.cs",
        "*Test*.cs",
        "*Journey*.cs",
      ]),
    ),
  ];
  const files = await Promise.all(
    paths.slice(0, 80).map(async (path) => ({ path, text: (await readText(path)) ?? "" })),
  );
  return bestExample(files, profile);
}

/** In another stack: the test Claude follows. The chosen one, or the one that sends the most requests. */
export async function otherExample(): Promise<string | null> {
  const { dir, setup } = useApi.getState();
  if (setup?.tests?.example) return resolveFrom(dir, setup.tests.example);
  const sends = String.raw`\b(?:client|app|request|api|http|mockMvc|webTestClient|restTemplate|agent)\w*\.(?:get|post|put|patch|delete|perform|exchange)\w*\(|->(?:get|post|put|patch|delete)(?:Json)?\(|\bgiven\(\)|httptest\.New`;
  const count = new Map<string, number>();
  for (const path of await findByText(sends, OTHER_TESTS).catch(() => [])) count.set(path, (count.get(path) ?? 0) + 1);
  const score = ([path, n]: [string, number]) => n + (/journey|flow|scenario|e2e|integration/i.test(path) ? 10 : 0);
  return [...count].toSorted((a, b) => score(b) - score(a))[0]?.[0] ?? null;
}

/** What Claude is asked for when the IDE can't write the test by itself. */
export const writeTestPrompt = (rel: string, example: string | null) =>
  `Save the flow ${rel} as a test of this project's own suite${example ? `, in the style of ${example}` : ""}: one request per step, in the same order, ` +
  `with the same checks and the same sign-in. Reuse the project's own helpers and fixtures. The first line is a comment: ` +
  `"Written from ${rel}." ` +
  `Run it with run_tests. Keep it only if it compiles and passes; if it can't, delete it and say why.`;

/** The name of the schema a body is: `#/components/schemas/TodoCreateDTO` → `TodoCreateDTO`. */
function schemaName(content: unknown): string | null {
  const body = resolve(useApi.getState().openapi!, content).content as Record<string, { schema?: unknown }> | undefined;
  const json = Object.entries(body ?? {}).find(([type]) => /^application\/json\b/.test(type))?.[1];
  const ref = (json?.schema as { $ref?: unknown } | undefined)?.$ref;
  return typeof ref === "string" ? (/([A-Za-z_]\w*)$/.exec(ref)?.[1] ?? null) : null;
}

/** The project's routes and types `flow` uses. */
export async function projectCode(flow: Flow, example: string): Promise<ProjectCode> {
  const { openapi } = useApi.getState();
  const names = flow.steps.map((s) => {
    const op = operationOf(openapi, s.method, s.url);
    const status = s.checks.find((c) => c.subject === "status" && c.op === "is")?.value ?? "200";
    const answers = op?.raw.responses as Record<string, unknown> | undefined;
    return {
      sends: op?.raw.requestBody ? schemaName(op.raw.requestBody) : null,
      answers: status.startsWith("2") && answers?.[status] ? schemaName(answers[status]) : null,
    };
  });
  const wanted = [...new Set(names.flatMap((n) => [n.sends, n.answers]).filter((n): n is string => !!n))];
  const read = async (paths: readonly string[]) =>
    (await Promise.all([...new Set(paths)].slice(0, 60).map((p) => readText(p)))).map((t) => t ?? "");
  const [routes, declared] = await Promise.all([
    findByText(String.raw`\bpublic\s+const\s+string\s+\w+\s*=\s*"[^"\s]*/`, ["*.cs"]).then(read, () => []),
    wanted.length
      ? findByText(String.raw`\b(?:class|record)\s+(?:${wanted.join("|")})\b`, ["*.cs"]).then(read, () => [])
      : [],
  ]);
  const types = new Map<string, CsType>();
  for (const name of wanted)
    for (const text of declared) {
      const found = csharpType(text, name);
      if (found?.properties.size && found.properties.size > (types.get(name)?.properties.size ?? 0))
        types.set(name, found);
    }
  const of = (name: string | null) => (name && types.get(name)) || null;
  return {
    routes: routes.flatMap(routeConstants),
    steps: names.map((n) => ({ sends: of(n.sends), answers: of(n.answers) })),
    read: readerOf(example),
  };
}

/** The test `file` would be; null when the project's tests aren't .NET ones with an example to follow. */
export async function planTest(file: ApiFile): Promise<TestPlan | null> {
  const { root, dir, setup } = useApi.getState();
  if (!root) return null;
  const example = await exampleTest(file.flow.as);
  const text = example && (await readText(example));
  const style = text && readStyle(text);
  if (!example || !style) return null;
  const folder = setup?.tests?.folder
    ? resolveFrom(dir, setup.tests.folder)
    : example.slice(0, example.lastIndexOf("/"));
  const className = testClass(file.title, style);
  const known = useFlowTests.getState().byFlow[file.rel];
  const path = known?.path ?? `${folder}/${className}.cs`;
  // Another folder is another namespace: the example's, moved as the folder moved.
  const from = example.slice(0, example.lastIndexOf("/"));
  const to = path.slice(0, path.lastIndexOf("/"));
  const moved = from !== to && style.namespace ? movedNamespace(style.namespace, from, to) : null;
  const others = needsOthers(file.flow);
  const project = await projectCode(file.flow, text);
  const plain = csharpTest(file.flow, file.title, file.rel, style, moved);
  const code = csharpTest(file.flow, file.title, file.rel, style, moved, project);
  const used = usedCode(code, project);
  return {
    path,
    rel: relativePath(root, path),
    className,
    code,
    plain: used.routes.length || used.types.length ? plain : null,
    uses: [...used.routes, ...used.types],
    example: relativePath(root, example),
    taken: takenFrom(style, used, file.flow.as === "none" ? null : file.flow.as),
    notes: others.length ? [tx`It signs in once, so its steps as ${others.join(", ")} need a second user.`] : [],
  };
}

/** `IntegrationTestBase`, `Routes.Todos constants`, `CreateSoloUser for the Member profile`. */
export function takenFrom(
  style: Pick<TestStyle, "header" | "signIn">,
  used: { routes: readonly string[]; types: readonly string[] } = { routes: [], types: [] },
  profile: string | null = null,
): string[] {
  const base = /:\s*([A-Z][\w.]*(?:<[^>{]*>)?)/.exec(style.header)?.[1];
  const calls = style.signIn
    .flatMap((l) => [...l.matchAll(/\bawait\s+(?:[\w.]+\.)?(\w+)\(/g)].map((m) => m[1]!))
    .filter((c) => c !== "ConfigureAwait");
  return [
    ...(base ? [base] : []),
    ...used.routes.map((r) => tx`${r} constants`),
    ...(used.types.length ? [used.types.join(", ")] : []),
    ...[...new Set(calls)].map((c) => (profile ? tx`${c} for the ${profile} profile` : c)),
  ];
}

function movedNamespace(namespace: string, from: string, to: string): string {
  const rel = relativeFrom(from, `${to}/x`).split("/").slice(0, -1);
  const parts = namespace.split(".");
  for (const part of rel) {
    if (part === "..") parts.pop();
    else parts.push(part.replace(/\W/g, "_"));
  }
  return parts.join(".");
}

/** Whether the file may be written: a test someone edited follows nobody. */
export async function writable(plan: TestPlan): Promise<boolean> {
  const text = await readText(plan.path);
  if (text === null) return true;
  const origin = originOf(text);
  return !!origin && !origin.edited;
}

interface Item {
  suite: string;
  test: string;
  status: string;
  message?: string;
  durationMs?: number;
}
interface Result {
  finished: boolean;
  status: string;
  tests: Item[];
  exitCode: number | null;
}

/** How `className` ended in the latest test run; null when that run wasn't about it. */
export async function latestTestRun(className: string, waitMs = 0): Promise<TestRun | null> {
  let runs: Result[] = [];
  try {
    await executeActionOrThrow("run.mcpTestResults", {
      runIds: [],
      waitMs,
      onResult: (r: { runs: Result[] }) => (runs = r.runs),
    });
  } catch {
    return null;
  }
  const own = runs.flatMap((r) => r.tests).filter((t) => `${t.suite}.${t.test}`.includes(className));
  if (!own.length) return null;
  const failed = own.find((t) => t.status === "failed");
  const run = {
    compiles: true,
    passed: own.every((t) => t.status === "passed"),
    running: own.some((t) => t.status === "running"),
    message: failed?.message ?? null,
    ms: timeOf(own),
    at: Date.now(),
  };
  useFlowTests.setState((s) => ({ runs: { ...s.runs, [className]: run } }));
  return run;
}

const timeOf = (tests: readonly Item[]) =>
  tests.some((t) => t.durationMs !== undefined) ? tests.reduce((sum, t) => sum + (t.durationMs ?? 0), 0) : null;

const COMPILE_ERROR = /\berror (?:CS|MSB|NU|xUnit)\d+\b.*$/;

/** The first thing the compiler said about the test, else about anything, in the latest run. */
function compilerSaid(path: string): string | null {
  const lines = runOutput()?.sessionLinesMatching?.((l) => COMPILE_ERROR.test(l), 40)[0]?.lines ?? [];
  const name = path.slice(path.lastIndexOf("/") + 1);
  const line = lines.find((l) => l.includes(name)) ?? lines[0];
  const said = line && compileError(line);
  if (!said) return null;
  const at = line.includes(name) ? /\((\d+),\d+\)/.exec(line)?.[1] : undefined;
  const text = said.replace(/\s*\[[^\]]*\]\s*$/, "").replace(/^error /, "");
  return at ? tx`Line ${at}: ${text}` : text;
}

/** Compiles and runs the written test; the Run window shows it as it goes. */
export async function runTest(plan: Pick<TestPlan, "path" | "className">): Promise<TestRun> {
  const set = (run: TestRun) => {
    useFlowTests.setState((s) => ({ runs: { ...s.runs, [plan.className]: run } }));
    return run;
  };
  set({ compiles: false, passed: false, running: true, message: null, ms: null, at: Date.now() });
  try {
    await executeActionOrThrow("run.runContext", { path: plan.path, content: await readText(plan.path) });
    let last: Result | undefined;
    await executeActionOrThrow("run.mcpTestResults", {
      runIds: [],
      waitMs: 300_000,
      onResult: (r: { runs: Result[] }) => (last = r.runs[0]),
    });
    const own = last?.tests.filter((t) => `${t.suite}.${t.test}`.includes(plan.className)) ?? [];
    const failed = own.find((t) => t.status === "failed");
    return set({
      compiles: own.length > 0,
      passed: own.length > 0 && !failed && own.every((t) => t.status === "passed"),
      running: false,
      message:
        failed?.message ??
        (own.length
          ? null
          : (compilerSaid(plan.path) ??
            tx("It doesn't compile, or the tests didn't start. The Run tool window has the output."))),
      ms: timeOf(own),
      at: Date.now(),
    });
  } catch (e) {
    return set({
      compiles: false,
      passed: false,
      running: false,
      message: e instanceof Error ? e.message : String(e),
      ms: null,
      at: Date.now(),
    });
  }
}

export const compileError = (text: string): string | null => COMPILE_ERROR.exec(text)?.[0] ?? null;

/** Writes the test and runs it. */
export async function saveTest(plan: TestPlan): Promise<TestRun> {
  await writeText(plan.path, plan.code);
  await loadFlowTests();
  return runTest(plan);
}

/** What the file was before the check; null when it is new. Held until the test is kept or not. */
const before = new Map<string, string | null>();

/**
 * Writes the test where it would go and runs it there: only the project itself can compile it. One
 * that doesn't compile with the project's own types is tried again without them; `plain` hears it.
 */
export async function checkTest(plan: TestPlan, plain?: (plan: TestPlan) => void): Promise<TestRun> {
  if (!before.has(plan.path)) before.set(plan.path, await readText(plan.path));
  const run = await saveTest(plan);
  if (run.compiles || !plan.plain) return run;
  const simpler: TestPlan = { ...plan, code: plan.plain, plain: null };
  plain?.(simpler);
  return saveTest(simpler);
}

export const keepTest = (path: string) => void before.delete(path);

/** Takes back what the check wrote. */
export async function dropTest(path: string): Promise<void> {
  if (!before.has(path)) return;
  const old = before.get(path)!;
  before.delete(path);
  if (old === null) await removeFile(path);
  else await writeText(path, old);
  await loadFlowTests();
}

/** Tests that still follow their flow are written again when it changes. */
export async function followFlow(file: ApiFile): Promise<boolean> {
  const test = useFlowTests.getState().byFlow[file.rel];
  if (!test || test.edited) return false;
  const plan = await planTest(file);
  if (!plan || !(await writable(plan))) return false;
  const now = await readText(plan.path);
  // A test kept in plain JSON stays so: the project's own types didn't compile in it.
  const code = plan.plain && now && !plan.uses.some((name) => now.includes(name)) ? plan.plain : plan.code;
  if (now === code) return false;
  await writeText(plan.path, code);
  return true;
}

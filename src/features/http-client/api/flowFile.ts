/**
 * A flow is a `.http` file: requests sent in order, each with its checks and the values it passes
 * to later ones. The form edits the file's own text, so the file stays the only copy: steps the
 * user or an agent wrote by hand keep every line the form doesn't know.
 *
 * ```text
 * # @flow Complete a todo
 * # @as Member
 *
 * ### Create todo
 * # @name createTodo
 * # @needs signIn
 * POST {{host}}/api/v1/todos
 * …
 * > {%
 * client.test("Status is 201", function () { client.assert(response.status === 201); });
 * client.global.set("todoId", response.body.id);
 * %}
 * ```
 */
import { tx } from "@/platform/i18n";

export type CheckOp = "is" | "isNot" | "isSet" | "isNotSet" | "contains" | "matches" | "greater" | "less" | "count";

export const CHECK_OPS: readonly CheckOp[] = [
  "is",
  "isNot",
  "isSet",
  "isNotSet",
  "contains",
  "matches",
  "greater",
  "less",
  "count",
];

export const opTakesValue = (op: CheckOp) => op !== "isSet" && op !== "isNotSet";

export interface Check {
  /** `status`, `header.Location`, or a path into the body (`items[0].id`). */
  subject: string;
  op: CheckOp;
  /** A JSON literal as written (`200`, `"todo.not_found"`, `true`), or `{{variable}}`. */
  value: string;
}

/** A response value kept for later steps: `name` gets what `from` points at. */
export interface PassOn {
  from: string;
  name: string;
}

export interface FlowStep {
  /** The `###` title. */
  title: string;
  /** `# @name`. */
  id: string | null;
  /** `# @needs a, b`: requests that run first. */
  needs: string[];
  /** `# @as Member`: the sign-in profile, when it isn't the flow's. */
  as: string | null;
  method: string;
  url: string;
  headers: [string, string][];
  body: string;
  checks: Check[];
  passes: PassOn[];
  /** What else the response handlers do, as written. */
  script: string;
  /** Comment lines, directives and scripts above the request line the form leaves alone. */
  preamble: string[];
  /** 0-based line of the `###`, or of the first line without one. */
  line: number;
  /** 0-based line of the request line. */
  requestLine: number;
  /** 0-based last line (inclusive). */
  endLine: number;
}

export interface Flow {
  /** `# @flow`, when the file names itself. */
  title: string | null;
  /** `# @as`, above the first step. */
  as: string | null;
  /** Everything above the first step, as written. */
  head: string;
  steps: FlowStep[];
}

const METHOD = /^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|TRACE|CONNECT)\s+(\S.*)$/;
const TAG = /^\s*(?:#|\/\/)\s*@(\w+)(?:\s*=\s*|\s+)(.+?)\s*$/;

const withoutVersion = (url: string) => url.replace(/\s+HTTP\/[\d.]+$/, "").trim();

// ---------------------------------------------------------------------------
// Checks and passed values: the handler script the form writes, read back

const literal = (value: string): string => {
  const variable = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value.trim());
  return variable ? `client.global.get(${JSON.stringify(variable[1])})` : value.trim();
};

const IDENT = /^[A-Za-z_$][\w$]*$/;

/** The script expression `subject` names. */
export function subjectExpression(subject: string): string {
  const s = subject.trim();
  if (s === "status") return "response.status";
  if (s === "body" || s === "") return "response.body";
  const header = /^header\.(.+)$/.exec(s);
  if (header) return `response.headers.valueOf(${JSON.stringify(header[1])})`;
  const field = (out: string, part: string) =>
    /^\d+$/.test(part) ? `${out}[${part}]` : IDENT.test(part) ? `${out}.${part}` : `${out}[${JSON.stringify(part)}]`;
  const parts = pathParts(s);
  const each = eachAt(parts);
  const at = (each < 0 ? parts : parts.slice(0, each)).reduce(
    (out, part) => (part === "*" ? `Object.values(${out}).flat()` : field(out, part)),
    "response.body",
  );
  return each < 0 ? at : `${at}.map((x) => ${parts.slice(each).reduce(field, "x")})`;
}

/** Where a path goes on inside each item of a list (`*.id`, `data.*.owner.id`); -1 when it doesn't. */
const eachAt = (parts: readonly string[]): number => {
  const star = parts.lastIndexOf("*");
  return star >= 0 && star < parts.length - 1 && !/^\d+$/.test(parts[star + 1]!) ? star + 1 : -1;
};
/** `*.id`: the id of each item, not one value. */
export const isEach = (subject: string): boolean => subject.includes("*") && eachAt(pathParts(subject)) > 0;

/**
 * `items[0].id` → `["items", "0", "id"]`. `*` is every item of a list, or every value of an object
 * with its lists as one: `*[0].id` is the first one's id, `*.id` is everyone's.
 */
export function pathParts(path: string): string[] {
  const out: string[] = [];
  for (const m of plain(path).matchAll(/\["((?:[^"\\]|\\.)*)"\]|\[(\d+)\]|([^.[\]]+)/g))
    out.push(m[1] !== undefined ? (JSON.parse(`"${m[1]}"`) as string) : (m[2] ?? m[3])!);
  return out;
}

/** Fields named as the form names other things: `status` is the HTTP status, `body.status` the field. */
const TAKEN = "(?:status|body|header)(?:$|[.[])";
const plain = (subject: string) => subject.trim().replace(/^(?:response\.)?body(?:\.(?=.)|(?=\[))/, "");
/** A path into the answer's body as a check's subject. */
export const fieldSubject = (path: string): string => (new RegExp(`^${TAKEN}`).test(path) ? `body.${path}` : path);

/** `body.title` and `response.body.title` are `title`: the one name a subject has. */
export const oneName = (subject: string): string =>
  /^(?:status$|body$|header\.)/.test(subject.trim()) ? subject.trim() : fieldSubject(plain(subject));

/** What `expression` is called in the form, or null when it isn't a plain path. */
function subjectOf(expression: string): string | null {
  const e = expression.trim();
  if (e === "response.status") return "status";
  if (e === "response.body") return "body";
  const header = /^response\.headers\.valueOf\((["'])(.+?)\1\)$/.exec(e);
  if (header) return `header.${header[2]}`;
  const each = /^(Object\.values\(.+\)\.flat\(\))\.map\(\(x\) => x(\S+)\)$/.exec(e);
  if (each) {
    const list = subjectOf(each[1]!);
    const item = subjectOf(`response.body${each[2]}`);
    return list === null || item === null || item.startsWith("[") ? null : `${list}.${plain(item)}`;
  }
  const every = /^Object\.values\((.+?)\)\.flat\(\)(.*)$/.exec(e);
  if (every) {
    const before = subjectOf(every[1]!);
    const after = subjectOf(`response.body${every[2]}`);
    if (before === null || after === null || before === "status" || before.startsWith("header.")) return null;
    const path = `${before === "body" ? "" : `${before}.`}*`;
    return after === "body" ? path : `${path}${after.startsWith("[") ? "" : "."}${plain(after)}`;
  }
  const path = /^response\.body((?:\.[A-Za-z_$][\w$]*|\[\d+\]|\["(?:[^"\\]|\\.)*"\])+)$/.exec(e);
  return path ? fieldSubject(path[1]!.replace(/^\./, "")) : null;
}

const words: Record<CheckOp, (value: string) => string> = {
  is: (v) => `is ${v}`,
  isNot: (v) => `is not ${v}`,
  isSet: () => "is set",
  isNotSet: () => "is not set",
  contains: (v) => `contains ${v}`,
  matches: (v) => `matches ${v}`,
  greater: (v) => `is over ${v}`,
  less: (v) => `is under ${v}`,
  count: (v) => `has ${v}`,
};

const bare = (value: string) => value.trim().replace(/^"(.*)"$/, "$1");

/** A check in words: `Status is 200`, `completedAt is set`. */
export function checkLabel(c: Check): string {
  if (isEach(c.subject) && (c.op === "is" || c.op === "contains" || c.op === "isNot")) {
    const [list, item] = [
      c.subject.slice(0, c.subject.lastIndexOf("*")),
      c.subject.slice(c.subject.lastIndexOf("*") + 2),
    ];
    return `${c.op === "isNot" ? "none" : "one"} of ${list.replace(/\.$/, "") || "them"} has ${item} ${bare(c.value)}`;
  }
  const subject = c.subject === "status" ? "Status" : c.subject.replace(/^header\./, "");
  return `${subject} ${words[c.op](bare(c.value))}`;
}

/** The text a body field holds, as a check writes it. */
const saidBack = (c: Check, body: string): boolean => {
  if (c.op !== "is" || !c.value.startsWith('"')) return false;
  try {
    const sent = (JSON.parse(body) as Record<string, unknown> | null)?.[plain(c.subject)];
    return typeof sent === "string" && JSON.stringify(sent) === c.value;
  } catch {
    return false;
  }
};

/** A check as the form shows it: `title is the one sent` when the request has that very title. */
export const shownCheck = (c: Check, step: Pick<FlowStep, "body">): string =>
  saidBack(c, step.body) ? tx`${c.subject} is the one sent` : checkLabel(c);

function condition(c: Check): string {
  const at = subjectExpression(c.subject);
  const value = literal(c.value);
  if (isEach(c.subject) && (c.op === "is" || c.op === "contains" || c.op === "isNot"))
    return `${c.op === "isNot" ? "!" : ""}${at}.map(String).includes(String(${value}))`;
  // A passed value is text, whatever it was in the answer it came from.
  if ((c.op === "is" || c.op === "isNot") && value !== c.value.trim())
    return `String(${at}) ${c.op === "is" ? "===" : "!=="} String(${value})`;
  switch (c.op) {
    case "is":
      return `${at} === ${value}`;
    case "isNot":
      return `${at} !== ${value}`;
    case "isSet":
      return `${at} != null`;
    case "isNotSet":
      return `${at} == null`;
    case "contains":
      return `String(${at}).indexOf(${value}) >= 0`;
    case "matches":
      return `new RegExp(${value}).test(String(${at}))`;
    case "greater":
      return `${at} > ${value}`;
    case "less":
      return `${at} < ${value}`;
    case "count":
      return `${at}.length === ${value}`;
  }
}

export function printCheck(c: Check): string {
  return `client.test(${JSON.stringify(checkLabel(c))}, function () {\n  client.assert(${condition(c)});\n});`;
}

export const printPass = (p: PassOn) => `client.global.set(${JSON.stringify(p.name)}, ${subjectExpression(p.from)});`;

const CONDITIONS: [CheckOp, RegExp][] = [
  ["count", /^(.+)\.length\s*===?\s*(.+)$/],
  ["contains", /^String\((.+)\)\.indexOf\((.+)\)\s*>=\s*0$/],
  ["matches", /^new RegExp\((.+)\)\.test\(String\((.+)\)\)$/],
  ["isSet", /^(.+?)\s*!==?\s*(?:null|undefined)$/],
  ["isNotSet", /^(.+?)\s*===?\s*(?:null|undefined)$/],
  ["isNot", /^(.+?)\s*!==?\s*(.+)$/],
  ["is", /^(.+?)\s*===?\s*(.+)$/],
  ["greater", /^(.+?)\s*>\s*(.+)$/],
  ["less", /^(.+?)\s*<\s*(.+)$/],
];

function readCondition(text: string): Check | null {
  const t = text.trim();
  const valueOf = (expression: string): string | null => {
    const variable = /^client\.global\.get\((["'])([^"']+)\1\)$/.exec(expression.trim());
    const value = variable ? `{{${variable[2]}}}` : expression.trim().replace(/^'([^'"\\]*)'$/, '"$1"');
    return variable || isLiteral(value) ? value : null;
  };
  const among = /^(!?)(.+)\.map\(String\)\.includes\(String\((.+)\)\)$/.exec(t);
  const same = /^String\((.+)\)\s*([!=])==\s*String\((.+)\)$/.exec(t);
  if (among || same) {
    const subject = subjectOf(among ? among[2]! : same![1]!);
    const value = valueOf(among ? among[3]! : same![3]!);
    if (subject === null || value === null) return null;
    return { subject, op: among ? (among[1] ? "isNot" : "contains") : same![2] === "!" ? "isNot" : "is", value };
  }
  for (const [op, re] of CONDITIONS) {
    const m = re.exec(t);
    if (!m) continue;
    const [left, right] = op === "matches" ? [m[2]!, m[1]!] : [m[1]!, m[2] ?? ""];
    const subject = subjectOf(left);
    if (subject === null) return null;
    if (!opTakesValue(op)) return { subject, op, value: "" };
    const value = valueOf(right);
    // `a === b && c`: more than the form can show.
    return value === null ? null : { subject, op, value };
  }
  return null;
}

function isLiteral(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return value === null || typeof value !== "object";
  } catch {
    return false;
  }
}

const NAMED = String.raw`client\.test\(\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*,\s*`;
/** `function () { client.assert(…); }`, `() => { … }` and `() => client.assert(…)`. */
const TEST = new RegExp(
  String.raw`${NAMED}(?:(?:function\s*\(\)|\(\)\s*=>)\s*\{\s*client\.assert\(([\s\S]*?)\)\s*;?\s*\}\s*\)\s*;?` +
    String.raw`|\(\)\s*=>\s*client\.assert\(([\s\S]*?)\)\s*\)[ \t]*(?:;|(?=\n|$)))`,
  "g",
);
const PASS = /client\.global\.set\(\s*(["'])([^"']+)\1\s*,\s*([^;\n]+?)\s*\)[ \t]*(?:;|(?=\n|$))/g;

/** The checks and passed values of a handler script, and the rest of it. */
export function readScript(script: string): { checks: Check[]; passes: PassOn[]; rest: string } {
  const checks: Check[] = [];
  const passes: PassOn[] = [];
  const rest = script
    .replace(TEST, (whole, block: string | undefined, short: string | undefined) => {
      const body = block ?? short ?? "";
      // `client.assert(condition, "message")`: the message repeats the test's name.
      const check = readCondition(body.replace(/,\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*$/, ""));
      if (!check) return whole;
      checks.push(check);
      return "";
    })
    .replace(PASS, (whole, _quote: string, name: string, expression: string) => {
      const from = subjectOf(expression);
      if (from === null) return whole;
      passes.push({ from, name });
      return "";
    });
  return { checks, passes, rest: rest.replace(/\n{2,}/g, "\n").trim() };
}

// ---------------------------------------------------------------------------
// Reading a file

/** The file's lines as blocks: `###` lines outside a script start one. */
function blocks(lines: readonly string[]): { start: number; end: number; title: string | null }[] {
  const out: { start: number; end: number; title: string | null }[] = [{ start: 0, end: -1, title: null }];
  lines.forEach((line, i) => {
    if (!/^\s*###/.test(line)) return;
    out.at(-1)!.end = i - 1;
    out.push({ start: i, end: -1, title: line.replace(/^\s*#+/, "").trim() });
  });
  out.at(-1)!.end = lines.length - 1;
  return out;
}

const list = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((s) => s.replace(/^#/, ""))
    .filter(Boolean);

function readStep(lines: readonly string[], start: number, end: number, title: string | null): FlowStep | null {
  const step: FlowStep = {
    title: title ?? "",
    id: null,
    needs: [],
    as: null,
    method: "GET",
    url: "",
    headers: [],
    body: "",
    checks: [],
    passes: [],
    script: "",
    preamble: [],
    line: start,
    requestLine: -1,
    endLine: end,
  };
  let i = title === null ? start : start + 1;
  let inScript = false;
  for (; i <= end; i++) {
    const line = lines[i]!;
    if (inScript || /^\s*<\s*\{%/.test(line)) {
      step.preamble.push(line);
      inScript = !line.includes("%}");
      continue;
    }
    const tag = TAG.exec(line);
    const request = METHOD.exec(line.trim());
    if (tag?.[1] === "name") step.id = tag[2]!;
    else if (tag?.[1] === "needs") step.needs.push(...list(tag[2]!));
    else if (tag?.[1] === "as" && title !== null) step.as = tag[2]!;
    else if (request || /^(?:https?:\/\/|\{\{|\/)/.test(line.trim())) {
      step.method = request?.[1] ?? "GET";
      step.url = withoutVersion(request?.[2] ?? line.trim());
      step.requestLine = i++;
      break;
    } else if (line.trim()) step.preamble.push(line);
  }
  if (step.requestLine < 0) return null;
  // Query parameters on their own indented lines.
  while (i <= end && /^\s+[?&/]/.test(lines[i]!)) step.url += lines[i++]!.trim();
  for (; i <= end && lines[i]!.trim() && !/^\s*[<>]\s*\{%/.test(lines[i]!); i++) {
    const at = lines[i]!.indexOf(":");
    if (at > 0 && !/^\s*(?:#|\/\/)/.test(lines[i]!))
      step.headers.push([lines[i]!.slice(0, at).trim(), lines[i]!.slice(at + 1).trim()]);
  }
  const body: string[] = [];
  const scripts: string[] = [];
  const kept: string[] = [];
  let script: string[] | null = null;
  for (; i <= end; i++) {
    const line = lines[i]!;
    if (script) {
      const close = line.indexOf("%}");
      script.push(close < 0 ? line : line.slice(0, close));
      if (close >= 0) {
        scripts.push(script.join("\n"));
        script = null;
      }
      continue;
    }
    const open = /^\s*>\s*\{%/.exec(line);
    if (open) {
      const rest = line.slice(open[0].length);
      const close = rest.indexOf("%}");
      if (close >= 0) scripts.push(rest.slice(0, close));
      else script = [rest];
    } else if (/^\s*(?:>>?|<>)\s/.test(line)) kept.push(line);
    else body.push(line);
  }
  const read = readScript(scripts.join("\n"));
  step.checks = read.checks;
  step.passes = read.passes;
  step.script = read.rest;
  step.body = [body.join("\n").trim(), ...kept].filter(Boolean).join("\n\n");
  return step;
}

export function parseFlow(text: string): Flow {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const flow: Flow = { title: null, as: null, head: "", steps: [] };
  const [first, ...rest] = blocks(lines);
  const own = readStep(lines, first!.start, first!.end, null);
  const headEnd = own ? own.requestLine - 1 : first!.end;
  for (const line of lines.slice(0, headEnd + 1)) {
    const tag = TAG.exec(line);
    if (tag?.[1] === "flow") flow.title = tag[2]!;
    else if (tag?.[1] === "as") flow.as = tag[2]!;
  }
  flow.head = own
    ? ""
    : lines
        .slice(0, first!.end + 1)
        .join("\n")
        .trim();
  if (own) flow.steps.push({ ...own, title: own.id ?? `${own.method} ${own.url}` });
  for (const b of rest) {
    const step = readStep(lines, b.start, b.end, b.title);
    if (!step) continue;
    step.title ||= step.id ?? `${step.method} ${step.url}`;
    flow.steps.push(step);
  }
  return flow;
}

// ---------------------------------------------------------------------------
// Writing

/** The lines of one step, from its `###`. */
export function printStep(s: FlowStep): string {
  const out = [`### ${s.title}`.trimEnd()];
  if (s.id) out.push(`# @name ${s.id}`);
  if (s.needs.length) out.push(`# @needs ${s.needs.join(", ")}`);
  if (s.as) out.push(`# @as ${s.as}`);
  out.push(...s.preamble, `${s.method} ${s.url}`, ...s.headers.map(([k, v]) => `${k}: ${v}`));
  if (s.body.trim()) out.push("", s.body.trim());
  const script = [...s.checks.map(printCheck), ...s.passes.map(printPass), s.script].filter(Boolean);
  if (script.length) out.push("", "> {%", ...script, "%}");
  return out.join("\n");
}

export function printFlow(f: Pick<Flow, "title" | "as" | "head" | "steps">): string {
  const head = f.head.trim() || [f.title && `# @flow ${f.title}`, f.as && `# @as ${f.as}`].filter(Boolean).join("\n");
  return `${[head, ...f.steps.map(printStep)].filter(Boolean).join("\n\n")}\n`;
}

/** `text` with step `index` written again, the rest of the file untouched; `null` removes the step. */
export function replaceStep(text: string, index: number, step: FlowStep | null): string {
  const lines = text.split(/\r?\n/);
  const at = parseFlow(text).steps[index];
  if (!at) return text;
  const before = lines.slice(0, at.line);
  const after = lines.slice(at.endLine + 1);
  const middle = step ? [...printStep(step).split("\n"), ...(after.length ? [""] : [])] : [];
  return tidy([...before, ...middle, ...after]);
}

/** `text` with `step` before step `index` (at the end when there is none). */
export function insertStep(text: string, index: number, step: FlowStep): string {
  const lines = text.split(/\r?\n/);
  const at = parseFlow(text).steps[index];
  if (!at) return tidy([...lines, "", ...printStep(step).split("\n")]);
  return tidy([...lines.slice(0, at.line), ...printStep(step).split("\n"), "", ...lines.slice(at.line)]);
}

/** `text` with step `from` moved to where step `to` is. */
export function moveStep(text: string, from: number, to: number): string {
  const steps = parseFlow(text).steps;
  const at = steps[from];
  if (!at || from === to || !steps[to]) return text;
  const lines = text.split(/\r?\n/);
  const own = lines.slice(at.line, at.endLine + 1);
  while (own.length && !own.at(-1)!.trim()) own.pop();
  // Without a `###` of its own, a first step needs one anywhere else.
  if (!/^\s*###/.test(own[0] ?? "")) own.unshift("###");
  const rest = replaceStep(text, from, null);
  const target = parseFlow(rest).steps[to];
  const out = rest.split("\n");
  if (!target) return tidy([...out, "", ...own]);
  return tidy([...out.slice(0, target.line), ...own, "", ...out.slice(target.line)]);
}

const tidy = (lines: string[]) =>
  `${lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;

export const emptyStep = (over: Partial<FlowStep> = {}): FlowStep => ({
  title: "",
  id: null,
  needs: [],
  as: null,
  method: "GET",
  url: "",
  headers: [],
  body: "",
  checks: [],
  passes: [],
  script: "",
  preamble: [],
  line: 0,
  requestLine: 0,
  endLine: 0,
  ...over,
});

/** The `{{names}}` a step reads, dynamic ones (`$uuid`) left out. */
export function variablesOf(step: Pick<FlowStep, "url" | "headers" | "body" | "checks">): string[] {
  const text = [step.url, ...step.headers.map((h) => h[1]), step.body, ...step.checks.map((c) => c.value)].join("\n");
  return [...new Set([...text.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]!))];
}

/** `complete-a-todo` for "Complete a todo": a flow's file name. */
export const slug = (title: string) =>
  title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "flow";

/** `Complete a todo` for `complete-a-todo.http`. */
export function titleOfFile(path: string): string {
  const name = path
    .slice(path.lastIndexOf("/") + 1)
    .replace(/\.(?:http|rest)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

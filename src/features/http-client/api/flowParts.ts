/** What a flow is made of, its checks and passed values as scripts, and a step as text. */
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
  /** `>> file`, `<> file` and `> handler.js` lines below the request, as written. */
  after?: string[];
  /** The number the request has where it is sent: `run` lines count too. */
  request?: number;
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

/** What `client.assert` gets for a check. */
export function condition(c: Check): string {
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

interface Part {
  from: number;
  to: number;
}
interface Scanned {
  checks: { check: Check; name: string; span: Part; at: { name: Part; condition: Part } }[];
  passes: { pass: PassOn; span: Part; at: { name: Part; value: Part } }[];
  /** What the form can't show, as written. */
  rest: string;
}

/** The checks and passed values of a handler script with their places in it. */
export function scanScript(code: string): Scanned {
  // The same length, so places hold: a `\r` counts as the space it looks like.
  const script = code.replace(/\r\n/g, " \n");
  const checks: Scanned["checks"] = [];
  const passes: Scanned["passes"] = [];
  const spanOf = (from: number, whole: string): Part => ({ from, to: from + whole.trimEnd().length });
  for (const m of script.matchAll(TEST)) {
    const body = m[1] ?? m[2] ?? "";
    // `client.assert(condition, "message")`: the message repeats the test's name.
    const condition = body.replace(/,\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*$/, "");
    const check = readCondition(condition);
    if (!check) continue;
    const quoted = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/.exec(m[0])!;
    const assert = m[0].indexOf("client.assert(", quoted.index + quoted[0].length) + "client.assert(".length;
    const lead = condition.length - condition.trimStart().length;
    const at = m.index + assert + lead;
    checks.push({
      check,
      name: unquoted(quoted[0]),
      span: spanOf(m.index, m[0]),
      at: {
        name: { from: m.index + quoted.index, to: m.index + quoted.index + quoted[0].length },
        condition: { from: at, to: at + condition.trim().length },
      },
    });
  }
  for (const m of script.matchAll(PASS)) {
    if (checks.some((c) => m.index >= c.span.from && m.index < c.span.to)) continue;
    const from = subjectOf(m[3]!);
    if (from === null) continue;
    const name = m.index + m[0].indexOf(m[1]! + m[2]! + m[1]!);
    const value = m[0].indexOf(m[3]!, m[0].indexOf(",", name - m.index + m[2]!.length + 2) + 1) + m.index;
    passes.push({
      pass: { from, name: m[2]! },
      span: spanOf(m.index, m[0]),
      at: { name: { from: name, to: name + m[2]!.length + 2 }, value: { from: value, to: value + m[3]!.length } },
    });
  }
  let rest = "";
  let at = 0;
  for (const { span } of [...checks, ...passes].sort((a, b) => a.span.from - b.span.from)) {
    rest += code.slice(at, span.from);
    at = span.to;
  }
  rest += code.slice(at);
  const left = rest
    .replace(/\r\n/g, "\n")
    .replace(/\n[ \t]*(?=\n)/g, "")
    .trim();
  return { checks, passes, rest: left };
}

function unquoted(text: string): string {
  try {
    return JSON.parse(text.startsWith("'") ? `"${text.slice(1, -1).replace(/"/g, '\\"')}"` : text) as string;
  } catch {
    return text.slice(1, -1);
  }
}

/** The checks and passed values of a handler script, and the rest of it. */
export function readScript(script: string): { checks: Check[]; passes: PassOn[]; rest: string } {
  const { checks, passes, rest } = scanScript(script);
  return { checks: checks.map((c) => c.check), passes: passes.map((p) => p.pass), rest };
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
  if (s.after?.length) out.push("", ...s.after);
  const script = [...s.checks.map(printCheck), ...s.passes.map(printPass), s.script].filter(Boolean);
  if (script.length) out.push("", "> {%", ...script, "%}");
  return out.join("\n");
}

export function printFlow(f: Pick<Flow, "title" | "as" | "head" | "steps">): string {
  const head = f.head.trim() || [f.title && `# @flow ${f.title}`, f.as && `# @as ${f.as}`].filter(Boolean).join("\n");
  return `${[head, ...f.steps.map(printStep)].filter(Boolean).join("\n\n")}\n`;
}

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
  return variablesIn(
    [step.url, ...step.headers.map((h) => h[1]), step.body, ...step.checks.map((c) => c.value)].join("\n"),
  );
}

export const variablesIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]!)),
];

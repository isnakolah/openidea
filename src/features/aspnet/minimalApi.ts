/**
 * ASP.NET Core minimal-API routes from C# sources: a tolerant syntax scan, no compiler. It reads
 * `MapGet` / `MapPost` / `MapPut` / `MapDelete` / `MapPatch` / `MapMethods` calls with a literal
 * route or one built from `const string`s (`Routes.Auth.Login`, `Collection + "/{id}"`,
 * `$"{Item}/complete"`), the prefixes of `MapGroup` (also through a group passed to an extension
 * method: `api.MapTodoEndpoints()`), and the type that handles each one (`.WithName(...)`, an
 * `[AsParameters]` request type or `IRequestPipeline<TRequest, …>`).
 */

export interface CSharpSource {
  path: string;
  /** Relative to the project folder, for display. */
  rel: string;
  text: string;
}

export interface MinimalApiRoute {
  /** `GET`, `POST`, …; `MapMethods` lists several. */
  methods: string[];
  /** The full template with its group prefixes, `/api/v1/todos/{id:int}`. */
  template: string;
  path: string;
  rel: string;
  /** 0-based line and UTF-16 column of the `Map…` call. */
  line: number;
  col: number;
  /** `.WithName(...)`: the endpoint's name (often its request type's). */
  name: string | null;
  /** Types that may handle the request, most likely first. */
  handlerTypes: string[];
  /** The class declaring the call (`AuthEndpoints`). */
  owner: string | null;
  /** `.RequireAuthorization(…)`'s first argument as written (`AuthPolicy.Scope.Write`). */
  authorization: string | null;
  /** The type of `.WithCommon…ApiResponses<T>()` / `.Produces<T>()`. */
  responseType: string | null;
  /** The use case or handler interface the handler lambda takes (`ICreateScopeUseCase`). */
  useCaseType: string | null;
}

const MAP_METHODS: Record<string, string> = {
  MapGet: "GET",
  MapPost: "POST",
  MapPut: "PUT",
  MapDelete: "DELETE",
  MapPatch: "PATCH",
};

/** Comments blanked out (offsets and line breaks kept), so a commented-out `MapGet` isn't a route. */
export function maskComments(text: string): string {
  let out = "";
  let i = 0;
  const n = text.length;
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  while (i < n) {
    const c = text[i]!;
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? n : end;
      out += blank(text.slice(i, stop));
      i = stop;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      out += blank(text.slice(i, stop));
      i = stop;
    } else if (c === '"' || c === "'" || ((c === "@" || c === "$") && /^[@$]*"/.test(text.slice(i, i + 3)))) {
      const end = stringEnd(text, i);
      out += text.slice(i, end);
      i = end;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** The offset just after the string or char literal starting at `i` (`"…"`, `@"…"`, `$"…"`, `"""…"""`, `'x'`). */
function stringEnd(text: string, i: number): number {
  let j = i;
  let verbatim = false;
  while (text[j] === "@" || text[j] === "$") {
    if (text[j] === "@") verbatim = true;
    j++;
  }
  const quote = text[j];
  if (quote === "'") {
    j++;
    while (j < text.length && text[j] !== "'" && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
    return Math.min(text.length, j + 1);
  }
  // Raw string literal: three or more quotes, closed by as many.
  const run = /^"{3,}/.exec(text.slice(j))?.[0];
  if (run) {
    const end = text.indexOf(run, j + run.length);
    return end < 0 ? text.length : end + run.length;
  }
  j++;
  let depth = 0;
  while (j < text.length) {
    const ch = text[j]!;
    if (!verbatim && ch === "\\") {
      j += 2;
      continue;
    }
    if (ch === "{" && text[j + 1] !== "{") depth++;
    else if (ch === "}" && depth > 0) depth--;
    if (ch === '"' && depth === 0) {
      if (verbatim && text[j + 1] === '"') {
        j += 2;
        continue;
      }
      return j + 1;
    }
    if (ch === "\n" && !verbatim) return j;
    j++;
  }
  return text.length;
}

/** The offset of the bracket closing the one at `open` (`(`, `{`, `[`, `<`), skipping strings. */
function closing(text: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const stack: string[] = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (isStringStart(text, i)) {
      i = stringEnd(text, i) - 1;
      continue;
    }
    if (pairs[c]) stack.push(pairs[c]!);
    else if (c === ")" || c === "}" || c === "]") {
      if (stack.pop() !== c) return -1;
      if (!stack.length) return i;
    }
  }
  return -1;
}

/** Top-level comma-separated arguments of the call whose `(` is at `open`. */
function argumentsAt(text: string, open: number): { args: string[]; end: number } | null {
  const end = closing(text, open);
  if (end < 0) return null;
  const args: string[] = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open + 1; i < end; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'" || ((c === "@" || c === "$") && /^[@$]*"/.test(text.slice(i, i + 3)))) {
      i = stringEnd(text, i) - 1;
      continue;
    }
    if (c === "(" || c === "{" || c === "[" || c === "<") depth++;
    else if (c === ")" || c === "}" || c === "]" || (c === ">" && text[i - 1] !== "=")) depth = Math.max(0, depth - 1);
    else if (c === "," && depth === 0) {
      args.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = text.slice(start, end).trim();
  if (last || args.length) args.push(last);
  return { args, end };
}

// ---------------------------------------------------------------------------
// Constants

/** `const string` values by their names: `Routes.Auth.Login`, and each shorter suffix of it. */
export class Constants {
  private readonly exprs = new Map<string, { expr: string; scope: string[] }[]>();

  add(qualified: string[], expr: string) {
    const scope = qualified.slice(0, -1);
    for (let i = 0; i < qualified.length; i++) {
      const key = qualified.slice(i).join(".");
      const list = this.exprs.get(key) ?? [];
      list.push({ expr, scope });
      this.exprs.set(key, list);
    }
  }

  /** The value of `name`, read from where it is used (`scope`: the classes around the use). */
  resolve(name: string, scope: readonly string[] = [], depth = 0): string | null {
    const found = this.lookup(name, scope);
    if (!found || depth > 8) return null;
    return evaluate(found.expr, this, found.scope, depth + 1);
  }

  private lookup(name: string, scope: readonly string[]) {
    // The nearest enclosing class first, as C# looks a simple name up.
    for (let i = scope.length; i >= 0; i--) {
      const list = this.exprs.get([...scope.slice(0, i), name].join("."));
      if (list?.length) return list[0]!;
    }
    const list = this.exprs.get(name);
    return list?.length === 1 ? list[0]! : (list?.[0] ?? null);
  }
}

/** The text of a C# string expression: literals, constants, `+`, interpolation, `nameof`. */
export function evaluate(expr: string, constants: Constants, scope: readonly string[] = [], depth = 0): string | null {
  const parts = splitConcat(expr.trim());
  let out = "";
  for (const part of parts) {
    const value = evaluatePart(part.trim(), constants, scope, depth);
    if (value === null) return null;
    out += value;
  }
  return out;
}

function splitConcat(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i]!;
    if (c === '"' || ((c === "@" || c === "$") && /^[@$]*"/.test(expr.slice(i, i + 3)))) {
      i = stringEnd(expr, i) - 1;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "+" && depth === 0) {
      parts.push(expr.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(expr.slice(start));
  return parts;
}

function evaluatePart(part: string, constants: Constants, scope: readonly string[], depth: number): string | null {
  while (part.startsWith("(") && closing(part, 0) === part.length - 1) part = part.slice(1, -1).trim();
  const raw = /^("{3,})([\s\S]*)\1$/.exec(part);
  if (raw) return raw[2]!.trim();
  const literal = /^(\$?@?|@?\$?)"/.exec(part);
  if (literal) {
    const verbatim = literal[1]!.includes("@");
    const interpolated = literal[1]!.includes("$");
    const body = part.slice(literal[0].length, -1);
    let text = verbatim ? body.replace(/""/g, '"') : body.replace(/\\(.)/g, "$1");
    if (!interpolated) return text;
    text = text.replace(/\{\{/g, "\uE000").replace(/\}\}/g, "\uE001");
    let failed = false;
    text = text.replace(/\{([^{}]+)\}/g, (_, inner: string) => {
      const value = evaluate(inner.split(":")[0]!, constants, scope, depth);
      if (value === null) failed = true;
      return value ?? "";
    });
    return failed ? null : text.replace(/\uE000/g, "{").replace(/\uE001/g, "}");
  }
  const nameOf = /^nameof\s*\(\s*([\w.]+)\s*\)$/.exec(part);
  if (nameOf) return nameOf[1]!.split(".").pop()!;
  if (/^[A-Za-z_][\w.]*$/.test(part)) return constants.resolve(part.replace(/^global::/, ""), scope, depth);
  return null;
}

// ---------------------------------------------------------------------------
// Files

interface ScopeAt {
  /** Classes around the offset, outermost first. */
  classes: string[];
  /**
   * The method around it that takes a builder `param`: the `this` parameter of an extension
   * method (`index` null), or a plain parameter at `index` (`MapPostEndpoints(versions, group)`).
   */
  method: { name: string; param: string; index: number | null } | null;
  /** The file's `namespace`. */
  namespace: string;
}

interface Assignment {
  name: string;
  expr: string;
  offset: number;
  method: string | null;
}

interface MapCall {
  verb: string;
  methods: string[];
  routeExpr: string;
  receiver: string;
  offset: number;
  args: string[];
  chain: string;
  scope: ScopeAt;
}

interface ParsedFile {
  source: CSharpSource;
  text: string;
  assignments: Assignment[];
  calls: MapCall[];
  /** Extension methods called on a builder: `api.MapTodoEndpoints()`. */
  extensionCalls: { method: string; receiver: string; offset: number; scope: ScopeAt }[];
  /** Plain calls at the start of a statement: `MapPostEndpoints(versionSet, group)`. */
  plainCalls: { method: string; args: string[]; offset: number; scope: ScopeAt }[];
  /** Extension methods declared: their builder parameter. */
  extensions: Map<string, string>;
}

const TYPE_DECL = /\b(?:class|struct|record|interface)\s+([A-Za-z_]\w*)/y;
const EXTENSION =
  /\b([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(\s*this\s+(?:RouteGroupBuilder|IEndpointRouteBuilder|WebApplication|IApplicationBuilder)\s+([A-Za-z_]\w*)/y;
const CONST = /\bconst\s+string\s+([A-Za-z_]\w*)\s*=\s*/y;
const PLAIN_METHOD = /\b([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(/y;
const BUILDER_PARAM = /^(?:\[[^\]]*\]\s*)*(?:RouteGroupBuilder|IEndpointRouteBuilder|WebApplication)\s+([A-Za-z_]\w*)$/;
const NOT_METHODS = new Set([
  "if",
  "while",
  "for",
  "foreach",
  "switch",
  "using",
  "lock",
  "catch",
  "fixed",
  "async",
  "nameof",
  "return",
  "when",
]);

/** Whether a string or char literal starts at `i`. */
function isStringStart(text: string, i: number): boolean {
  const c = text[i];
  return c === '"' || c === "'" || ((c === "@" || c === "$") && /^[@$]*"/.test(text.slice(i, i + 4)));
}

/** The last character before `i` that isn't whitespace, and the one before it. */
function previousSignificant(text: string, i: number): string {
  let j = i - 1;
  while (j >= 0 && /\s/.test(text[j]!)) j--;
  return j < 0 ? "" : text.slice(Math.max(0, j - 1), j + 1);
}

/**
 * One pass over a file: the classes and extension methods around each statement, its constants,
 * group variables, Map calls and extension-method calls. Comments are blanked first.
 */
function scan(source: CSharpSource, constants: Constants): ParsedFile {
  const text = maskComments(source.text);
  type Frame = {
    kind: "class" | "method" | "other";
    name: string;
    param?: string;
    index?: number | null;
    end?: number;
  };
  const stack: Frame[] = [];
  let pendingClass: string | null = null;
  let pendingMethod: { name: string; param: string; index: number | null } | null = null;
  const parsed: ParsedFile = {
    source,
    text,
    assignments: [],
    calls: [],
    extensionCalls: [],
    plainCalls: [],
    extensions: new Map(),
  };
  const namespace = /\bnamespace\s+([\w.]+)/.exec(text)?.[1] ?? "";
  const scopeNow = (): ScopeAt => {
    const method = [...stack].reverse().find((s) => s.kind === "method");
    return {
      classes: stack.filter((s) => s.kind === "class").map((s) => s.name),
      method: method ? { name: method.name, param: method.param!, index: method.index ?? null } : null,
      namespace,
    };
  };
  for (let i = 0; i < text.length; i++) {
    // An expression-bodied extension method's scope ends with its statement.
    while (stack.length && stack[stack.length - 1]!.end !== undefined && i > stack[stack.length - 1]!.end!) stack.pop();
    const c = text[i]!;
    if (isStringStart(text, i)) {
      i = stringEnd(text, i) - 1;
      continue;
    }
    if (c === "{") {
      if (pendingClass) stack.push({ kind: "class", name: pendingClass });
      else if (pendingMethod) stack.push({ kind: "method", ...pendingMethod });
      else stack.push({ kind: "other", name: "" });
      pendingClass = null;
      pendingMethod = null;
      continue;
    }
    if (c === "}") {
      if (stack.length && stack[stack.length - 1]!.end !== undefined) stack.pop();
      stack.pop();
      continue;
    }
    if (c === ";") {
      // `record R(int Id);` and an abstract member open no block.
      pendingClass = null;
      pendingMethod = null;
      continue;
    }
    if (!/[A-Za-z_]/.test(c) || (i > 0 && /[\w.]/.test(text[i - 1]!))) continue;
    TYPE_DECL.lastIndex = i;
    const type = TYPE_DECL.exec(text);
    if (type) {
      pendingClass = type[1]!;
      i = TYPE_DECL.lastIndex - 1;
      continue;
    }
    EXTENSION.lastIndex = i;
    const ext = EXTENSION.exec(text);
    if (ext) {
      parsed.extensions.set(ext[1]!, ext[2]!);
      const close = closing(text, text.indexOf("(", i));
      if (
        close >= 0 &&
        text
          .slice(close + 1)
          .trimStart()
          .startsWith("=>")
      ) {
        // `=> group.MapGet(…);` has no block: its scope is the arrow's statement.
        stack.push({ kind: "method", name: ext[1]!, param: ext[2]!, index: null, end: statementEnd(text, close + 1) });
        i = close;
      } else {
        pendingMethod = { name: ext[1]!, param: ext[2]!, index: null };
      }
      continue;
    }
    const plain = plainBuilderMethod(text, i);
    if (plain) {
      if (plain.arrow) {
        stack.push({ kind: "method", ...plain.method, end: statementEnd(text, plain.close + 1) });
        i = plain.close;
      } else {
        pendingMethod = plain.method;
        i = plain.close;
      }
      continue;
    }
    CONST.lastIndex = i;
    const constant = CONST.exec(text);
    if (constant) {
      const end = statementEnd(text, CONST.lastIndex);
      constants.add([...scopeNow().classes, constant[1]!], text.slice(CONST.lastIndex, end));
      i = end;
      continue;
    }
    readStatementParts(text, i, parsed, scopeNow);
  }
  return parsed;
}

/**
 * A method declaration at `i` with a builder parameter that isn't `this`
 * (`static void MapPostEndpoints(ApiVersionSet versions, RouteGroupBuilder group) {`).
 */
function plainBuilderMethod(
  text: string,
  i: number,
): { method: { name: string; param: string; index: number }; close: number; arrow: boolean } | null {
  PLAIN_METHOD.lastIndex = i;
  const m = PLAIN_METHOD.exec(text);
  if (!m || NOT_METHODS.has(m[1]!)) return null;
  // A declaration follows a return type or modifier, not `.`, `=` or an operator.
  if (!/[\w>\]?]$/.test(previousSignificant(text, i))) return null;
  const open = PLAIN_METHOD.lastIndex - 1;
  const parsed = argumentsAt(text, open);
  if (!parsed) return null;
  const after = text.slice(parsed.end + 1).trimStart();
  const arrow = after.startsWith("=>");
  if (!arrow && !after.startsWith("{")) return null;
  for (let index = 0; index < parsed.args.length; index++) {
    const param = BUILDER_PARAM.exec(parsed.args[index]!.trim());
    if (param) return { method: { name: m[1]!, param: param[1]!, index }, close: parsed.end, arrow };
  }
  return null;
}

function statementEnd(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    const c = text[i]!;
    if (isStringStart(text, i)) {
      i = stringEnd(text, i) - 1;
      continue;
    }
    if (c === "(" || c === "[") {
      const end = closing(text, i);
      if (end < 0) return text.length;
      i = end;
      continue;
    }
    if (c === ";" || c === "{" || c === "}") return i;
  }
  return text.length;
}

const ASSIGN = /([A-Za-z_]\w*)\s*=(?![=>])\s*/y;
const MAP_CALL = /\.\s*(MapGet|MapPost|MapPut|MapDelete|MapPatch|MapMethods)\s*\(/g;
const EXT_CALL = /\.\s*(Map[A-Za-z_]\w*)\s*\(/g;

/**
 * At an identifier: notes `x = <expr>` when the expression is a group (or another variable), and
 * at the start of a statement collects its Map calls and extension-method calls.
 */
function readStatementParts(text: string, i: number, parsed: ParsedFile, scopeNow: () => ScopeAt) {
  ASSIGN.lastIndex = i;
  const assign = ASSIGN.exec(text);
  if (assign) {
    const end = statementEnd(text, ASSIGN.lastIndex);
    const expr = text.slice(ASSIGN.lastIndex, end);
    if (/\bMapGroup\s*\(/.test(expr) || /^[A-Za-z_]\w*\s*$/.test(expr)) {
      parsed.assignments.push({ name: assign[1]!, expr, offset: i, method: scopeNow().method?.name ?? null });
    }
  }
  const prev = previousSignificant(text, i);
  const atStatementStart = !prev || /[;{}]$/.test(prev) || prev === "=>";
  if (!atStatementStart) return;
  const end = statementEnd(text, i);
  const statement = text.slice(i, end);
  const scope = scopeNow();
  MAP_CALL.lastIndex = 0;
  for (let call = MAP_CALL.exec(statement); call; call = MAP_CALL.exec(statement)) {
    const open = i + call.index + call[0].length - 1;
    const parsedArgs = argumentsAt(text, open);
    if (!parsedArgs) continue;
    // A Map call inside this one's lambda is its own statement.
    MAP_CALL.lastIndex = parsedArgs.end - i;
    const verb = call[1]!;
    let args = parsedArgs.args;
    let methods = MAP_METHODS[verb] ? [MAP_METHODS[verb]!] : [];
    if (verb === "MapMethods") {
      methods = [...(args[1] ?? "").matchAll(/"([A-Za-z]+)"/g)].map((x) => x[1]!.toUpperCase());
      args = [args[0] ?? "", ...args.slice(2)];
    }
    parsed.calls.push({
      verb,
      methods,
      routeExpr: args[0] ?? "",
      receiver: text.slice(i, i + call.index),
      offset: i + call.index + call[0].indexOf("M"),
      args: args.slice(1),
      chain: text.slice(parsedArgs.end + 1, statementEnd(text, parsedArgs.end + 1)),
      scope,
    });
  }
  const plain = /^([A-Za-z_]\w*)\s*\(/.exec(statement);
  if (plain && !NOT_METHODS.has(plain[1]!)) {
    const parsedArgs = argumentsAt(text, i + plain[0].length - 1);
    if (parsedArgs) parsed.plainCalls.push({ method: plain[1]!, args: parsedArgs.args, offset: i, scope });
  }
  EXT_CALL.lastIndex = 0;
  for (let call = EXT_CALL.exec(statement); call; call = EXT_CALL.exec(statement)) {
    const method = call[1]!;
    if (MAP_METHODS[method] || method === "MapGroup" || method === "MapMethods") continue;
    parsed.extensionCalls.push({ method, receiver: statement.slice(0, call.index), offset: i + call.index, scope });
  }
}

// ---------------------------------------------------------------------------
// Prefixes and routes

interface Index {
  files: ParsedFile[];
  constants: Constants;
}

function joinRoute(...parts: string[]): string {
  const segments = parts.map((p) => p.replace(/^~/, "").replace(/^\/+|\/+$/g, "")).filter((p) => p.length > 0);
  return `/${segments.join("/")}`;
}

/**
 * The route prefixes a builder expression stands for (`app.MapGroup("api").MapGroup(Routes.V1)`,
 * a group variable, a builder parameter): one per way the code reaches it.
 */
function prefixesOf(expr: string, file: ParsedFile, offset: number, scope: ScopeAt, index: Index, depth = 0): string[] {
  if (depth > 8) return [""];
  const trimmed = expr.trim().replace(/^(?:return|await|var)\s+/, "");
  const base = /^(?:\(\s*)?([A-Za-z_]\w*)/.exec(trimmed)?.[1] ?? "";
  const groups: string[] = [];
  const groupCall = /\.\s*MapGroup\s*\(/g;
  for (let m = groupCall.exec(trimmed); m; m = groupCall.exec(trimmed)) {
    const args = argumentsAt(trimmed, m.index + m[0].length - 1);
    const value = args ? evaluate(args.args[0] ?? "", index.constants, scope.classes) : null;
    if (value === null) return [];
    groups.push(value);
  }
  const bases = basePrefixes(base, file, offset, scope, index, depth);
  return bases.map((b) => joinRoute(b, ...groups));
}

function basePrefixes(name: string, file: ParsedFile, offset: number, scope: ScopeAt, index: Index, depth: number) {
  // The nearest assignment before the use, in the same method when there is one there.
  const assignment = file.assignments
    .filter((a) => a.name === name && a.offset < offset && a.method === (scope.method?.name ?? null))
    .pop();
  if (assignment && assignment.expr.trim() !== name) {
    return prefixesOf(assignment.expr, file, assignment.offset, scope, index, depth + 1);
  }
  if (scope.method && scope.method.param === name) {
    const method = scope.method;
    if (method.index === null) {
      const callers = nearest(
        scope.namespace,
        index.files.flatMap((f) => f.extensionCalls.filter((c) => c.method === method.name).map((c) => ({ f, c }))),
      );
      if (!callers.length) return [""];
      const found = callers.flatMap(({ f, c }) => prefixesOf(c.receiver, f, c.offset, c.scope, index, depth + 1));
      return [...new Set(found)];
    }
    // A private helper is called from its own file: look there first.
    const own = file.plainCalls.filter((c) => c.method === method.name).map((c) => ({ f: file, c }));
    const callers = own.length
      ? own
      : nearest(
          scope.namespace,
          index.files.flatMap((f) => f.plainCalls.filter((c) => c.method === method.name).map((c) => ({ f, c }))),
        );
    const found = callers.flatMap(({ f, c }) => {
      const arg = c.args[method.index!];
      return arg === undefined ? [] : prefixesOf(arg, f, c.offset, c.scope, index, depth + 1);
    });
    return found.length ? [...new Set(found)] : [""];
  }
  return [""];
}

/**
 * The callers in the namespace closest to `namespace` (`…Web.Endpoints.V1` calls into
 * `…Web.Endpoints`, not into `…Api.Endpoints`, when two projects use the same method names).
 */
function nearest<T extends { c: { scope: ScopeAt } }>(namespace: string, callers: T[]): T[] {
  const shared = (other: string) => {
    const a = namespace.split(".");
    const b = other.split(".");
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n;
  };
  const best = Math.max(-1, ...callers.map(({ c }) => shared(c.scope.namespace)));
  return callers.filter(({ c }) => shared(c.scope.namespace) === best);
}

/** Types named by a Map call that may handle its request: its name, `[AsParameters]` type, pipeline request. */
function handlerTypesOf(
  call: MapCall,
  index: Index,
  scope: readonly string[],
): { name: string | null; types: string[]; useCaseType: string | null } {
  const named = /\.\s*WithName\s*\(/.exec(call.chain);
  let name: string | null = null;
  if (named) {
    const args = argumentsAt(call.chain, named.index + named[0].length - 1);
    name = args ? evaluate(args.args[0] ?? "", index.constants, scope) : null;
  }
  const handler = call.args.join(",");
  const types: string[] = [];
  const push = (t: string | undefined) => {
    const simple = t?.split(".").pop();
    if (simple && /^[A-Z]\w*$/.test(simple) && !types.includes(simple)) types.push(simple);
  };
  if (name) push(name);
  push(/\[\s*AsParameters\s*\]\s*([\w.]+)/.exec(handler)?.[1]);
  push(/\bIRequest(?:Pipeline|Handler)\s*<\s*([\w.]+)/.exec(handler)?.[1]);
  // A method group: `MapGet("/x", TodoHandlers.List)`.
  const group = /^([A-Z][\w]*)\.([A-Z]\w*)$/.exec(call.args[0]?.trim() ?? "");
  if (group) push(group[1]);
  // A request body parameter: `(CreateTodoCommand request, …) =>`.
  for (const m of handler.matchAll(/[(,]\s*([A-Z]\w*(?:Command|Query|Request))\s+[a-z_]\w*\s*[,)]/g)) push(m[1]);
  const useCaseType = /\b(I[A-Z]\w*(?:UseCase|Handler))\s+[a-z_]\w*\s*[,)]/.exec(handler)?.[1] ?? null;
  return { name, types, useCaseType };
}

/** `.RequireAuthorization(…)`'s policy and the response type of the route's chained calls. */
function chainFacts(chain: string): { authorization: string | null; responseType: string | null } {
  const auth = /\.\s*RequireAuthorization\s*\(/.exec(chain);
  const args = auth ? argumentsAt(chain, auth.index + auth[0].length - 1) : null;
  const authorization = args?.args.filter(Boolean).join(", ") || null;
  const responseType =
    /\.\s*(?:WithCommon\w*ApiResponses|Produces\w*)\s*<\s*([\w.]+(?:<[\w.<>, ]*>)?)\s*>/.exec(chain)?.[1] ?? null;
  return { authorization, responseType };
}

/** Every minimal-API route of `sources`. */
export function minimalApiRoutes(sources: readonly CSharpSource[]): MinimalApiRoute[] {
  const constants = new Constants();
  const files = sources.map((s) => scan(s, constants));
  const index: Index = { files, constants };
  const routes: MinimalApiRoute[] = [];
  for (const file of files) {
    for (const call of file.calls) {
      const route = evaluate(call.routeExpr, constants, call.scope.classes);
      if (route === null) continue;
      const prefixes = prefixesOf(call.receiver, file, call.offset, call.scope, index);
      const { name, types, useCaseType } = handlerTypesOf(call, index, call.scope.classes);
      const { authorization, responseType } = chainFacts(call.chain);
      const before = file.source.text.slice(0, call.offset);
      const line = before.split("\n").length - 1;
      const col = call.offset - (before.lastIndexOf("\n") + 1);
      for (const prefix of prefixes.length ? prefixes : [""]) {
        routes.push({
          methods: call.methods,
          template: joinRoute(prefix, route),
          path: file.source.path,
          rel: file.source.rel,
          line,
          col,
          name,
          handlerTypes: types,
          owner: call.scope.classes[call.scope.classes.length - 1] ?? null,
          authorization,
          responseType,
          useCaseType,
        });
      }
    }
  }
  return routes;
}

// ---------------------------------------------------------------------------
// Matching requests

/** How well `path` fits `template`: null when it doesn't; more literal segments score higher. */
export function matchTemplate(template: string, path: string): number | null {
  const want = template.split("/").filter(Boolean);
  const got = path.split("/").filter(Boolean);
  let score = 0;
  for (let i = 0; i < want.length; i++) {
    const segment = want[i]!;
    const param = /^\{(\*{1,2})?([^}:?=]+)[^}]*?(\?)?\}$/.exec(segment);
    if (param?.[1]) return score + 0.5; // catch-all takes the rest
    const value = got[i];
    if (value === undefined) {
      if (param?.[3] || (param && /=/.test(segment))) continue; // optional or defaulted
      return null;
    }
    if (param) {
      const constraint = /:([a-z]+)/i.exec(segment)?.[1]?.toLowerCase();
      if (!fitsConstraint(constraint, value)) return null;
      score += 1;
    } else if (segment.includes("{")) {
      // A complex segment (`{name}.{ext}`): its literal parts must appear.
      const pattern = segment
        .split(/\{[^}]+\}/)
        .map((s) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&"))
        .join(".+");
      if (!new RegExp(`^${pattern}$`, "i").test(value)) return null;
      score += 2;
    } else {
      if (segment.toLowerCase() !== value.toLowerCase()) return null;
      score += 3;
    }
  }
  return got.length > want.length ? null : score;
}

function fitsConstraint(constraint: string | undefined, value: string): boolean {
  switch (constraint) {
    case "int":
    case "long":
      return /^-?\d+$/.test(value);
    case "guid":
      return /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(value);
    case "bool":
      return /^(?:true|false)$/i.test(value);
    case "double":
    case "decimal":
    case "float":
      return /^-?\d+(?:\.\d+)?$/.test(value);
    case "alpha":
      return /^[a-z]+$/i.test(value);
    default:
      return true;
  }
}

/** The route that serves `method` `path` (`/api/v1/todos/3`), preferring the most specific template. */
export function routeFor(routes: readonly MinimalApiRoute[], method: string, path: string): MinimalApiRoute | null {
  const verb = method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase();
  let best: { route: MinimalApiRoute; score: number } | null = null;
  const clean = decodePath(path.replace(/[?#].*$/, ""));
  for (const route of routes) {
    if (!route.methods.includes(verb)) continue;
    const score = matchTemplate(route.template, clean);
    if (score !== null && (!best || score > best.score)) best = { route, score };
  }
  return best?.route ?? null;
}

function decodePath(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Requests answered by a library rather than the app's code, with its name. */
export function libraryFor(path: string): string | null {
  const p = path.toLowerCase();
  if (/^\/swagger(?:\/|$)/.test(p)) return "Swashbuckle";
  if (/^\/scalar(?:\/|$)/.test(p)) return "Scalar";
  if (/^\/openapi\/[^/]+\.json$/.test(p)) return "ASP.NET Core OpenAPI";
  if (/^\/_framework\//.test(p) || /^\/_vs\//.test(p)) return "ASP.NET Core";
  return null;
}

// ---------------------------------------------------------------------------
// Handlers

/**
 * The 0-based line of the method handling `type` in `text`: `HandleAsync(XCommand request…)` (or
 * `Handle`, `Handler`), else the type's declaration. Null when neither is in the file.
 */
export function handlerLine(text: string, type: string): { line: number; symbol: string } | null {
  const escaped = type.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  const masked = maskComments(text);
  const handle = new RegExp(
    `\\b(Handle(?:Async)?|Execute(?:Async)?|Invoke(?:Async)?)\\s*\\(\\s*(?:[\\w.]+\\.)?${escaped}\\b`,
  );
  const declaration = new RegExp(`\\b(?:class|record|struct|interface)\\s+${escaped}\\b`);
  const found = handle.exec(masked);
  if (found) return { line: lineAt(masked, found.index), symbol: `${type}.${found[1]}` };
  const declared = declaration.exec(masked);
  if (declared) return { line: lineAt(masked, declared.index), symbol: type };
  return null;
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split("\n").length - 1;

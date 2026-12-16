/**
 * A flow as an xUnit test in the project's own style: the namespace, base class, usings and
 * sign-in of an existing test, then one request per step. Kept only once it compiles and passes.
 */
import { pathOf } from "./cover";
import { routeFor, type CsProperty, type CsType, type ProjectCode, type StepTypes } from "./csharpTypes";
import { isEach, pathParts, type Check, type Flow, type FlowStep } from "./flowFile";

/** What the example test says about how this project writes them. */
export interface TestStyle {
  usings: string[];
  namespace: string | null;
  /** `(\n    Factory factory\n) : IntegrationTestBase(factory)`, between the class name and `{`. */
  header: string;
  /** The `HttpClient` the tests use. */
  client: string;
  /** Arrange lines up to and including the one that signs the client in. */
  signIn: string[];
  /** `Factory.CreateClient()`, where the tests make another client. */
  newClient: string | null;
  /** `[Fact]` or `[Test]`. */
  attribute: string;
  fluent: boolean;
  /** `Suite` of `CompleteTodoJourney`. */
  suffix: string;
}

/** Reads the style of `text`; null when it isn't a test class. */
export function readStyle(text: string): TestStyle | null {
  const attribute = /\[(Fact|Theory|Test|TestMethod)\b/.exec(text)?.[1];
  const cls = /\bclass\s+(\w+)([^{]*)\{/.exec(text);
  if (!attribute || !cls) return null;
  const namespace = /^\s*namespace\s+([\w.]+)/m.exec(text)?.[1] ?? null;
  const client =
    /\b(_?[Cc]lient|_?http[Cc]lient)\s*\.\s*(?:Get|Post|Put|Patch|Delete|Send|Set|Default)/.exec(text)?.[1] ?? "Client";
  return {
    usings: [...text.matchAll(/^\s*(using\s+(?!var\b)[\w.= ]+;)/gm)].map((m) => m[1]!),
    namespace,
    header: cls[2]!.trimEnd(),
    client,
    signIn: signInOf(text, client),
    // A primary constructor's own parameter can't be used twice without a warning.
    newClient: /[\s=(]((?:_|this\.)?[A-Z_]\w*\.CreateClient\(\))/.exec(text)?.[1] ?? null,
    attribute: attribute === "Theory" ? "Fact" : attribute,
    fluent: /\.Should\(\)/.test(text),
    suffix: /(Journey|Flow|Tests?|Scenario)$/.exec(cls[1]!)?.[1] ?? "Tests",
  };
}

/** The first test's statements up to the one that puts a token on the client. */
function signInOf(text: string, client: string): string[] {
  for (const method of text.matchAll(/\basync\s+Task\s+\w+\s*\([^)]*\)\s*\{/g)) {
    const body = text.slice(method.index + method[0].length);
    const end = body.search(/\n {4}\}/);
    const own = end < 0 ? body : body.slice(0, end);
    const at = new RegExp(
      String.raw`${client}\s*\.\s*(?:SetBearerToken|DefaultRequestHeaders\s*\.\s*Authorization|AsUser|Authenticate\w*|SignIn\w*|LogIn\w*)`,
    ).exec(own);
    if (!at) continue;
    const stop = own.indexOf(";", at.index);
    const before = own.slice(0, at.index);
    // Requests before the sign-in belong to that test's own story, not to every test.
    if (new RegExp(String.raw`${client}\s*\.\s*(?:Get|Post|Put|Patch|Delete|Send)\w*Async`).test(before)) continue;
    return own
      .slice(0, stop + 1)
      .split("\n")
      .map((l) => l.replace(/^ {8}/, "").trimEnd())
      .filter((l) => l.trim() && !/^\s*\/\/\s*(?:Arrange|Act|Assert)\b/i.test(l));
  }
  return [];
}

const pascal = (text: string) =>
  text
    .normalize("NFKD")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("")
    .replace(/^(\d)/, "_$1");
const local = (text: string) => {
  const name = pascal(text);
  return name.charAt(0).toLowerCase() + name.slice(1);
};
const quoted = (s: string) => JSON.stringify(s);

/** The class a flow is written as: "Complete a todo" → `CompleteTodoJourney`. */
export const testClass = (title: string, style: Pick<TestStyle, "suffix">) =>
  `${pascal(title.replace(/\b(?:a|an|the)\b/gi, " "))}${style.suffix}`;

const STATUS: Record<number, string> = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "NoContent",
  301: "MovedPermanently",
  302: "Found",
  304: "NotModified",
  400: "BadRequest",
  401: "Unauthorized",
  402: "PaymentRequired",
  403: "Forbidden",
  404: "NotFound",
  405: "MethodNotAllowed",
  409: "Conflict",
  410: "Gone",
  412: "PreconditionFailed",
  415: "UnsupportedMediaType",
  422: "UnprocessableEntity",
  428: "PreconditionRequired",
  429: "TooManyRequests",
  500: "InternalServerError",
  502: "BadGateway",
  503: "ServiceUnavailable",
};

/** `"/todos/{{todoId}}"` → `$"/todos/{todoId}"`; dynamic variables become their C# value. */
function interpolated(text: string): string {
  const parts = text.split(/(\{\{\s*[^}]+?\s*\}\})/);
  if (parts.length === 1) return quoted(text);
  return `$"${parts
    .map((part, i) => {
      if (i % 2 === 0) return JSON.stringify(part).slice(1, -1).replace(/[{}]/g, "$&$&");
      const name = part.slice(2, -2).trim();
      return `{${dynamic(name) ?? local(name)}}`;
    })
    .join("")}"`;
}

const dynamic = (name: string): string | null => {
  if (/^\$(?:uuid|guid|random\.uuid)$/.test(name)) return "Guid.NewGuid()";
  if (/^\$(?:timestamp)$/.test(name)) return "DateTimeOffset.UtcNow.ToUnixTimeSeconds()";
  if (/^\$(?:isoTimestamp)$/.test(name)) return 'DateTime.UtcNow.ToString("O")';
  if (/^\$random/.test(name)) return 'Guid.NewGuid().ToString("N")[..8]';
  return null;
};

/** The JSON element a subject names: `body.GetProperty("data")[0].GetProperty("id")`. */
const EVERY = "p => p.Value.EnumerateArray()";
const element = (root: string, subject: string) =>
  subject === "body" || !subject
    ? root
    : pathParts(subject).reduce((at, p) => {
        if (p === "*") return `${at}.EnumerateObject().SelectMany(${EVERY})`;
        if (!/^\d+$/.test(p)) return `${at}.GetProperty(${quoted(p)})`;
        return at.endsWith(`(${EVERY})`) ? `${at}.ElementAt(${p})` : `${at}[${p}]`;
      }, root);

function assertion(c: Check, names: { response: string; body: string }, fluent: boolean): string {
  const variable = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(c.value)?.[1];
  const is = (actual: string, expected: string, not = false) =>
    fluent
      ? `${actual}.Should().${not ? "NotBe" : "Be"}(${expected});`
      : `Assert.${not ? "NotEqual" : "Equal"}(${expected}, ${actual});`;
  const yes = (condition: string) => (fluent ? `(${condition}).Should().BeTrue();` : `Assert.True(${condition});`);
  if (c.subject === "status") {
    const name = STATUS[Number(c.value)];
    const expected = name ? `HttpStatusCode.${name}` : `(HttpStatusCode)${c.value}`;
    if (c.op === "is" || c.op === "isNot") return is(`${names.response}.StatusCode`, expected, c.op === "isNot");
    return yes(`(int)${names.response}.StatusCode ${c.op === "less" ? "<" : ">"} ${c.value}`);
  }
  const header = /^header\.(.+)$/.exec(c.subject)?.[1];
  if (header) {
    const value = `(${names.response}.Headers.TryGetValues(${quoted(header)}, out var _) || ${names.response}.Content.Headers.TryGetValues(${quoted(header)}, out var _))`;
    if (c.op === "isSet" || c.op === "isNotSet") return yes(c.op === "isSet" ? value : `!${value}`);
    return is(
      `string.Join(",", ${names.response}.Headers.GetValues(${quoted(header)}))`,
      variable ? local(variable) : c.value,
      c.op === "isNot",
    );
  }
  if (isEach(c.subject) && (c.op === "is" || c.op === "contains" || c.op === "isNot")) {
    const star = c.subject.lastIndexOf("*");
    const items = element(names.body, c.subject.slice(0, star).replace(/\.$/, ""));
    const value = variable ? local(variable) : c.value.startsWith('"') ? c.value : quoted(c.value);
    const found = `${items}.EnumerateArray().Any(x => ${element("x", c.subject.slice(star + 2))}.ToString() == ${value})`;
    return yes(c.op === "isNot" ? `!${found}` : found);
  }
  const at = element(names.body, c.subject);
  const text = `${at}.ToString()`;
  switch (c.op) {
    case "isSet":
      return yes(`${at}.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined)`);
    case "isNotSet":
      return isNotSet(names.body, c.subject, yes);
    case "contains":
      return yes(`${text}.Contains(${variable ? local(variable) : c.value})`);
    case "matches":
      return yes(`System.Text.RegularExpressions.Regex.IsMatch(${text}, ${c.value})`);
    case "greater":
    case "less":
      return yes(`${at}.GetDecimal() ${c.op === "greater" ? ">" : "<"} ${c.value}m`);
    case "count":
      return is(`${at}.GetArrayLength()`, c.value);
    default: {
      const not = c.op === "isNot";
      if (variable) return is(text, local(variable), not);
      if (c.value === "true" || c.value === "false") return is(`${at}.GetBoolean()`, c.value, not);
      if (c.value === "null") return is(`${at}.ValueKind`, "JsonValueKind.Null", not);
      if (/^-?\d+(?:\.\d+)?$/.test(c.value)) return is(`${at}.GetDecimal()`, `${c.value}m`, not);
      return is(`${at}.GetString()`, c.value, not);
    }
  }
}

/** A field left out of the answer, or null in it. */
function isNotSet(body: string, subject: string, yes: (c: string) => string): string {
  const parts = pathParts(subject);
  const last = parts.pop()!;
  const name = local(`missing ${parts.join(" ")} ${last}`);
  return yes(
    `!${element(body, parts.map((p) => (/^\d+$/.test(p) ? `[${p}]` : p)).join("."))}.TryGetProperty(${quoted(last)}, out var ${name}) || ${name}.ValueKind == JsonValueKind.Null`,
  );
}

const unique = (base: string, used: Set<string>) => {
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base}${n}`;
  used.add(name);
  return name;
};

/** A value as C# of `type`; null when only JSON says it exactly. */
function literal(value: unknown, p: Pick<CsProperty, "type" | "nullable">): string | null {
  const type = p.type.replace(/^System\./, "");
  if (value === null) return p.nullable ? "null" : type === "string" ? "null!" : null;
  if (type === "string" || type === "String") return typeof value === "string" ? interpolated(value) : null;
  if (type === "bool") return typeof value === "boolean" ? String(value) : null;
  if (/^(?:int|long|short|byte|Int32|Int64)$/.test(type)) return Number.isInteger(value) ? String(value) : null;
  if (/^(?:decimal|Decimal)$/.test(type)) return typeof value === "number" ? `${value}m` : null;
  if (/^(?:double|float)$/.test(type))
    return typeof value === "number" ? `${value}${type === "float" ? "f" : "d"}` : null;
  const item = /^(?:(?:List|IList|IReadOnlyList|IEnumerable|ICollection|IReadOnlyCollection)<(\w+)>|(\w+)\[\])$/.exec(
    type,
  );
  if (item && Array.isArray(value)) {
    const items = value.map((v) => literal(v, { type: (item[1] ?? item[2])!, nullable: false }));
    return items.includes(null) ? null : `[${items.join(", ")}]`;
  }
  return null;
}

/** `new TodoCreateDTO { Title = "Write it" }`; null when the body says something the type can't. */
function initializer(body: string, type: CsType | null): string | null {
  if (!type || type.positional) return null;
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof sent !== "object" || sent === null || Array.isArray(sent)) return null;
  const given = new Set<string>();
  const parts: string[] = [];
  for (const [key, value] of Object.entries(sent)) {
    const p = type.properties.get(key.toLowerCase());
    const text = p ? literal(value, p) : null;
    if (!p || text === null) return null;
    given.add(key.toLowerCase());
    parts.push(`${p.name} = ${text}`);
  }
  // What the flow leaves out would be sent as its default: only a null says as little.
  for (const [key, p] of type.properties) if (!given.has(key) && (p.required || !p.nullable)) return null;
  const line = `new ${type.name} { ${parts.join(", ")} }`;
  return line.length <= 90 ? line : `new ${type.name}\n{\n${parts.map((x) => `    ${x},`).join("\n")}\n}`;
}

/** A check on a property of the answer's own type; null when it needs the JSON. */
function typedAssertion(c: Check, at: string, p: CsProperty, fluent: boolean): string | null {
  const text = p.type === "string";
  const variable = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(c.value)?.[1];
  const not = c.op === "isNot";
  if (c.op === "isSet") {
    if (text) return fluent ? `${at}.Should().NotBeNullOrEmpty();` : `Assert.False(string.IsNullOrEmpty(${at}));`;
    return p.nullable ? (fluent ? `${at}.Should().NotBeNull();` : `Assert.NotNull(${at});`) : null;
  }
  if (c.op === "isNotSet") return p.nullable ? (fluent ? `${at}.Should().BeNull();` : `Assert.Null(${at});`) : null;
  if (c.op === "contains" && text) {
    const part = variable ? local(variable) : c.value;
    return fluent ? `${at}.Should().Contain(${part});` : `Assert.Contains(${part}, ${at});`;
  }
  if (c.op !== "is" && !not) return null;
  if (variable) {
    if (!text) return null;
  } else if (p.type === "bool" && !p.nullable && /^(?:true|false)$/.test(c.value)) {
    const yes = (c.value === "true") !== not;
    return fluent ? `${at}.Should().Be${yes ? "True" : "False"}();` : `Assert.${yes ? "True" : "False"}(${at});`;
  }
  let expected: string | null = variable ? local(variable) : null;
  if (!variable)
    try {
      expected = literal(JSON.parse(c.value), p);
    } catch {
      return null;
    }
  if (expected === null || expected === "null" || expected === "null!") return null;
  return fluent
    ? `${at}.Should().${not ? "NotBe" : "Be"}(${expected});`
    : `Assert.${not ? "NotEqual" : "Equal"}(${expected}, ${at});`;
}

/** What the test says about the answer with the project's own type; null when it needs the JSON. */
function typedAnswer(
  s: FlowStep,
  rest: readonly Check[],
  type: CsType | null,
  body: string,
  fluent: boolean,
  set: ReadonlySet<string>,
) {
  if (!type) return null;
  const lines: string[] = [];
  // `!` once: the compiler knows it isn't null from then on.
  const at = (p: CsProperty) => `${body}${lines.length ? "" : "!"}.${p.name}`;
  for (const c of rest) {
    if (c.subject.startsWith("header.")) return null;
    const p = type.properties.get(c.subject.toLowerCase());
    const line = p ? typedAssertion(c, at(p), p, fluent) : null;
    if (!line) return null;
    lines.push(line);
  }
  for (const pass of s.passes) {
    const p = type.properties.get(pass.from.toLowerCase());
    if (p?.type !== "string") return null;
    lines.push(`${set.has(pass.name) ? "" : "string "}${local(pass.name)} = ${at(p)}${p.nullable ? "!" : ""};`);
  }
  return lines.length ? lines : null;
}

/** The address of a step: the project's constant for its route, else as the flow has it. */
function address(url: string, code: ProjectCode | null): string {
  const query = /\?.*$/.exec(url)?.[0] ?? "";
  const found = code && routeFor(url, code.routes);
  if (!found) return interpolated((pathOf(url) ?? "/") + query);
  const route = found.values.reduce(
    (text, v) =>
      `${text}.Replace(${quoted(v.placeholder)}, ${/^\{\{[^{}]+\}\}$/.test(v.value) ? interpolated(v.value).replace(/^\$"\{([a-z]\w*)\}"$/, "$1") : interpolated(v.value)})`,
    found.route.name,
  );
  return query ? `${route} + ${interpolated(query)}` : route;
}

function stepLines(
  s: FlowStep,
  n: number,
  style: TestStyle,
  used: Set<string>,
  set: Set<string>,
  code: ProjectCode | null,
  types: StepTypes | null,
): string[] {
  const base = local(s.id ?? s.title);
  const request = unique(`${base}Request`, used);
  const response = unique(`${base}Response`, used);
  const body = unique(`${base}Body`, used);
  const method = s.method.charAt(0) + s.method.slice(1).toLowerCase();
  const path = address(s.url, code);
  const lines = [`// Step ${n}: ${s.title}`];
  const headers = s.headers.filter(([name]) => !/^(?:content-type|authorization|host)$/i.test(name));
  const sent = s.body.trim();
  // A partial edit says what it leaves out, which an object can't.
  const value = code && sent && s.method !== "PATCH" ? initializer(sent, types?.sends ?? null) : null;
  const signedOut = s.as === "none";
  const client = signedOut && style.newClient ? unique("signedOut", used) : style.client;
  const signedIn = signedOut && !style.newClient ? unique("signedIn", used) : null;
  if (signedOut && style.newClient) lines.push(`using HttpClient ${client} = ${style.newClient};`);
  if (signedIn) {
    lines.push(`var ${signedIn} = ${client}.DefaultRequestHeaders.Authorization;`);
    lines.push(`${client}.DefaultRequestHeaders.Authorization = null;`);
  }
  const short = !code || headers.length || (sent && !value) ? null : SHORT[s.method];
  if (short && !(sent && !short.json)) {
    lines.push(
      value
        ? `HttpResponseMessage ${response} = await ${client}.${short.json}(\n    requestUri: ${path},\n    value: ${value.replace(/\n/g, "\n    ")}\n);`
        : `HttpResponseMessage ${response} = await ${client}.${short.plain}(${path}${short.content ? ", null" : ""});`,
    );
  } else {
    lines.push(`using HttpRequestMessage ${request} = new(HttpMethod.${method}, ${path});`);
    for (const [name, v] of headers)
      lines.push(`${request}.Headers.TryAddWithoutValidation(${quoted(name)}, ${interpolated(v)});`);
    if (value) lines.push(`${request}.Content = JsonContent.Create(${value});`);
    else if (sent)
      lines.push(`${request}.Content = new StringContent(${bodyLiteral(s.body)}, Encoding.UTF8, "application/json");`);
    lines.push(`HttpResponseMessage ${response} = await ${client}.SendAsync(${request});`);
  }
  if (signedIn) lines.push(`${client}.DefaultRequestHeaders.Authorization = ${signedIn};`);
  const status = s.checks.filter((c) => c.subject === "status");
  const rest = s.checks.filter((c) => c.subject !== "status");
  lines.push(...status.map((c) => assertion(c, { response, body }, style.fluent)));
  const typed = code && typedAnswer(s, rest, types?.answers ?? null, body, style.fluent, set);
  if (typed) {
    const type = types!.answers!.name;
    lines.push(`${type}? ${body} = await ${response}.Content.${code.read}<${type}>();`, ...typed);
    for (const p of s.passes) set.add(p.name);
    return lines;
  }
  if (
    rest.some((c) => !c.subject.startsWith("header.")) ||
    s.passes.some((p) => p.from !== "status" && !p.from.startsWith("header."))
  )
    lines.push(`JsonElement ${body} = await ${response}.Content.ReadFromJsonAsync<JsonElement>();`);
  lines.push(...rest.map((c) => assertion(c, { response, body }, style.fluent)));
  for (const p of s.passes) {
    const header = /^header\.(.+)$/.exec(p.from)?.[1];
    const value = header
      ? `${response}.Headers.GetValues(${quoted(header)}).First()`
      : `${element(body, p.from)}.ToString()`;
    lines.push(`${set.has(p.name) ? "" : "string "}${local(p.name)} = ${value};`);
    set.add(p.name);
  }
  return lines;
}

/** `HttpClient`'s own way to send each method. */
const SHORT: Record<string, { plain: string; json?: string; content?: boolean }> = {
  GET: { plain: "GetAsync" },
  DELETE: { plain: "DeleteAsync" },
  POST: { plain: "PostAsync", json: "PostAsJsonAsync", content: true },
  PUT: { plain: "PutAsync", json: "PutAsJsonAsync", content: true },
};

/** The body as a raw string, with the values earlier steps passed on. */
function bodyLiteral(body: string): string {
  if (!/\{\{/.test(body)) return `"""\n${body.trim()}\n"""`;
  const text = body
    .trim()
    .replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, name: string) => `{{{{${dynamic(name) ?? local(name)}}}}}`);
  // `$$$$"""`: a hole is `{{{{x}}}}`, so JSON's own braces stay as they are.
  return `$$$$"""\n${text}\n"""`;
}

const indent = (lines: readonly string[], by: number) =>
  lines
    .flatMap((l) => l.split("\n"))
    .map((l) => (l ? " ".repeat(by) + l : l))
    .join("\n");

/** The generated file says which flow it follows, until someone edits it. */
const MARK =
  /^(?:\/\/|#) Written from (\S+\.http)\.(?: Edit it and it stops following the flow\. \(([0-9a-f]{8})\))?$/m;

export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

const stamped = (rel: string, code: string) =>
  `// Written from ${rel}. Edit it and it stops following the flow. (${hash(code)})\n${code}`;

/** The flow a test was written from, and whether a person has changed it since; null for other files. */
export function originOf(text: string): { flow: string; edited: boolean } | null {
  const m = MARK.exec(text);
  if (!m) return null;
  const code = text.slice(m.index + m[0].length + 1);
  // Without a mark Claude or a person wrote it: the IDE never writes over it.
  return { flow: m[1]!, edited: hash(code) !== m[2] };
}

/** What of `code` the test says by name, as "Taken from your project" lists it. */
export function usedCode(text: string, code: ProjectCode): { routes: string[]; types: string[] } {
  const has = (name: string) => new RegExp(String.raw`\b${name.replace(/\./g, String.raw`\.`)}\b`).test(text);
  const types = code.steps.flatMap((s) => [s.sends, s.answers]).flatMap((t) => (t ? [t.name] : []));
  return {
    routes: [...new Set(code.routes.filter((r) => has(r.name)).map((r) => r.name.replace(/\.\w+$/, "")))],
    types: [...new Set(types.filter(has))],
  };
}

/**
 * `flow` as a test class. `rel` names the flow's file in the project. With `project`, it uses the
 * project's own routes and types; without, plain addresses and JSON.
 */
export function csharpTest(
  flow: Flow,
  title: string,
  rel: string,
  style: TestStyle,
  namespace: string | null,
  project: ProjectCode | null = null,
): string {
  const name = testClass(title, style);
  const used = new Set<string>(["factory", "body", "response"]);
  for (const l of style.signIn) for (const m of l.matchAll(/\b([a-z]\w*)\s*=/g)) used.add(m[1]!);
  const set = new Set<string>();
  // The whole flow signed out needs no sign-in.
  const signIn = flow.as === "none" && flow.steps.every((s) => !s.as || s.as === "none") ? [] : style.signIn;
  const steps = flow.steps.map((s, i) =>
    stepLines(
      flow.as === "none" && !s.as ? { ...s, as: "none" } : s,
      i + 1,
      style,
      used,
      set,
      project,
      project?.steps[i] ?? null,
    ),
  );
  const ns = namespace ?? style.namespace;
  const written = steps.flat().join("\n");
  const named = project && usedCode(written, project);
  const from = [
    ...(project?.routes.filter((r) => named!.routes.some((n) => r.name.startsWith(`${n}.`))) ?? []),
    ...(project?.steps.flatMap((s) => [s.sends, s.answers]).filter((t) => t && named!.types.includes(t.name)) ?? []),
  ].flatMap((x) => (x?.namespace && !`${ns}.`.startsWith(`${x.namespace}.`) ? [`using ${x.namespace};`] : []));
  const usings = [
    ...new Set([
      "using System.Net;",
      "using System.Net.Http.Json;",
      ...(/\bEncoding\./.test(written) ? ["using System.Text;"] : []),
      ...(/\bJson(?:Element|ValueKind)\b/.test(written) ? ["using System.Text.Json;"] : []),
      ...from,
      ...style.usings,
    ]),
  ].sort((a, b) => Number(b.startsWith("using System")) - Number(a.startsWith("using System")) || a.localeCompare(b));
  const display = `${title}: ${flow.steps.map((s) => s.title).join(" → ")}`;
  const attribute = style.attribute === "Fact" ? `[Fact(DisplayName = ${quoted(display)})]` : `[${style.attribute}]`;
  const code = `${usings.join("\n")}

${ns ? `namespace ${ns};\n\n` : ""}public class ${name}${style.header}
{
    ${attribute}
    public async Task ${name.replace(/(?:Journey|Flow|Tests?|Scenario)$/, "")}_CompleteFlow_ShouldSucceed()
    {
${[...(signIn.length ? [indent(["// Arrange", ...signIn], 8)] : []), ...steps.map((s) => indent(s, 8))].join("\n\n")}
    }
}
`;
  return stamped(rel, code);
}

/**
 * The test that shows how this project writes whole journeys: the one that sends the most requests,
 * signed in as the kind of person `profile` names.
 */
export function bestExample(
  files: readonly { path: string; text: string }[],
  profile: string | null = null,
): string | null {
  const admin = (text: string) => /admin/i.test(text);
  let best: { path: string; score: number } | null = null;
  for (const f of files) {
    const style = readStyle(f.text);
    if (!style || originOf(f.text)) continue;
    const requests = f.text.match(/\.(?:Get|Post|Put|Patch|Delete|Send)\w*Async\s*\(/g)?.length ?? 0;
    if (!requests) continue;
    const score =
      Math.min(requests, 12) +
      (style.signIn.length ? 20 : 0) +
      (profile && style.signIn.length && admin(profile) === admin(style.signIn.join(" ")) ? 15 : 0) +
      (/Journey|Flow|Scenario|EndToEnd/i.test(f.path) ? 10 : 0);
    if (!best || score > best.score) best = { path: f.path, score };
  }
  return best?.path ?? null;
}

/** Whether the steps need more people than the example's one sign-in. */
export const needsOthers = (flow: Flow): string[] => [
  ...new Set(flow.steps.map((s) => s.as).filter((a): a is string => !!a && a !== "none" && a !== flow.as)),
];

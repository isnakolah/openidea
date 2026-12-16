/**
 * What a generated test can take from the project's own C#: route constants, and the types its
 * requests and answers have. Read from source with a few patterns; whatever isn't plain is left
 * out, and the test says it in JSON instead.
 */
import { pathOf } from "./cover";

export interface RouteConstant {
  /** `Routes.Todos.Item`. */
  name: string;
  /** `api/v1/todos/{id}`. */
  value: string;
  namespace: string | null;
}

export interface CsProperty {
  name: string;
  /** Without its `?`. */
  type: string;
  nullable: boolean;
  required: boolean;
}

export interface CsType {
  name: string;
  namespace: string | null;
  /** By their JSON name, in lower case: names are matched without it, as ASP.NET Core does. */
  properties: ReadonlyMap<string, CsProperty>;
  /** `record Todo(string Title)`: read, but not made with an initializer. */
  positional: boolean;
}

/** The types of one step: what it sends and what a success answers. */
export interface StepTypes {
  sends: CsType | null;
  answers: CsType | null;
}

export interface ProjectCode {
  routes: readonly RouteConstant[];
  steps: readonly StepTypes[];
  /** `ReadResourceAsync`, when the tests have their own. */
  read: string;
}

const namespaceOf = (text: string) => /^\s*namespace\s+([\w.]+)/m.exec(text)?.[1] ?? null;

/** Comments and strings hold braces that aren't the code's; everything keeps its place. */
const bare = (text: string) =>
  text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"/g, (m) => m.replace(/[{}]/g, " "));

/** The public string constants of `text` that look like routes, with the classes around them. */
export function routeConstants(text: string): RouteConstant[] {
  const namespace = namespaceOf(text);
  const found: RouteConstant[] = [];
  const code = bare(text);
  const around: { name: string | null; open: boolean }[] = [];
  const token =
    /((?:\b(?:public|internal|private|protected|static|partial|sealed|abstract|file)\s+)*)(?:class|struct|record)\s+(\w+)[^{;]*\{|\bpublic\s+const\s+string\s+(\w+)\s*=\s*"|[{}]/g;
  for (let m = token.exec(code); m; m = token.exec(code)) {
    if (m[2]) around.push({ name: m[2], open: /\bpublic\b/.test(m[1]!) });
    else if (m[3]) {
      const from = m.index + m[0].length;
      const value = text.slice(from, text.indexOf('"', from));
      const classes = around.filter((a) => a.name);
      if (/\//.test(value) && !/[\s\\]/.test(value) && classes.length && classes.every((a) => a.open))
        found.push({ name: [...classes.map((a) => a.name), m[3]].join("."), value, namespace });
      token.lastIndex = from + value.length + 1;
    } else if (m[0] === "{") around.push({ name: null, open: true });
    else around.pop();
  }
  return found;
}

const segments = (path: string) =>
  path
    .replace(/^https?:\/\/[^/]+/, "")
    .replace(/[?#].*$/, "")
    .split("/")
    .filter(Boolean);
const isParameter = (part: string) => /^\{[^{}]+\}$/.test(part);

/** The constant that names `url`'s route, with what its parameters are in it; null without one. */
export function routeFor(
  url: string,
  routes: readonly RouteConstant[],
): { route: RouteConstant; values: { placeholder: string; value: string }[] } | null {
  const parts = segments(pathOf(url) ?? "");
  let best: { route: RouteConstant; values: { placeholder: string; value: string }[]; exact: number } | null = null;
  for (const route of routes) {
    const own = segments(route.value);
    if (own.length !== parts.length || !own.length) continue;
    const values: { placeholder: string; value: string }[] = [];
    const fits = own.every((part, i) => {
      if (!isParameter(part)) return part.toLowerCase() === parts[i]!.toLowerCase();
      values.push({ placeholder: part, value: parts[i]! });
      return true;
    });
    const exact = own.length - values.length;
    if (fits && exact > 0 && (!best || exact > best.exact)) best = { route, values, exact };
  }
  return best && { route: best.route, values: best.values };
}

const PROPERTY =
  /((?:\[[^\]\n]*\]\s*)*)\bpublic\s+((?:required|virtual|override|new|sealed)\s+)*([\w.]+(?:<[\w.<>,\s?]+>)?(?:\[\])?)(\?)?\s+(\w+)\s*\{\s*get\b/g;
const PARAMETER = /^\s*((?:\[[^\]]*\]\s*)*)([\w.]+(?:<[\w.<>,\s?]+>)?(?:\[\])?)(\?)?\s+(\w+)/;

/** The class or record `name` declared in `text`; null when it isn't there or takes type arguments. */
export function csharpType(text: string, name: string): CsType | null {
  const code = bare(text);
  const namespace = namespaceOf(text);
  let best: CsType | null = null;
  for (const m of code.matchAll(
    new RegExp(String.raw`\b(?:class|record)\s+${name}\b(?!\s*<)\s*(\([^{;]*?\))?[^{;(]*([{;])`, "g"),
  )) {
    const properties = new Map<string, CsProperty>();
    const add = (attributes: string, type: string, nullable: boolean, own: string, required: boolean) => {
      if (/\bJsonIgnore\b/.test(attributes)) return;
      const json = /\bJsonPropertyName\(\s*"([^"]+)"/.exec(attributes)?.[1] ?? own;
      properties.set(json.toLowerCase(), { name: own, type, nullable, required });
    };
    const at = m.index + m[0].length;
    if (m[1])
      for (const p of m[1].slice(1, -1).split(/,(?![^<[(]*[>\])])/)) {
        const q = PARAMETER.exec(p);
        if (q) add(q[1]!, q[2]!, !!q[3], q[4]!, false);
      }
    if (m[2] === "{") {
      let depth = 1;
      let end = at;
      for (; end < code.length && depth > 0; end++) depth += code[end] === "{" ? 1 : code[end] === "}" ? -1 : 0;
      for (const p of text.slice(at, end).matchAll(PROPERTY))
        add(p[1]!, p[3]!, !!p[4], p[5]!, /\brequired\b/.test(p[0].slice(p[1]!.length)));
    }
    if (!best || properties.size > best.properties.size)
      best = { name, namespace, properties, positional: !!m[1] && m[1] !== "()" };
  }
  return best;
}

/** How the project's tests read an answer into a type. */
export function readerOf(text: string): string {
  const count = new Map<string, number>();
  for (const m of text.matchAll(/\.Content\s*\.\s*(Read\w*Async)<(?!JsonElement\b|JsonNode\b|JsonDocument\b)\w/g))
    count.set(m[1]!, (count.get(m[1]!) ?? 0) + 1);
  return [...count].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? "ReadFromJsonAsync";
}

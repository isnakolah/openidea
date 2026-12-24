/** A JSON answer as lines, each value with its path. Values stay as the API wrote them: a long number loses nothing. Pure. */
import { fieldSubject } from "./flowFile";

export interface JsonLeaf {
  /** As a check names it: `items[0].id`. */
  path: string;
  /** The literal as written: `"a1"`, `42`, `null`. */
  value: string;
}

export interface JsonLine {
  depth: number;
  /** With its quotes. */
  key: string | null;
  leaf: JsonLeaf | null;
  /** What stands where a value would: `{`, `]`, `{}`. */
  mark: string;
  comma: boolean;
}

const TOKEN = /"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*|true|false|null|[{}[\],:]/g;
const IDENT = /^[A-Za-z_$][\w$]*$/;

export const childPath = (at: string, key: string): string =>
  IDENT.test(key) ? (at ? `${at}.${key}` : key) : `${at}[${JSON.stringify(key)}]`;

/** Null when `text` isn't an object or a list. */
export function jsonLines(text: string): JsonLine[] | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return null;
  } catch {
    return null;
  }
  const tokens = text.match(TOKEN) ?? [];
  const out: JsonLine[] = [];
  const open: { list: boolean; path: string; count: number }[] = [];
  let key: string | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const within = open.at(-1);
    if (token === "," || token === ":") {
      if (token === "," && out.length) out.at(-1)!.comma = true;
      continue;
    }
    if (token === "}" || token === "]") {
      open.pop();
      out.push({ depth: open.length, key: null, leaf: null, mark: token, comma: false });
      continue;
    }
    if (within && !within.list && key === null && tokens[i + 1] === ":") {
      key = token;
      continue;
    }
    const at = within
      ? within.list
        ? `${within.path}[${within.count++}]`
        : childPath(within.path, JSON.parse(key!) as string)
      : "";
    const line = { depth: open.length, key, comma: false };
    key = null;
    if (token === "{" || token === "[") {
      const close = token === "{" ? "}" : "]";
      if (tokens[i + 1] === close) {
        out.push({ ...line, leaf: null, mark: token + close });
        i++;
      } else {
        out.push({ ...line, leaf: null, mark: token });
        open.push({ list: token === "[", path: at, count: 0 });
      }
    } else out.push({ ...line, leaf: { path: fieldSubject(at), value: token }, mark: "" });
  }
  return out;
}

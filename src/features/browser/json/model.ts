/**
 * The JSON viewer's model: a tolerant-free, position-keeping parse of a JSON document into a tree
 * (each node with its JSONPath and the lines it takes when pretty-printed), the rows a folded and
 * filtered view shows, one-line previews of folded values, and paging detection.
 */

export type JsonKind = "object" | "array" | "string" | "number" | "bool" | "null";

export interface JsonNode {
  kind: JsonKind;
  /** The property name, the index in its array, or null for the root. */
  key: string | number | null;
  /** The value as written in the source (primitives only; `""` for containers). */
  raw: string;
  /** The decoded value of a primitive. */
  value: string | number | boolean | null;
  /** `$.dishes[0].crops[1].code`. */
  path: string;
  depth: number;
  children: JsonNode[];
  parent: JsonNode | null;
  /** Source offsets: `[start, end)`. */
  start: number;
  end: number;
  /** 1-based line of the pretty-printed view where it starts, and where it ends (its closing bracket). */
  line: number;
  endLine: number;
}

export interface JsonTree {
  root: JsonNode;
  /** Lines of the pretty-printed document. */
  lineCount: number;
  /** Every node, in document order. */
  nodes: JsonNode[];
}

export interface JsonParseError {
  error: string;
  offset: number;
}

export const isParseError = (r: JsonTree | JsonParseError): r is JsonParseError => "error" in r;

const MAX_DEPTH = 4000;
const IDENT = /^[A-Za-z_$][\w$]*$/;

/** The path of member `key` of the node at `parent`. */
export function childPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  return IDENT.test(key) ? `${parent}.${key}` : `${parent}['${key.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`;
}

class Parser {
  i = 0;
  nodes: JsonNode[] = [];
  constructor(readonly text: string) {}

  fail(message: string, at = this.i): never {
    throw Object.assign(new Error(message), { offset: at });
  }

  ws() {
    const t = this.text;
    while (this.i < t.length) {
      const c = t.charCodeAt(this.i);
      if (c === 32 || c === 10 || c === 13 || c === 9) this.i++;
      else break;
    }
  }

  node(kind: JsonKind, key: string | number | null, parent: JsonNode | null, path: string, start: number): JsonNode {
    const n: JsonNode = {
      kind,
      key,
      raw: "",
      value: null,
      path,
      depth: parent ? parent.depth + 1 : 0,
      children: [],
      parent,
      start,
      end: start,
      line: 0,
      endLine: 0,
    };
    this.nodes.push(n);
    return n;
  }

  value(key: string | number | null, parent: JsonNode | null, path: string): JsonNode {
    this.ws();
    const t = this.text;
    const start = this.i;
    if (start >= t.length) this.fail("Unexpected end of the document");
    if ((parent?.depth ?? 0) > MAX_DEPTH) this.fail("The document is nested too deeply");
    const c = t[start]!;
    if (c === "{") {
      const n = this.node("object", key, parent, path, start);
      this.i++;
      this.ws();
      if (t[this.i] === "}") {
        this.i++;
      } else {
        for (;;) {
          this.ws();
          if (t[this.i] !== '"') this.fail("Expected a property name in double quotes");
          const name = this.string();
          this.ws();
          if (t[this.i] !== ":") this.fail("Expected ':' after the property name");
          this.i++;
          n.children.push(this.value(name, n, childPath(path, name)));
          this.ws();
          if (t[this.i] === ",") {
            this.i++;
            continue;
          }
          if (t[this.i] === "}") {
            this.i++;
            break;
          }
          this.fail("Expected ',' or '}'");
        }
      }
      n.end = this.i;
      return n;
    }
    if (c === "[") {
      const n = this.node("array", key, parent, path, start);
      this.i++;
      this.ws();
      if (t[this.i] === "]") {
        this.i++;
      } else {
        for (let index = 0; ; index++) {
          n.children.push(this.value(index, n, childPath(path, index)));
          this.ws();
          if (t[this.i] === ",") {
            this.i++;
            continue;
          }
          if (t[this.i] === "]") {
            this.i++;
            break;
          }
          this.fail("Expected ',' or ']'");
        }
      }
      n.end = this.i;
      return n;
    }
    if (c === '"') {
      const n = this.node("string", key, parent, path, start);
      n.value = this.string();
      n.end = this.i;
      n.raw = t.slice(start, this.i);
      return n;
    }
    for (const [word, kind, value] of [
      ["true", "bool", true],
      ["false", "bool", false],
      ["null", "null", null],
    ] as const) {
      if (t.startsWith(word, start)) {
        const n = this.node(kind, key, parent, path, start);
        this.i += word.length;
        n.end = this.i;
        n.raw = word;
        n.value = value;
        return n;
      }
    }
    if (c === "-" || (c >= "0" && c <= "9")) {
      const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(t.slice(start, start + 400));
      if (!m) this.fail("Invalid number");
      const n = this.node("number", key, parent, path, start);
      this.i += m[0].length;
      n.end = this.i;
      n.raw = m[0];
      n.value = Number(m[0]);
      return n;
    }
    return this.fail(`Unexpected character '${c}'`);
  }

  /** A string literal at the cursor, decoded. */
  string(): string {
    const t = this.text;
    const start = this.i;
    let j = start + 1;
    let escaped = false;
    for (; j < t.length; j++) {
      const c = t.charCodeAt(j);
      if (c === 34) break;
      if (c === 92) {
        escaped = true;
        j++;
      } else if (c < 32) {
        this.fail("Control character in a string", j);
      }
    }
    if (j >= t.length) this.fail("Unterminated string", start);
    this.i = j + 1;
    if (!escaped) return t.slice(start + 1, j);
    try {
      return JSON.parse(t.slice(start, j + 1)) as string;
    } catch {
      return this.fail("Invalid escape in a string", start);
    }
  }
}

/** Gives each node the lines it takes in the 2-space pretty-printed view; answers the line count. */
function assignLines(root: JsonNode): number {
  let line = 0;
  const stack: { node: JsonNode; next: number }[] = [];
  const enter = (n: JsonNode) => {
    line++;
    n.line = line;
    if (n.children.length) stack.push({ node: n, next: 0 });
    else n.endLine = line;
  };
  enter(root);
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    if (top.next < top.node.children.length) {
      enter(top.node.children[top.next++]!);
    } else {
      line++;
      top.node.endLine = line;
      stack.pop();
    }
  }
  return line;
}

/** The document as a tree, or where and why it isn't JSON. */
export function parseJsonTree(text: string): JsonTree | JsonParseError {
  const parser = new Parser(text);
  try {
    // A byte order mark is not part of the value.
    if (text.charCodeAt(0) === 0xfeff) parser.i = 1;
    const root = parser.value(null, null, "$");
    parser.ws();
    if (parser.i < text.length) parser.fail("Unexpected text after the JSON value");
    const lineCount = assignLines(root);
    return { root, lineCount, nodes: parser.nodes };
  } catch (e) {
    const offset = (e as { offset?: number }).offset ?? parser.i;
    return { error: e instanceof Error ? e.message : String(e), offset };
  }
}

// ---------------------------------------------------------------------------
// Printing

const isContainer = (n: JsonNode) => n.kind === "object" || n.kind === "array";

/** The node as 2-space indented JSON, primitives as written in the source. */
export function printNode(node: JsonNode, indent = 0): string {
  const out: string[] = [];
  const write = (n: JsonNode, depth: number, prefix: string, comma: string) => {
    const pad = "  ".repeat(depth);
    if (!isContainer(n)) {
      out.push(`${pad}${prefix}${n.raw}${comma}`);
      return;
    }
    const [open, close] = n.kind === "object" ? ["{", "}"] : ["[", "]"];
    if (!n.children.length) {
      out.push(`${pad}${prefix}${open}${close}${comma}`);
      return;
    }
    out.push(`${pad}${prefix}${open}`);
    n.children.forEach((c, i) => {
      const p = n.kind === "object" ? `${JSON.stringify(c.key)}: ` : "";
      write(c, depth + 1, p, i < n.children.length - 1 ? "," : "");
    });
    out.push(`${pad}${close}${comma}`);
  };
  write(node, indent, "", "");
  return out.join("\n");
}

/** `text` pretty-printed with 2 spaces, or as given when it isn't JSON. */
export function prettyPrint(text: string): string {
  const tree = parseJsonTree(text);
  return isParseError(tree) ? text : printNode(tree.root);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// Previews

export type PartClass = "key" | "string" | "number" | "literal" | "punct" | "muted";
export interface PreviewPart {
  text: string;
  cls: PartClass;
}

const PREVIEW_LIMIT = 80;

const primitiveClass = (n: JsonNode): PartClass =>
  n.kind === "string" ? "string" : n.kind === "number" ? "number" : "literal";

/**
 * A folded object or array on one line: `{ id, "code": "CF", "displayName": "Coffee" }`. Members
 * that are primitives show their values, nested ones their key only (`{…}` / `[…]` in arrays); cut
 * to about 80 characters.
 */
export function previewParts(node: JsonNode, limit = PREVIEW_LIMIT): PreviewPart[] {
  const object = node.kind === "object";
  const parts: PreviewPart[] = [{ text: object ? "{ " : "[ ", cls: "punct" }];
  let length = 2;
  const push = (p: PreviewPart) => {
    parts.push(p);
    length += p.text.length;
  };
  for (let i = 0; i < node.children.length; i++) {
    const c = node.children[i]!;
    const piece: PreviewPart[] = [];
    if (object) {
      if (isContainer(c)) piece.push({ text: String(c.key), cls: "muted" });
      else
        piece.push(
          { text: JSON.stringify(c.key), cls: "key" },
          { text: ": ", cls: "punct" },
          { text: c.raw, cls: primitiveClass(c) },
        );
    } else {
      piece.push(
        isContainer(c)
          ? { text: c.kind === "object" ? "{…}" : "[…]", cls: "muted" }
          : { text: c.raw, cls: primitiveClass(c) },
      );
    }
    const size = piece.reduce((s, p) => s + p.text.length, 0);
    if (length + size > limit && i > 0) {
      push({ text: "…", cls: "muted" });
      break;
    }
    if (size > limit) {
      const p = piece[piece.length - 1]!;
      piece[piece.length - 1] = { ...p, text: `${p.text.slice(0, Math.max(8, limit - length - 2))}…` };
    }
    piece.forEach(push);
    if (i < node.children.length - 1) push({ text: ", ", cls: "punct" });
  }
  push({ text: object ? " }" : " ]", cls: "punct" });
  return parts;
}

export const previewText = (node: JsonNode, limit?: number) =>
  previewParts(node, limit)
    .map((p) => p.text)
    .join("");

// ---------------------------------------------------------------------------
// Folding and rows

export interface JsonRow {
  /** 1-based line in the pretty-printed document. */
  line: number;
  depth: number;
  node: JsonNode;
  /** `open`: a container's first line; `close`: its closing bracket; `leaf`: a primitive or empty container; `folded`: a container on one line. */
  kind: "open" | "close" | "leaf" | "folded";
  /** It is followed by a comma (not the last member of its parent). */
  comma: boolean;
}

/** Array items whose preview fits on a line fold to it; so does anything very deep. */
export function defaultCollapsed(tree: JsonTree): Set<string> {
  const collapsed = new Set<string>();
  const big = tree.nodes.length > 20_000;
  for (const n of tree.nodes) {
    if (!isContainer(n) || !n.children.length || !n.parent) continue;
    const inArray = n.parent.kind === "array";
    if (
      n.depth >= 8 ||
      (big && n.depth >= 2) ||
      (inArray && previewText(n, 1000).length <= PREVIEW_LIMIT) ||
      (inArray && n.parent.children.length > 100)
    )
      collapsed.add(n.path);
  }
  return collapsed;
}

/** Every non-root container: what Collapse All folds. */
export function allContainers(tree: JsonTree): Set<string> {
  return new Set(tree.nodes.filter((n) => n.parent && isContainer(n) && n.children.length).map((n) => n.path));
}

export interface FlattenOptions {
  /** Only these nodes are shown (a filter); their containers open regardless of `collapsed`. */
  visible?: ReadonlySet<JsonNode> | null;
}

/** The rows of the view with `collapsed` folded, top to bottom. */
export function flattenVisible(tree: JsonTree, collapsed: ReadonlySet<string>, opts: FlattenOptions = {}): JsonRow[] {
  const rows: JsonRow[] = [];
  const visible = opts.visible ?? null;
  const stack: { node: JsonNode; next: number; comma: boolean; kids: JsonNode[] }[] = [];
  const emit = (n: JsonNode, comma: boolean) => {
    if (!isContainer(n) || !n.children.length) {
      rows.push({ line: n.line, depth: n.depth, node: n, kind: "leaf", comma });
      return;
    }
    const kids = visible ? n.children.filter((c) => visible.has(c)) : n.children;
    // A filter opens what it shows.
    const folded = visible ? kids.length === 0 : collapsed.has(n.path);
    if (folded) {
      rows.push({ line: n.line, depth: n.depth, node: n, kind: "folded", comma });
      return;
    }
    rows.push({ line: n.line, depth: n.depth, node: n, kind: "open", comma });
    stack.push({ node: n, next: 0, comma, kids });
  };
  if (visible && !visible.has(tree.root)) return rows;
  emit(tree.root, false);
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    if (top.next < top.kids.length) {
      const child = top.kids[top.next++]!;
      emit(child, top.next < top.kids.length);
    } else {
      stack.pop();
      rows.push({ line: top.node.endLine, depth: top.node.depth, node: top.node, kind: "close", comma: top.comma });
    }
  }
  return rows;
}

/**
 * The nodes a filter shows: those whose key or (primitive) value contains `query`, ignoring case,
 * with their ancestors and descendants. `null` for an empty query.
 */
export function filterTree(tree: JsonTree, query: string): { visible: Set<JsonNode>; matches: Set<JsonNode> } | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const matches = new Set<JsonNode>();
  const visible = new Set<JsonNode>();
  for (const n of tree.nodes) {
    const key = n.key === null ? "" : String(n.key).toLowerCase();
    const value = isContainer(n) ? "" : n.kind === "string" ? String(n.value).toLowerCase() : n.raw.toLowerCase();
    if ((typeof n.key === "string" && key.includes(q)) || value.includes(q)) matches.add(n);
  }
  for (const m of matches) {
    for (let p: JsonNode | null = m; p && !visible.has(p); p = p.parent) visible.add(p);
    const below = [...m.children];
    while (below.length) {
      const c = below.pop()!;
      visible.add(c);
      below.push(...c.children);
    }
  }
  return { visible, matches };
}

/** The node of `tree` at `path`, if any. */
export function nodeAt(tree: JsonTree, path: string): JsonNode | null {
  return tree.nodes.find((n) => n.path === path) ?? null;
}

// ---------------------------------------------------------------------------
// Paging

export interface Paging {
  page: number;
  pageSize: number | null;
  totalPages: number;
  /** The property that holds the total, where the "Next page" hint goes. */
  totalNode: JsonNode;
  /** The query parameter to change: the URL's own when it names one. */
  pageKey: string;
}

const PAGE_KEYS = ["page", "pagenumber", "pageindex", "currentpage"];
const SIZE_KEYS = ["pagesize", "perpage", "limit", "size"];
const PAGES_KEYS = ["totalpages", "pagecount", "pages"];
const COUNT_KEYS = ["totalcount", "total", "totalitems", "count"];

/** A paged response: its page, page size and number of pages, from top-level properties. */
export function pagingOf(tree: JsonTree): Paging | null {
  if (tree.root.kind !== "object") return null;
  const num = (keys: string[]) =>
    tree.root.children.find(
      (c) => c.kind === "number" && typeof c.key === "string" && keys.includes(c.key.toLowerCase()),
    ) ?? null;
  const page = num(PAGE_KEYS);
  const size = num(SIZE_KEYS);
  const pages = num(PAGES_KEYS);
  const count = num(COUNT_KEYS);
  if (!page) return null;
  const pageSize = size ? Number(size.value) : null;
  let totalPages: number | null = pages ? Number(pages.value) : null;
  let totalNode = pages;
  if (totalPages === null && count && pageSize && pageSize > 0) {
    totalPages = Math.ceil(Number(count.value) / pageSize);
    totalNode = count;
  }
  if (totalPages === null || !totalNode) return null;
  return { page: Number(page.value), pageSize, totalPages, totalNode, pageKey: String(page.key) };
}

/** `url` with its page parameter set to the next page; null on the last page or for a bad URL. */
export function nextPageUrl(url: string, paging: Paging): string | null {
  if (paging.page >= paging.totalPages) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const existing = [...u.searchParams.keys()].find((k) => PAGE_KEYS.includes(k.toLowerCase()));
  u.searchParams.set(existing ?? "page", String(paging.page + 1));
  return u.href;
}

/**
 * The web address a string value names, for a link in the tree: an absolute `http(s)` URL, or a
 * path (`/api/v1/orders/9b0d`) resolved against the document's own address.
 */
export function linkTargetOf(value: string, base: string | null | undefined): string | null {
  if (value.length > 2048 || /\s/.test(value)) return null;
  if (/^https?:\/\/[^/]/i.test(value)) {
    try {
      return new URL(value).href;
    } catch {
      return null;
    }
  }
  if (!base || !/^\/[^/]/.test(value)) return null;
  try {
    const u = new URL(value, base);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

/** What a JSON content type looks like: `application/json`, `application/problem+json`, `text/json`. */
export function isJsonContentType(type: string | null | undefined): boolean {
  const t = (type ?? "").split(";")[0]!.trim().toLowerCase();
  return t === "application/json" || t === "text/json" || t.endsWith("+json");
}

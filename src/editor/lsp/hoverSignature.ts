/**
 * The hover card's signature and meta rows, from what servers put around a declaration:
 * Roslyn's lead tags (`(awaitable, extension)`, `(field)`, `(local variable)`) and overload
 * count (`(+ 1 overload)`), its `Returns:` / `Exceptions:` sections, and JSDoc's
 * `@param` / `@returns` / `@throws` lines. The card shows the tags as the kind, the
 * sections as meta rows, and leaves the documentation slot to prose and examples.
 */

import { splitHover } from "./hoverParts";

export interface CleanSignature {
  signature: string;
  /** Roslyn's lead tags, lower case: `awaitable`, `extension`, `field`, `local variable`… */
  tags: string[];
  /** Other overloads the server counted, 0 when it named none. */
  overloads: number;
}

const LEAD_TAGS = /^\(((?:[a-z]+(?: [a-z]+)?)(?:,\s*[a-z]+(?: [a-z]+)?)*)\)\s+/;
const OVERLOADS = /\s*\(\+\s*(\d+)\s+overloads?\)\s*$/;

const TYPE_QUALIFIER =
  /^((?:[a-z]+ )*(?:record struct|record|class|struct|interface|enum) )(?:[A-Za-z_]\w*\.)+(?=[A-Za-z_])/;

/**
 * The declaration without Roslyn's decorations, and without the qualifier in front of
 * the declared name (`IDistributedCache.SetStringAsync(` → `SetStringAsync(`): the
 * header shows the container already.
 */
export function cleanSignature(signature: string): CleanSignature {
  let s = signature.trim();
  let tags: string[] = [];
  const lead = LEAD_TAGS.exec(s);
  if (lead) {
    tags = lead[1]!.split(",").map((t) => t.trim());
    s = s.slice(lead[0].length);
  }
  let overloads = 0;
  const more = OVERLOADS.exec(s);
  if (more) {
    overloads = Number(more[1]);
    s = s.slice(0, more.index);
  }
  // A type is named in full, and only named: `record App.Features.Query`.
  s = s.replace(TYPE_QUALIFIER, "$1");
  const open = topLevelParen(s);
  if (open > 0) {
    const head = s.slice(0, open).replace(/(?:[A-Za-z_]\w*(?:<[^<>()]*>)?\.)+([A-Za-z_]\w*\s*(?:<[^()]*>)?\s*)$/, "$1");
    s = head + s.slice(open);
  }
  return { signature: s, tags, overloads };
}

/** Index of the parameter list's `(`: the first `(` outside generics, or -1. */
function topLevelParen(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "<") depth++;
    else if (c === ">" && s[i - 1] !== "=" && s[i - 1] !== "-") depth--;
    else if (c === "(" && depth <= 0) return i;
  }
  return -1;
}

/**
 * A long signature with its parameters one per line, indented, as the editor would wrap
 * it; a short one stays on one line.
 */
export function layoutSignature(signature: string, width = 72): string {
  if (signature.includes("\n") || signature.length <= width) return signature;
  const open = topLevelParen(signature);
  if (open < 0) return signature;
  let depth = 0;
  let close = -1;
  for (let i = open; i < signature.length; i++) {
    if (signature[i] === "(") depth++;
    else if (signature[i] === ")" && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) return signature;
  const params = splitParams(signature.slice(open + 1, close));
  if (!params.length) return signature;
  const last = params.at(-1)!;
  let rest = signature.slice(close + 1);
  // A type's base list and constraints go below a parameter list they don't fit beside.
  if (last.length + rest.length + 5 > width)
    rest = rest.replace(/^ (?=: )/, "\n    ").replace(/ (?=where \w+ : )/g, "\n    ");
  return `${signature.slice(0, open + 1)}\n${params.map((p) => `    ${p}`).join(",\n")})${rest}`;
}

/** `markdown` with `declaration` in place of the signature the server gave, for a view that has no header to name the namespace. */
export function withDeclaration(markdown: string, declaration: string, namespace?: string): string {
  const { signatureLanguage, body } = splitHover(markdown);
  const code = [namespace && `namespace ${namespace};`, layoutSignature(declaration)].filter(Boolean).join("\n");
  return `\`\`\`${signatureLanguage ?? ""}\n${code}\n\`\`\`\n\n${body}`;
}

function splitParams(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if ("([{<".includes(c)) depth++;
    else if (")]}".includes(c) || (c === ">" && s[i - 1] !== "=" && s[i - 1] !== "-")) depth--;
    else if (c === "," && depth === 0) {
      out.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(s.slice(start).trim());
  return out.filter(Boolean);
}

export interface DocSections {
  /** The documentation without the sections taken out. */
  body: string;
  params: NamedText[];
  typeParams: NamedText[];
  returns: string | null;
  throws: string[];
  /** A property's or field's `Value:`. */
  value: string | null;
  /** What an endpoint answers, by status code. */
  responses: string[];
  seeAlso: string[];
  /** What a generic's type parameters stand for here (Roslyn's `T is int` lines). */
  typeArgs: Array<{ name: string; type: string }>;
}

/** What the documentation says of a name; the text is Markdown, like every section's. */
export interface NamedText {
  name: string;
  text: string;
}

const SECTION = /^\s*(\*\*)?(Returns|Exceptions|Value|Parameters|Type parameters|Responses|See also):(?:\*\*)?\s*$/;
/** `T is PersistenceErrors.Duplicate`: one line each, the type as code (Roslyn escapes `<`). */
// Named the .NET way (`T`, `TKey`, `TError1`), so prose such as "It is fine" stays prose.
const TYPE_ARG = /^\s*(T(?:[A-Z0-9]\w*)?) is ((?:[\w.:?,\s[\]()]|\\?[<>])+?)\s*$/;
const unescapeMarkdown = (text: string) => text.replace(/\\([\\`*_{}[\]()<>#+\-.!|])/g, "$1");
const JSDOC = /^\s*[*_]@(param|returns?|throws|exception)[*_]\s*(?:`([^`]+)`)?\s*(?:[—–-]\s*)?(.*)$/;
const NAMED = /^`([^`]+)`(?: — ([\s\S]*))?$/;

/** The lines of the section starting at `lines[from]`: up to a blank line that no indented one follows. */
function sectionLines(lines: readonly string[], from: number): string[] {
  let end = from;
  for (let i = from; i < lines.length && !SECTION.test(lines[i]!); i++) {
    if (lines[i]!.trim()) {
      if (i > end && !/^ {2}/.test(lines[i]!)) break;
      end = i + 1;
    }
  }
  return lines.slice(from, end);
}

/** The items of a section's list, each as its own Markdown; a line outside a list is an item too. */
function sectionItems(content: readonly string[]): string[] {
  const items: string[] = [];
  for (const line of content) {
    if (items.length && (!line.trim() || /^ {2}/.test(line))) items[items.length - 1] += `\n${line.slice(2)}`;
    else if (line.trim()) items.push(line.trim().replace(/^- /, ""));
  }
  return items.map((item) => item.trim()).filter(Boolean);
}

const namedItems = (content: readonly string[]): NamedText[] =>
  sectionItems(content).flatMap((item) => {
    const m = NAMED.exec(item);
    return m ? [{ name: m[1]!, text: m[2]?.trim() ?? "" }] : [];
  });

/** Takes the Returns / Exceptions / … sections (Roslyn, `semantic/csharp`) and `@param` / `@returns` / `@throws` (JSDoc) out of the documentation. */
export function docSections(markdown: string): DocSections {
  const lines = markdown
    .replace(/\r\n/g, "\n")
    .replace(/&nbsp;/g, " ")
    .split("\n")
    .map((l) => l.replace(/ {2}$/, ""));
  const keep: string[] = [];
  const out: DocSections = {
    body: "",
    params: [],
    typeParams: [],
    returns: null,
    throws: [],
    value: null,
    responses: [],
    seeAlso: [],
    typeArgs: [],
  };
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    // An example's lines are code, whatever they read like.
    const ticks = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null || ticks) {
      if (fence === null) fence = ticks!;
      else if (ticks?.startsWith(fence)) fence = null;
      keep.push(line);
      continue;
    }
    const section = SECTION.exec(line);
    if (section) {
      let content = sectionLines(lines, i + 1);
      i += content.length;
      // Roslyn indents what is below its headings.
      if (!section[1]) content = content.map((l) => l.trim());
      const text =
        content
          .map((l) => l.replace(/^ {2}/, ""))
          .join("\n")
          .trim() || null;
      switch (section[2]) {
        case "Returns":
          out.returns = text;
          break;
        case "Value":
          out.value = text;
          break;
        case "Exceptions":
          out.throws.push(...sectionItems(content));
          break;
        case "Parameters":
          out.params.push(...namedItems(content));
          break;
        case "Type parameters":
          out.typeParams.push(...namedItems(content));
          break;
        case "Responses":
          out.responses.push(...sectionItems(content));
          break;
        default:
          out.seeAlso.push(...sectionItems(content));
      }
      continue;
    }
    const arg = TYPE_ARG.exec(line);
    if (arg && /[A-Za-z_]/.test(arg[2]!)) {
      out.typeArgs.push({ name: arg[1]!, type: unescapeMarkdown(arg[2]!).trim() });
      continue;
    }
    const tag = JSDOC.exec(line);
    if (tag) {
      const text = tag[3]!.trim();
      if (tag[1] === "param" && tag[2]) out.params.push({ name: tag[2], text });
      else if (tag[1]!.startsWith("return")) out.returns = [tag[2], text].filter(Boolean).join(" ") || null;
      else out.throws.push([tag[2], text].filter(Boolean).join(" — "));
      continue;
    }
    keep.push(line);
  }
  out.body = keep
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return out;
}

/** The kind a Roslyn lead tag names, for the header's badge and the name's colour. */
export function kindOfTags(tags: readonly string[]): string | null {
  for (const t of tags) {
    if (t === "awaitable" || t === "extension") return "method";
    if (t === "local variable" || t === "range variable") return "variable";
    if (["field", "property", "parameter", "constant", "event", "local function", "label"].includes(t))
      return t === "local function" ? "function" : t;
  }
  return null;
}

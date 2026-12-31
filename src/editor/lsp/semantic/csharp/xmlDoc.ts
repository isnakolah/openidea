/**
 * A C# documentation comment (`/// <summary>…`) as Markdown. The server's hover keeps only part
 * of one: no parameter or exception descriptions, references as plain words, lists and examples
 * flattened. Read from the source, the comment has all of it, and where each `cref` is spelled,
 * which is what its link follows.
 *
 * The sections after the prose are headed as `hoverSignature.ts` reads them.
 */
interface Source {
  /** The comment's `///` lines. */
  lines: readonly string[];
  /** The link to the name spelled at `col` of `lines[line]`. */
  refHref: (line: number, col: number) => string;
  /** For the rendered view: notes as Markdown alerts, and an example's code always as a block. */
  rendered?: boolean;
}

/** A name in documentation: `Page{T}.Data` is how XML spells `Page<T>.Data`. */
function displayCref(cref: string): string {
  const name = cref
    .replace(/^[A-Z]:/, "")
    .replace(/\{/g, "<")
    .replace(/\}/g, ">");
  // TODO(human): shorten names that carry their namespace (`System.IO.IOException`); as written until then.
  return name;
}

/** Where the name a `cref` ends in starts: `Data` in `Page{T}.Data`, `Map` in `Svc.Map(int, string)`. */
export function crefNameOffset(cref: string): number {
  let depth = 0;
  let start = /^[A-Z]:/.test(cref) ? 2 : 0;
  for (let i = start; i < cref.length; i++) {
    const c = cref[i]!;
    if (c === "(") break;
    if (c === "{" || c === "<") depth++;
    else if (c === "}" || c === ">") depth--;
    else if (c === "." && depth === 0) start = i + 1;
  }
  return start;
}

/** Text as literal Markdown; a bare web address stays one. */
export function escapeMarkdown(text: string): string {
  return text
    .split(/(https?:\/\/[^\s<>]+)/)
    .map((part, i) => (i % 2 ? part : part.replace(/[\\`*_[\]<>#|~$&]/g, "\\$&")))
    .join("");
}

/** A block that would read as a list or a heading's underline is prose: the list tags are `<list>`. */
const literalStart = (block: string) => block.replace(/^(\d+)([.)])(?=\s)/, "$1\\$2").replace(/^([-+=])/, "\\$1");

function codeSpan(code: string): string {
  const text = code.replace(/\s+/g, " ").trim();
  if (!text) return "";
  const ticks = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  return ticks.length > 1 ? `${ticks} ${text} ${ticks}` : `\`${text}\``;
}

/** The lines without the indent they share and the blank ones around them. */
function dedent(code: string): string {
  const lines = code.split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines.at(-1)) lines.pop();
  const indent = Math.min(...lines.filter(Boolean).map((l) => /^\s*/.exec(l)![0].length));
  return lines.map((l) => l.slice(indent)).join("\n");
}

/** What a block of example code is written in, for its colours: C# unless it says or shows otherwise. */
function codeLanguage(el: Element, code: string): string {
  const named = el.getAttribute("language") ?? el.getAttribute("lang");
  if (named) return /^(?:c#|cs)$/i.test(named) ? "csharp" : named.toLowerCase().replace(/[^\w+#-]/g, "");
  if (code.startsWith("<")) return "xml";
  return /^[[{]\s*"/.test(code) ? "json" : "csharp";
}

const indentRest = (text: string) => text.replace(/\n(?=[^\n])/g, "\n  ");

const BLOCK_TAGS = new Set(["para", "p", "list", "ul", "ol", "example", "div", "note"]);

class Renderer {
  constructor(
    private readonly refs: ReadonlyMap<Element, string>,
    private readonly rendered = false,
  ) {}

  /** A `<note>` as a Markdown alert. */
  note(el: Element): string {
    const kind = /^(?:warning|caution)$/i.test(el.getAttribute("type") ?? "") ? "WARNING" : "NOTE";
    const said = this.blocks(el).join("\n\n");
    return said && `> [!${kind}]\n>\n${said.replace(/^/gm, "> ")}`;
  }

  /** The blocks of `node`: paragraphs, lists, code. */
  blocks(node: Element): string[] {
    const out: string[] = [];
    let line = "";
    const flush = () => {
      const text = line
        .replace(/[ \t]+/g, " ")
        .replace(/ ?\n ?/g, "\n")
        .trim();
      if (text) out.push(literalStart(text).replace(/\n/g, "  \n"));
      line = "";
    };
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
        // A blank line separates paragraphs, as it does in the source.
        const parts = (child.nodeValue ?? "").split(/\n[ \t]*\n\s*/);
        parts.forEach((part, i) => {
          if (i) flush();
          line += escapeMarkdown(part.replace(/\s+/g, " "));
        });
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.localName.toLowerCase();
      const code = tag === "code" ? (el.textContent ?? "").trim() : "";
      const parent = node.localName;
      if (code.includes("\n") || (code && this.rendered && parent === "example")) {
        flush();
        out.push(this.example(el));
      } else if (tag === "list" || tag === "ul" || tag === "ol") {
        flush();
        out.push(this.list(el, tag));
      } else if (this.rendered && tag === "note" && (parent === "summary" || parent === "remarks")) {
        flush();
        out.push(this.note(el));
      } else if (BLOCK_TAGS.has(tag)) {
        flush();
        out.push(...this.blocks(el));
      } else line += this.inline(el, tag);
    }
    flush();
    return out.filter(Boolean);
  }

  private example(el: Element): string {
    const code = dedent(el.textContent ?? "");
    const fence = "`".repeat(Math.max(2, ...(code.match(/`{3,}/g) ?? []).map((run) => run.length)) + 1);
    return `${fence}${codeLanguage(el, code)}\n${code}\n${fence}`;
  }

  /** `node`'s text on one line, for a table cell, a list term or a link's label. */
  text(node: Element): string {
    return this.blocks(node)
      .join(" ")
      .replace(/\s*\n\s*/g, " ");
  }

  /** Code in prose; a reference inside it is its name. */
  private code(el: Element): string {
    const read = (node: Node): string => {
      if (node.nodeType !== Node.ELEMENT_NODE) return node.nodeValue ?? "";
      const child = node as Element;
      const named = child.getAttribute("cref");
      const name = named ? displayCref(named) : (child.getAttribute("name") ?? child.getAttribute("langword"));
      return [...child.childNodes].map(read).join("") || (name ?? "");
    };
    return codeSpan([...el.childNodes].map(read).join(""));
  }

  private inline(el: Element, tag: string): string {
    const around = (mark: string) => {
      const text = this.text(el);
      return text && `${mark}${text}${mark}`;
    };
    switch (tag) {
      case "see":
      case "seealso":
      case "a":
        return this.reference(el);
      case "paramref":
      case "typeparamref":
        return codeSpan(el.getAttribute("name") ?? "");
      case "c":
      case "code":
      case "tt":
        return this.code(el);
      case "b":
      case "strong":
        return around("**");
      case "i":
      case "em":
        return around("*");
      case "br":
        return "\n";
      default:
        return this.text(el);
    }
  }

  /** `shown` as a link to what `el`'s `cref` names. */
  linked(el: Element, shown: string): string {
    const href = this.refs.get(el);
    return href ? `[${shown}](${href})` : shown;
  }

  reference(el: Element): string {
    const label = this.text(el);
    const cref = el.getAttribute("cref");
    if (cref) {
      return this.linked(el, label || codeSpan(displayCref(cref)));
    }
    const href = el.getAttribute("href")?.trim();
    if (href) return /^https?:\/\/[^\s()<>]+$/i.test(href) ? `[${label || escapeMarkdown(href)}](${href})` : label;
    return codeSpan(el.getAttribute("langword") ?? "") || label;
  }

  private list(el: Element, tag: string): string {
    const child = (parent: Element, name: string) => [...parent.children].find((c) => c.localName === name);
    const items = [...el.children].filter((c) => c.localName === "item" || c.localName === "li");
    const type = el.getAttribute("type");
    if (type === "table") {
      const rows = [child(el, "listheader"), ...items].map((row) => {
        const cells = row ? [...row.children].map((c) => this.text(c)) : [];
        return row && !cells.length ? [this.text(row)] : cells;
      });
      const width = Math.max(...rows.map((r) => r.length));
      const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
      return width > 0 ? [line(rows[0]!), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n") : "";
    }
    const numbered = type === "number" || tag === "ol";
    return items
      .map((item, i) => {
        const mark = numbered ? `${i + 1}. ` : "- ";
        const term = child(item, "term");
        const description = child(item, "description");
        const body = this.blocks(description ?? (term ? document.createElement("i") : item)).join("\n\n");
        const text = [term && `**${this.text(term)}**`, body].filter(Boolean).join(" — ");
        return mark + text.replace(/\n(?=[^\n])/g, `\n${" ".repeat(mark.length)}`);
      })
      .join("\n");
  }
}

/** One entry of a section: what it documents (Markdown, `""` for none) and what is said of it. */
export interface XmlDocRow {
  head: string;
  text: string;
}

export interface XmlDocSection {
  title: "Type parameters" | "Parameters" | "Value" | "Returns" | "Responses" | "Exceptions" | "See also";
  rows: XmlDocRow[];
}

/** A comment by its parts, each Markdown. */
export interface XmlDocParts {
  summary: string;
  /** Remarks, examples and text outside any tag. */
  details: string;
  /** The same, each apart; `summary` by its blocks. */
  prose: { summary: string[]; loose: string; remarks: string; examples: string[] };
  sections: XmlDocSection[];
  /** What `<param name>` says of each parameter. */
  params: ReadonlyMap<string, string>;
}

/** Tags whose content the compiler or the server takes from elsewhere. */
const ELSEWHERE = /<(?:inheritdoc|include)\b/i;

const stripSlashes = (line: string) => line.replace(/^\s*\/\/\/ ?/, "");

/** Whether `lines` are XML documentation: rustdoc and others write Markdown after their `///`. */
export function isXmlDoc(lines: readonly string[]): boolean {
  const first = lines.map(stripSlashes).find((l) => l.trim()) ?? "";
  return /^\s*<(?:summary|remarks|(?:type)?param|returns|value|example|exception|response|seealso|permission|inheritdoc|include)\b/.test(
    first,
  );
}

/** Whether XML documentation says anything of its own, without reading it as XML. */
export function xmlDocSays(lines: readonly string[]): boolean {
  const text = lines.map(stripSlashes).join("\n");
  if (ELSEWHERE.test(text)) return false;
  return /\b(?:cref|href|langword)\s*=/.test(text) || !!text.replace(/<[^>]*>/g, "").trim();
}

/** One row as a line of Markdown: `head — text`. */
const xmlDocRow = ({ head, text }: XmlDocRow) => [head, text].filter(Boolean).join(" — ");

/** The comment's parts; null when it can't be read here, and the server's answer is better. */
export function xmlDocParts(source: Source): XmlDocParts | null {
  const text = source.lines.map(stripSlashes).join("\n");
  if (ELSEWHERE.test(text)) return null;
  const xml = new DOMParser().parseFromString(`<doc>${text}</doc>`, "text/xml");
  if (xml.getElementsByTagName("parsererror").length) return null;
  const root = xml.documentElement;
  const render = new Renderer(crefLinks(source, root), source.rendered);

  const top = [...root.children];
  const named = (tag: string) => top.filter((el) => el.localName === tag);
  const prose = (tag: string) =>
    named(tag)
      .flatMap((el) => render.blocks(el))
      .join("\n\n");
  const joined = (el: Element) => render.blocks(el).join("\n\n");
  const byName = (tag: string) =>
    named(tag).flatMap((el) => {
      const name = el.getAttribute("name");
      const said = joined(el);
      return name && said ? [[name, said] as const] : [];
    });
  const rows = (entries: Iterable<readonly [string, string]>) =>
    [...entries].map(([name, said]) => ({ head: codeSpan(name), text: said }));

  // Text outside any tag is documentation too, if not to the compiler.
  const loose = xml.createElement("doc");
  for (const node of root.childNodes) if (node.nodeType === Node.TEXT_NODE) loose.append(node.cloneNode());
  const params = new Map(byName("param"));
  const sections: XmlDocSection[] = [
    { title: "Type parameters", rows: rows(byName("typeparam")) },
    { title: "Parameters", rows: rows(params) },
    { title: "Value", rows: [{ head: "", text: prose("value") }] },
    { title: "Returns", rows: [{ head: "", text: prose("returns") }] },
    {
      title: "Responses",
      rows: named("response").map((el) => ({ head: codeSpan(el.getAttribute("code") ?? ""), text: joined(el) })),
    },
    {
      title: "Exceptions",
      rows: named("exception").map((el) => ({ head: exceptionName(render, el), text: joined(el) })),
    },
    { title: "See also", rows: named("seealso").map((el) => ({ head: render.reference(el), text: "" })) },
  ];
  const notes = source.rendered ? named("note").map((el) => render.note(el)) : [];
  const parts: XmlDocParts = {
    summary: prose("summary"),
    details: [joined(loose), ...notes, prose("remarks"), prose("example")].filter(Boolean).join("\n\n"),
    prose: {
      summary: named("summary").flatMap((el) => render.blocks(el)),
      loose: [joined(loose), ...notes].filter(Boolean).join("\n\n"),
      remarks: prose("remarks"),
      examples: named("example").map(joined).filter(Boolean),
    },
    sections: sections
      .map((section) => ({ ...section, rows: section.rows.filter((row) => row.head || row.text) }))
      .filter((section) => section.rows.length),
    params,
  };
  return parts.summary || parts.details || parts.sections.length ? parts : null;
}

/** The whole comment as Markdown. */
export function xmlDocMarkdown({ summary, details, sections }: XmlDocParts): string {
  const section = ({ title, rows }: XmlDocSection) =>
    title === "Value" || title === "Returns"
      ? `**${title}:**  \n${indentRest(rows.map(xmlDocRow).join("\n\n"))}`
      : `**${title}:**\n${rows.map((row) => `- ${indentRest(xmlDocRow(row))}`).join("\n")}`;
  return [summary, details, ...sections.map(section)].filter(Boolean).join("\n\n");
}

/** The exception's type as a link of its own, apart from the description inside the tag. */
function exceptionName(render: Renderer, el: Element): string {
  const cref = el.getAttribute("cref");
  if (!cref) return "";
  return render.linked(el, codeSpan(displayCref(cref)));
}

/** A link for each element with a `cref`, to where the comment spells the name. */
function crefLinks(source: Source, root: Element): Map<Element, string> {
  const elements = [...root.querySelectorAll("[cref]")];
  const at = source.lines.flatMap((line, i) =>
    [...line.matchAll(/\bcref\s*=\s*(["'])(.*?)\1/g)].map((m) => ({
      cref: m[2]!,
      line: i,
      col: m.index + m[0].length - 1 - m[2]!.length,
    })),
  );
  // One split over lines, or in a comment or an example: which is which can't be told.
  if (at.length !== elements.length) return new Map();
  return new Map(
    elements.map((el, i) => {
      const { cref, line, col } = at[i]!;
      return [el, source.refHref(line, col + crefNameOffset(cref))];
    }),
  );
}

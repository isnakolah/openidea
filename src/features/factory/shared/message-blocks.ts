/** The shape of a message: agents write light Markdown in one breath, this finds its parts. */
import { Lexer, Marked, type Token, type Tokens } from "marked";
import { piecesOf } from "./mentions";
import { taskName } from "./names";
import { ELSEWHERE, KEY, refsOf, split, type Span } from "./refs";

export type Outcome = "good" | "bad";

export type Block =
  | {
      type: "line";
      /** "Worth knowing:", with its colon; empty for most. */
      label: string;
      text: string;
      /** The line that says what the message is about. */
      opener?: boolean;
    }
  /** `level` as written: 1 for `#`, 3 for `###`. */
  | { type: "heading"; text: string; level: number }
  | { type: "list"; ordered: boolean; start: number; items: Item[] }
  | {
      type: "table";
      /** Null when it was written without a head row. */
      header: string[] | null;
      align: ("left" | "center" | "right" | null)[];
      rows: string[][];
      /** The line right above it that names it; only in what people wrote. */
      caption?: string;
    }
  /** `lang`: what the fence says it is written in. */
  | { type: "code"; text: string; lang?: string }
  /** `by`: who said it, when the quote ends with their name. */
  | { type: "quote"; blocks: Block[]; by?: string }
  | { type: "rule" };

export interface Item {
  blocks: Block[];
  /** `- [x]`; undefined for an ordinary item. */
  checked?: boolean;
  /** The one task it is about. */
  task?: number;
}

// ------------------------------------------------------------------------------------- inside a line

/** Code, links, emphasis and attachments. Marks count only against a word, so `2 * 3` and `snake_case` stay as they are. */
const MARKS =
  /`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`]+)|\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*|~~([^\s~](?:[^~\n]*[^\s~])?)~~|(^|[\s([{"'])(?:\*([\p{L}\p{N}"'(`@#](?:[^*\n]*[^\s*])?)\*|_([\p{L}\p{N}"'(`@#](?:[^_\n]*[^\s_])?)_)(?![\p{L}\p{N}_*])|\[\^([^\]\n]+)\]|!\[([^\]\n]*)\]\(([^\s)]+)\)/gu;

const FILE =
  "tsx?|jsx?|mjs|cjs|json|md|gd|tscn|tres|godot|uid|cs|csproj|sln|rs|py|go|java|kt|swift|rb|php|sh|toml|ya?ml|xml|html|css|scss|sql|txt|log|png|jpe?g|gif|svg|webp|wav|ogg|mp3|lock|cpp|hpp|vue|zip|csv|pdf|ini|cfg";

/** Files and folders, calls, names_with_underscores, --options and commits. */
const NAMES = new RegExp(
  String.raw`(^|[\s([{"'\u201C\u2018,;:=/\u3001\uFF0C\uFF1A])(` +
    [
      String.raw`(?:~|\.{1,2})?(?:/[\w.@+-]+){2,}/?`,
      String.raw`(?:[\w.@-]+/)*[\w@-][\w.@-]*\.(?:${FILE})(?::\d+)*(?!\w)`,
      String.raw`\.[a-z][\w-]{2,}(?:/[\w.-]*)*`,
      String.raw`[A-Za-z][\w.-]*(?:/[\w.-]+)*/(?=[\s.,;:)]|$)`,
      String.raw`[A-Za-z_][\w.]*\(\)`,
      String.raw`_*[A-Za-z][A-Za-z0-9]*(?:_+[A-Za-z0-9]+)+(?!\w)`,
      String.raw`_[a-z]\w+`,
      String.raw`--[a-z][\w-]*`,
      String.raw`[0-9a-f]{7,64}(?![\w-])`,
    ].join("|") +
    ")",
  "g",
);

const PERSON = new RegExp(String.raw`\b(?:[A-Z][a-z]+|(${KEY}))-\d+\b`, "g");
const isCommit = (word: string) => /^[0-9a-f]+$/.test(word);
const LONG_PATH = 36;

/** What to show of a name; undefined for a word that only looks like one. */
function shown(word: string): string | undefined {
  if (isCommit(word))
    return /\d/.test(word) && /[a-f]/.test(word) ? (word.length > 12 ? word.slice(0, 7) : word) : undefined;
  if (/^[A-Z][a-z]+\.js$/.test(word)) return undefined;
  if (word.startsWith("mcp__")) return word.slice(word.lastIndexOf("__") + 2);
  if (word.length <= LONG_PATH || !word.includes("/")) return word;
  return `…/${word.replace(/\/$/, "").split("/").slice(-2).join("/")}`;
}

const people = (text: string) =>
  split(
    text,
    PERSON,
    (m) => [0, { type: m[1] ? "ticket" : "person", text: m[0] }, m[0].length],
    (t) => [{ type: "text", text: t }],
  );

const names = (text: string) =>
  split(
    text,
    NAMES,
    (m) => {
      const word = m[2]!.replace(/\.+$/, "");
      const short = shown(word);
      if (!short) return undefined;
      return [m[1]!.length, { type: "name", text: short, ...(short === word ? {} : { full: word }) }, word.length];
    },
    people,
  );

const words = (text: string): Span[] =>
  piecesOf(text).flatMap((p, i, all): Span[] => {
    if (p.type === "text") return names(p.text);
    if (p.type === "message") return [p];
    if (p.type === "task" && ELSEWHERE.test(all[i - 1]?.text ?? "")) return [{ type: "text", text: `#${p.text}` }];
    return [{ type: p.type === "mention" || p.type === "task" ? p.type : "text", text: p.text }];
  });

const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][\da-z]{1,31});/gi;
/** "&lt;" as the character it stands for. */
const decoded = (text: string): string =>
  text.replace(ENTITY, (entity) => {
    const page = new DOMParser().parseFromString(`<!doctype html><p>${entity}`, "text/html");
    return page.querySelector("p")?.textContent || entity;
  });

/** `[^receipt.pdf]`, as Jira's attachments come; a footnote's `[^1]` is none. */
const ATTACHED = /\[\^([^\]\n]+\.\w+)\]/g;
/** Azure DevOps keeps a mention as the person's id. */
const BY_ID = /@<([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})>/gi;

const outsideWords = (text: string): Span[] =>
  split(
    text,
    ATTACHED,
    (m) => [0, { type: "file", text: m[1]! }, m[0].length],
    (t) => split(t, BY_ID, (m) => [0, { type: "mention", text: m[1]! }, m[0].length], refsOf),
  );

const lastPart = (address: string) => address.slice(address.lastIndexOf("/") + 1);

function linkOf({ href, raw, text, tokens }: Tokens.Link): Span {
  // An address without words of its own.
  if (raw === text || raw.startsWith("<"))
    return { type: "link", href: decoded(href), text: decoded(text).replace(/^https?:\/\//, "") };
  const label = plainOf(inlineOf(tokens)) || href;
  // Only the web is opened from here; the words stay, and where they lead shows with them.
  if (!/^https?:\/\//i.test(href)) return { type: "name", text: label, full: href };
  return { type: "link", href: decoded(href), text: label };
}

/** Markdown's own reading of a line. Tags are text, and what Markdown does not know is looked at for references. */
function inlineOf(tokens: readonly Token[]): Span[] {
  const out: Span[] = [];
  let text = "";
  const put = (...spans: Span[]) => {
    if (text) out.push(...outsideWords(text));
    text = "";
    out.push(...spans);
  };
  const within = (token: Token) => inlineOf((token as Tokens.Strong).tokens);
  for (const token of tokens) {
    switch (token.type) {
      case "escape": {
        const { text: sign } = token as Tokens.Escape;
        // "\#12" was meant to be no reference.
        if (sign === "#" || sign === "@") put({ type: "text", text: sign });
        else text += sign;
        break;
      }
      case "br":
        text += "\n";
        break;
      case "text":
        text += decoded((token as Tokens.Text).text);
        break;
      case "codespan":
        put({ type: "code", text: (token as Tokens.Codespan).text });
        break;
      case "strong":
        put({ type: "bold", spans: within(token) });
        break;
      case "em":
        put({ type: "em", spans: within(token) });
        break;
      case "del":
        // "~5 of ~10" is about a number.
        if (token.raw.startsWith("~~")) put({ type: "strike", spans: within(token) });
        else text += token.raw;
        break;
      case "image": {
        const { href, text: alt } = token as Tokens.Image;
        const web = /^https?:/i.test(href);
        put({ type: "file", text: decoded(alt) || lastPart(href), ...(web ? { href: decoded(href) } : {}) });
        break;
      }
      case "link": {
        const link = token as Tokens.Link;
        // An e-mail address is text, or the end of somebody's login.
        if (/^mailto:/i.test(link.href) && !link.raw.startsWith("[")) text += link.text;
        else put(linkOf(link));
        break;
      }
      default:
        text += token.raw;
    }
  }
  put();
  return out;
}

/** One line of what a person wrote outside the factory, in spans. */
export const writtenSpansOf = (text: string): Span[] => inlineOf(Lexer.lexInline(text, { gfm: true }));

/** One line of a message in spans. `rest` reads what stands between the marks. */
export function spansOf(text: string, rest: (text: string) => Span[] = words): Span[] {
  return split(
    text,
    MARKS,
    (m) => {
      const [all, code, label, href, url, bold, strike, lead = "", star, under, attached, name, source] = m;
      if (attached !== undefined) return [0, { type: "file", text: attached }, all.length];
      if (source !== undefined) {
        const href = /^https?:/.test(source) ? source : undefined;
        const file = name || source.slice(source.lastIndexOf("/") + 1);
        return [0, { type: "file", text: file, ...(href ? { href } : {}) }, all.length];
      }
      if (code !== undefined) return [0, { type: "code", text: code }, all.length];
      if (label !== undefined) return [0, { type: "link", href: href!, text: label }, all.length];
      if (url !== undefined) {
        // The sentence's own punctuation is not part of the address.
        const address = url.replace(/[.,;:!?]+$/, "").replace(/^([^(]*)\)+$/, "$1");
        return [0, { type: "link", href: address, text: address.replace(/^https?:\/\//, "") }, address.length];
      }
      if (bold !== undefined) return [0, { type: "bold", spans: spansOf(bold, rest) }, all.length];
      if (strike !== undefined) return [0, { type: "strike", spans: spansOf(strike, rest) }, all.length];
      return [lead.length, { type: "em", spans: spansOf((star ?? under)!, rest) }, all.length - lead.length];
    },
    rest,
  );
}

/** The words as they are read, a task by its name. `people`: names of those who are mentioned by their login. */
export const plainOf = (spans: readonly Span[], people?: ReadonlyMap<string, string>): string =>
  spans
    .map((s) => {
      if ("spans" in s) return plainOf(s.spans, people);
      if (s.type === "mention") return `@${people?.get(s.text) ?? s.text}`;
      return s.type === "task" ? taskName(Number(s.text)) : s.text;
    })
    .join("");

/** The message on one line without its marks. */
export const oneLine = (text: string): string =>
  text
    .split("\n")
    .map((line) => plainOf(spansOf(line.replace(/^\s*(?:[-*•>]|#{1,6}|\d+[.)])\s+/, ""))))
    .filter((line) => !/^\s*(?:```.*|~~~.*)?$/.test(line))
    .join(" ");

const OUTCOME =
  /^(?:(landed|passed|passes|merged|fixed|done|approved)|(failed|fails|blocked|refused|declined|rejected|broken))(?=$|[.,;)]| \(| on main\b| all\b| with\b| by\b)/i;

/** The status word `text` begins with. */
function outcomeOf(text: string): { word: string; outcome: Outcome } | null {
  const m = OUTCOME.exec(text);
  return m && { word: m[0], outcome: m[1] ? "good" : "bad" };
}

/** A whole cell or the words right after "what it is about:" are sure to be its status; anywhere else they may not be. */
export function statusIn(
  text: string,
  whole = false,
): { before: string; word: string; outcome: Outcome; after: string } | null {
  if (whole) {
    const found = outcomeOf(text.trim());
    return found && found.word.length === text.trim().length ? { before: "", after: "", ...found } : null;
  }
  const m = /^(?:[^`:.!?\n]|\.\w){2,90}: /.exec(text);
  const found = m && outcomeOf(text.slice(m[0].length));
  return found && { before: m[0], ...found, after: text.slice(m[0].length + found.word.length) };
}

// ------------------------------------------------------------------------------------- lines and blocks

const MARKER = /^\s*(?:[-*+]|\d{1,3}[.)])\s+/;
const FENCE = /^\s*(```+|~~~+)/;
const ENDED = /[.:!?…。：！？][)"'”’\]*_`]*\s*$/;
/** Two to five plain words and a colon, or one: "Worth knowing:", "Next:". */
const LABEL = /^(\p{Lu}[\p{L}\p{N}'’-]*(?: [\p{L}\p{N}'’-]+){0,4}(?::(?=\s|$)|：))\s*/u;
const LABEL_LENGTH = 34;
/** A line that ends in a colon names what comes under it. */
const CAPTION_LENGTH = 60;
/** From here on a line that goes on in lower case was wrapped by its writer. */
const WRAPPED = 60;

const labelOf = (text: string) => {
  const label = LABEL.exec(text)?.[0].trim() ?? "";
  return label.length <= LABEL_LENGTH ? label : "";
};

const goesOn = (line: string, next: string) =>
  line.trimEnd().length >= WRAPPED && /^\s*[\p{Ll}(]/u.test(next) && !/[.:!?。：！？]\s*$/.test(line);

function lineOf(text: string): Block {
  const label =
    labelOf(text) || (/[:：]$/.test(text) && text.length <= CAPTION_LENGTH && !text.includes("\n") ? text : "");
  return { type: "line", label, text: text.slice(label.length).trimStart() };
}

/** Lines that end a thought stand apart; the others stay together as written. */
function linesOf(text: string): Block[] {
  const out: string[] = [];
  let last = "";
  for (const line of text.split("\n")) {
    if (last === "" || ENDED.test(last) || labelOf(line)) out.push(line);
    else out[out.length - 1] += (goesOn(last, line) ? " " : "\n") + line;
    last = line;
  }
  return out
    .map((l) => l.trim())
    .filter(Boolean)
    .map(lineOf);
}

/**
 * Agents put a new thought right under a list, or a rule right under a line. Markdown reads
 * those as part of the last item and as a heading.
 */
function apart(text: string): string {
  const out: string[] = [];
  let fence: string | undefined;
  let listed = false;
  for (const raw of text.split("\n")) {
    const last = out.at(-1) ?? "";
    const line = fence ? raw : raw.replace(/^(\s*)[•·–]\s+/, "$1- ");
    if (fence) {
      if (line.trimStart().startsWith(fence)) fence = undefined;
    } else if (FENCE.test(line)) {
      fence = FENCE.exec(line)![1];
      listed = false;
    } else if (MARKER.test(line)) {
      // Markdown lets a list that starts at 3 follow a line only after a blank one.
      if (!listed && ENDED.test(last)) out.push("");
      listed = true;
    } else if (
      last.trim() &&
      ((listed && !/^\s/.test(line) && !goesOn(last, line)) || /^\s*(?:=+|-+)\s*$/.test(line))
    ) {
      out.push("");
      listed = false;
    }
    out.push(line);
  }
  return out.join("\n");
}

const marked = new Marked({ gfm: true });

/** "#1 jar and glow: landed", or a few words: about that task alone. "#3's check was not run" is not. */
const ABOUT_TASK = /^#(\d+)(?= [^#:\n]*:[^#]*$|[^#'’/\n]{0,60}$)/;

/** How the words of a block are read. */
interface Reading {
  lines: (text: string) => Block[];
  /** A heading or a cell. */
  text: (text: string) => string;
  /** The team's own words: an item can be about a task and show how that stands. */
  team: boolean;
  /** Where links lead is written apart from them; it is put in, and not shown. */
  links?: boolean;
}

const SAID: Reading = { lines: linesOf, text: (text) => text, team: true };

/**
 * What a text written outside the factory is in: `markdown` from a Git host or an agent, `jira` for the Markdown the
 * host makes of Jira's own markup.
 */
export type Format = "markdown" | "jira";

/** Code and escaped signs stay. The rest: comments, line breaks as Jira's and HTML's writers put them, attachments. */
const IN_JIRA =
  /(`+)(?!`)[\s\S]*?[^`]\1(?!`)|<!--[\s\S]*?-->|[ \t]*(?:<br\s*\/?>|\\\\(?=\s|$))[ \t]*\n?|(\\\\)|\\.|\[[^\]\n]*\]\(([~^])([^)\n]+)\)/gi;

function fromJira(text: string): string {
  return text
    .replace(IN_JIRA, (all: string, _ticks, pair?: string, kind?: string, target?: string) => {
      // "\\server\files": Markdown would take one of the two away.
      if (pair) return all + all;
      if (kind) return kind === "^" ? `[^${target}]` : `@${target}`;
      if (all.startsWith("<!--")) return "";
      return all.startsWith("`") || /^\\[^\\]$/.test(all) ? all : "\n";
    })
    .trim();
}

/** Code and escaped signs stay. The rest: comments, line breaks, and links whose address stands somewhere else. */
const IN_MARKDOWN =
  /(`+)(?!`)[\s\S]*?[^`]\1(?!`)|<!--[\s\S]*?-->|[ \t]*<br\s*\/?>[ \t]*\n?|\\[\s\S]|\[([^\]\n]+)\](?:\[([^\]\n]*)\])?(?![(:])/gi;

type Links = Readonly<Record<string, Pick<Tokens.Link, "href"> | undefined>>;

function fromMarkdown(text: string, links: Links): string {
  return text
    .replace(IN_MARKDOWN, (all: string, _ticks, label?: string, id?: string) => {
      if (label !== undefined) {
        const to = links[(id || label).toLowerCase().replace(/\s+/g, " ")];
        return to ? `[${label}](<${to.href}>)` : all;
      }
      if (all.startsWith("<!--")) return "";
      return all.startsWith("`") || all.startsWith("\\") ? all : "\n";
    })
    .trim();
}

/** Nothing is taken apart, joined or stressed: a paragraph is one line block with its own line breaks. */
const asWritten = (text: (text: string) => string, links: boolean): Reading => ({
  lines: (raw) => {
    const all = text(raw);
    return all ? [{ type: "line", label: "", text: all }] : [];
  },
  text,
  team: false,
  links,
});
const JIRA = asWritten(fromJira, false);

/** "Orders after closing, last four weeks" right above a table names it; a sentence does not. */
const NAMES_TABLE = 80;
const isTableName = (b: Block | undefined): b is Extract<Block, { type: "line" }> =>
  b?.type === "line" && b.text.length <= NAMES_TABLE && !/[\n[\]]/.test(b.text) && !ENDED.test(b.text);

function captioned(blocks: readonly Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    const above = out.at(-1);
    if (b.type === "table" && isTableName(above)) out[out.length - 1] = { ...b, caption: above.text };
    else out.push(b);
  }
  return out;
}

const DASHED = /^(?:[–—]|--)\s*(?=\S)/;
const NAME = /^[\p{Lu}\p{Lo}@][^\n]{1,60}$/u;

/** A quote ends with who said it: after a dash, or as a short line of its own under finished sentences. */
function quoteOf(blocks: Block[], as: Reading): Block {
  const last = blocks.at(-1);
  const before = blocks.at(-2);
  if (last?.type !== "line") return { type: "quote", blocks };
  const lines = `${last.label} ${last.text}`.trim().split("\n");
  const end = lines.at(-1)!.trim();
  const alone = lines.length === 1;
  if (DASHED.test(end) && (!alone || before)) {
    const text = lines.slice(0, -1).join("\n");
    const kept = blocks.slice(0, -1);
    return {
      type: "quote",
      blocks: text ? [...kept, { type: "line", label: "", text }] : kept,
      by: end.replace(DASHED, ""),
    };
  }
  const named = !as.team && alone && before?.type === "line" && ENDED.test(before.text);
  if (!named || ENDED.test(end) || !NAME.test(end)) return { type: "quote", blocks };
  return { type: "quote", blocks: blocks.slice(0, -1), by: end };
}

const blocksIn = (tokens: readonly Token[], as: Reading): Block[] => tokens.flatMap((t) => blockOf(t, as));

function itemOf(item: Tokens.ListItem, as: Reading): Item {
  const blocks = blocksIn(
    item.tokens.filter((t) => t.type !== "checkbox"),
    as,
  );
  const [first] = blocks;
  const task = as.team && first?.type === "line" && !first.label ? ABOUT_TASK.exec(first.text)?.[1] : undefined;
  return {
    blocks,
    ...(item.task ? { checked: item.checked === true } : {}),
    ...(task ? { task: Number(task) } : {}),
  };
}

function blockOf(token: Token, as: Reading): Block[] {
  switch (token.type) {
    case "space":
      return [];
    case "heading": {
      const { text, depth } = token as Tokens.Heading;
      return [{ type: "heading", text: as.text(text), level: depth }];
    }
    case "hr":
      return [{ type: "rule" }];
    case "code": {
      const { text, lang } = token as Tokens.Code;
      const word = /^[^\s{,:]+/.exec(lang ?? "")?.[0];
      return [{ type: "code", text, ...(word && word !== "noformat" ? { lang: word } : {}) }];
    }
    case "blockquote":
      return [quoteOf(blocksIn((token as Tokens.Blockquote).tokens, as), as)];
    case "list": {
      const list = token as Tokens.List;
      const items = list.items.map((item) => itemOf(item, as));
      return [{ type: "list", ordered: list.ordered, start: Number(list.start) || 1, items }];
    }
    case "table": {
      const { header, align, rows } = token as Tokens.Table;
      const heads = header.map((c) => as.text(c.text));
      const cells = rows.map((r) => r.map((c) => as.text(c.text)));
      // Markdown has no table without a head: Jira's come with an empty one.
      const headless = heads.every((h) => !h.trim());
      if (headless && !cells.length) return [];
      return [{ type: "table", align, header: headless ? null : heads, rows: cells }];
    }
    case "paragraph":
    case "text":
      return as.lines((token as Tokens.Paragraph).text);
    default:
      // HTML is shown as it was written, and a link's address where nothing puts it into the link.
      return token.type === "def" && as.links ? [] : as.lines(token.raw);
  }
}

const oneBreak = (text: string) => text.replace(/\r\n?/g, "\n");

/** The parts of a message of the team, read with what is known of how agents write. */
export const blocksOf = (text: string): Block[] => blocksIn(marked.lexer(apart(oneBreak(text))), SAID);

/** The parts of a ticket, a description or a comment, as its writer set them. */
export function writtenBlocksOf(text: string, format: Format = "markdown"): Block[] {
  if (format === "jira") return captioned(blocksIn(marked.lexer(apart(oneBreak(text))), JIRA));
  const tokens = marked.lexer(oneBreak(text));
  const as = asWritten((words) => fromMarkdown(words, tokens.links), true);
  return captioned(blocksIn(tokens, as));
}

function plainIn(b: Block): string[] {
  const words = (text: string) => plainOf(writtenSpansOf(text));
  switch (b.type) {
    case "line":
    case "heading":
      return [words(b.text)];
    case "list":
      return b.items.flatMap((item) => item.blocks.flatMap(plainIn));
    case "quote":
      return b.blocks.flatMap(plainIn);
    case "table":
      return [...(b.header ? [b.header] : []), ...b.rows].map((row) => row.map(words).join(" "));
    case "code":
      return [b.text];
    default:
      return [];
  }
}

/** What a person wrote outside the factory on one line, without its marks. */
export const writtenLine = (text: string): string =>
  writtenBlocksOf(text).flatMap(plainIn).join(" ").replace(/\s+/g, " ").trim();

/** The first paragraph, else the first words of a list or a quote, else a heading. */
export function firstWords(blocks: readonly Block[]): string {
  for (const b of blocks) if (b.type === "line") return `${b.label} ${b.text}`.trim();
  for (const b of blocks) {
    const inside = b.type === "list" ? b.items.flatMap((i) => i.blocks) : b.type === "quote" ? b.blocks : [];
    const words = inside.length ? firstWords(inside) : "";
    if (words) return words;
  }
  return blocks.find((b) => b.type === "heading")?.text ?? "";
}

// ------------------------------------------------------------------------------------- rhythm

const SHORT_FORM = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|incl|approx|cf|ca)\.$/i;

/** Sentences with the space after them, so they join back into `text`. A stop inside code ends nothing. */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let at = 0;
  for (const m of text.matchAll(/`[^`\n]*`|[.!?…]["'”’)\]]*\s+|[。！？]\s*/g)) {
    if (m[0].startsWith("`")) continue;
    const end = m.index + m[0].length;
    if (SHORT_FORM.test(text.slice(at, m.index + 1))) continue;
    out.push(text.slice(at, end));
    at = end;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

const DENSE = 240;
const TALL = 420;
const ENOUGH = 200;
const REMAINS = 80;

/** One long line as paragraphs: a label or a mention begins one, and so does what follows a few sentences. */
function paragraphs(text: string): Block[] {
  const parts: string[] = [];
  for (const sentence of sentencesOf(text)) {
    if (!parts.length || labelOf(sentence) || sentence.startsWith("@")) parts.push(sentence);
    else parts[parts.length - 1] += sentence;
  }
  return parts
    .flatMap((part) => {
      if (part.length <= TALL) return [part];
      const out: string[] = [""];
      let left = part.length;
      for (const sentence of sentencesOf(part)) {
        if (out.at(-1)!.length >= ENOUGH && left >= REMAINS) out.push("");
        out[out.length - 1] += sentence;
        left -= sentence.length;
      }
      return out;
    })
    .map((part) => lineOf(part.trim()));
}

/** A line that only names what comes under it. */
const isCaption = (b: Block) => b.type === "line" && b.label !== "" && b.text === "";

const OPENS_FROM = 280;
const OPENS_LIST_FROM = 120;
const OPENER = { min: 12, max: 110 };
/** "@Lead I am stuck:" opens a sentence that is too long to stand out whole. */
const CLAUSE = /^(?:[^`:.!?\n]|\.\w){2,70}:(?=\s)/;

/**
 * A message as it is read: what it is about first, then its parts. Short ones stay as they are.
 * Only the spacing is ours; every word and its order are the writer's.
 */
export function shaped(blocks: readonly Block[], length: number): Block[] {
  const out = blocks.flatMap((b) =>
    b.type === "line" && !b.label && b.text.length > DENSE ? paragraphs(b.text) : [b],
  );
  const [first, ...rest] = out;
  if (first?.type !== "line" || isCaption(first) || length < (blocks.length > 1 ? OPENS_LIST_FROM : OPENS_FROM))
    return out;
  const whole = `${first.label} ${first.text}`.trim();
  if (whole.includes("\n")) return out;
  const [sentence = "", ...more] = sentencesOf(whole);
  const said = (words: string) => words.replace(/^(?:@[\w-]+[,:]?\s+)+/, "").trim();
  const { length: size } = said(sentence);
  if (size < OPENER.min) return out;
  if (size > OPENER.max) {
    const clause = CLAUSE.exec(whole)?.[0] ?? "";
    if (!said(clause).includes(" ")) return out;
    return [{ type: "line", label: clause, text: whole.slice(clause.length).trim() }, ...rest];
  }
  const opener: Block = { type: "line", label: "", text: sentence.trim(), opener: true };
  return [opener, ...(more.length ? [lineOf(more.join(""))] : []), ...rest];
}

// ------------------------------------------------------------------------------------- length

const PER_LINE = 52;
const FOLDS_FROM = 40;
const FOLDED = 22;
/** The most lines a code block takes before it scrolls. */
const CODE_LINES = 16;

function height(b: Block): number {
  switch (b.type) {
    case "line":
      return (
        0.5 +
        `${b.label} ${b.text}`.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / PER_LINE)), 0)
      );
    case "list":
      return b.items.reduce((n, item) => n + heightOf(item.blocks), 0);
    case "table":
      return b.rows.length + (b.header ? 1.5 : 0.5);
    case "code":
      return Math.min(CODE_LINES, b.text.split("\n").length) + 1;
    case "quote":
      return heightOf(b.blocks);
    default:
      return 1.5;
  }
}
const heightOf = (blocks: readonly Block[]) => blocks.reduce((n, b) => n + height(b), 0);

function take(blocks: readonly Block[], room: number): Block[] {
  const out: Block[] = [];
  let left = room;
  for (const b of blocks) {
    const needs = height(b);
    if (needs <= left) out.push(b);
    else {
      if (b.type === "list") {
        let fits = 0;
        for (let used = 0; fits < b.items.length; fits++) if ((used += heightOf(b.items[fits]!.blocks)) > left) break;
        if (fits || !out.length) out.push({ ...b, items: b.items.slice(0, fits || 1) });
      } else if (b.type === "line" && (!out.length || left > 6)) {
        const parts = b.text.includes("\n") ? b.text.split("\n").map((l) => `${l}\n`) : sentencesOf(b.text);
        let text = parts[0]!;
        for (const part of parts.slice(1)) {
          if (height({ ...b, text: text + part }) > left) break;
          text += part;
        }
        if (!out.length || height({ ...b, text }) <= left) out.push({ ...b, text: text.trimEnd() });
      } else if (!out.length) out.push(b);
      break;
    }
    left -= needs;
  }
  // A caption or a heading with nothing under it says nothing.
  while (out.length > 1 && (out.at(-1)!.type === "heading" || out.at(-1)!.type === "rule" || isCaption(out.at(-1)!)))
    out.pop();
  return out;
}

/** The beginning of a very long message, or null when all of it can stand. */
export function folded(blocks: readonly Block[]): Block[] | null {
  const all = heightOf(blocks);
  if (all <= FOLDS_FROM) return null;
  const kept = take(blocks, FOLDED);
  return all - heightOf(kept) >= 6 ? kept : null;
}

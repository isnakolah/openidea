/**
 * Code-symbol links in documents Claude writes: an ordinary relative Markdown link whose text is
 * one code span (the symbol) and whose target is a source file with a GitHub line anchor, e.g.
 * [`PasswordForgotCommand`](../src/Features.Auth/Commands/PasswordForgotCommand.cs#L25). The
 * target is where the symbol was when the document was written; the document stays readable and
 * clickable on GitHub. A link title `"generated"` marks a link to the generator of generated code;
 * any other title is a note shown under the peek.
 *
 * Parsing the link target lives here alone, so another storage format is a change to this module.
 */
import { joinPath } from "./render";

export interface SymbolLink {
  /** The symbol as the document writes it (`ApplicationDbContext.SaveChangesAsync`). */
  symbol: string;
  /** The identifier looked up (`SaveChangesAsync`). */
  name: string;
  /** The type or namespace the symbol is written under (`ApplicationDbContext`), if any. */
  container: string | null;
  /** Absolute target path. */
  path: string;
  /** 0-based line at writing time. */
  line: number;
  /** 0-based last line of a `#L10-L20` range. */
  endLine: number | null;
  /** The link points at the code generator that emits the symbol, not at the symbol. */
  generated: boolean;
  /** The writer's note on the lines (the link title). */
  note: string | null;
}

/** Files that are documents, not code: a link to them is an ordinary link. */
const DOCUMENT_EXTENSIONS = /\.(md|mdx|markdown|txt|rst|adoc|html?|pdf|png|jpe?g|gif|svg|webp)$/i;
const LINE_ANCHOR = /^L(\d+)(?:-L?(\d+))?$/;
const IDENTIFIER = /[A-Za-z_$][\w$]*/g;

/** `symbol`'s last identifier and the one before it (`A.B.C()` → `C`, `B`; `ns::f` → `f`, `ns`). */
export function symbolName(symbol: string): { name: string; container: string | null } | null {
  const plain = symbol
    .replace(/<[^<>]*>/g, "")
    .replace(/\([^()]*\)/g, "")
    .trim();
  const parts = plain.match(IDENTIFIER);
  if (!parts?.length) return null;
  return {
    name: parts[parts.length - 1]!,
    container: parts.length > 1 ? parts[parts.length - 2]! : null,
  };
}

/**
 * The symbol link `href` (as written) with text `symbol` makes in the document at `docPath`, or
 * null for an ordinary link: another scheme, an anchor in the document, a document file, or no
 * line anchor.
 */
export function parseSymbolLink(
  docPath: string,
  href: string,
  symbol: string,
  title: string | null = null,
): SymbolLink | null {
  const h = href.trim();
  if (!h || h.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith("//")) return null;
  const hash = h.indexOf("#");
  if (hash <= 0) return null;
  const anchor = LINE_ANCHOR.exec(h.slice(hash + 1));
  if (!anchor) return null;
  let rel = h.slice(0, hash).replace(/\?.*$/, "");
  try {
    rel = decodeURIComponent(rel);
  } catch {
    // Kept as written.
  }
  if (!rel || DOCUMENT_EXTENSIONS.test(rel)) return null;
  const names = symbolName(symbol);
  if (!names) return null;
  const line = Math.max(0, Number(anchor[1]) - 1);
  const end = anchor[2] ? Math.max(line, Number(anchor[2]) - 1) : null;
  const note = title?.trim() || null;
  const generated = !!note && /^generated\b/i.test(note);
  const dir = docPath.slice(0, Math.max(0, docPath.lastIndexOf("/")));
  return {
    symbol: symbol.trim(),
    name: names.name,
    container: names.container,
    path: joinPath(dir, rel),
    line,
    endLine: end,
    generated,
    note: generated ? note.replace(/^generated\b[\s:;,.–—-]*/i, "") || null : note,
  };
}

/** The symbol text of a rendered link: its only child is one `<code>` element. */
export function linkSymbolText(a: Element): string | null {
  let code: Element | null = null;
  for (const node of a.childNodes) {
    if (node.nodeType === 3) {
      if (node.textContent?.trim()) return null;
    } else if (node instanceof Element && node.tagName === "CODE" && !code) {
      code = node;
    } else {
      return null;
    }
  }
  return code?.textContent?.trim() || null;
}

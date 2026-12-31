/**
 * Rendered doc comments: drawn as the documentation they are, in place of their
 * source, as IDEA's "Render documentation comments".
 *
 * A rendered comment's lines are replaced by one block widget holding its HTML
 * (`docRender.ts`). Which comments are rendered is decided in two layers, as in IDEA:
 *
 * - The file's default: Settings › Editor › General › Appearance › Render
 *   documentation comments, or what View › Active Editor › Render Documentation
 *   Comments made of it for this file (the document model keeps that override, as it
 *   does the soft-wrap one). It arrives as the `renderDocComments` facet.
 * - Each comment's own gutter icon (and Toggle Rendered View at the caret), which
 *   flips that one comment away from the default. Changing the default clears them,
 *   so switching the whole file always leaves every comment in the same mode.
 *
 * Clicking the rendered text leaves the comment as it is: the text can be selected and
 * copied like any prose, and the gutter icon is the way to the source. The caret can
 * only get into a rendered comment some other way (Find, Go to Line, undo), and then,
 * as in IDEA, the comment shows its source: else its text would be edited unseen.
 *
 * As in IDEA, a comment's icon shows while the mouse is over the comment, its source
 * lines or its rendered block, or over the icon's own place in the gutter. So a file of
 * comments is not a column of icons.
 *
 * Off, which is the default, the icon still shows over a comment, so one comment can be
 * read rendered, as in IDEA. That costs typing nothing: while the file renders no
 * comments and none is flipped, its comments are found only once typing pauses
 * (`deferredScanner`), the Markdown parser is not loaded, and the gutter has a column
 * only if the file has doc comments.
 *
 * On, typing costs about as little: a keystroke away from every comment's lines only
 * moves the rendered comments along with the text, and the file is scanned again once
 * typing pauses. Anything else that changes the text (paste, undo, a reload) rebuilds at
 * once, so the comments it brings in render at once.
 */
import {
  EditorState,
  Facet,
  countColumn,
  MapMode,
  RangeSet,
  StateEffect,
  StateField,
  type ChangeSet,
  type Extension,
  type Transaction,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { gutterIconMarkup } from "@/ui/icons";
import { iconAreaSource } from "./iconArea";
import { tx, useI18n } from "@/platform/i18n";
import { hasPrimaryModifier } from "@/platform/keymap";
import { highlightInto, linkClickHandler, loadMarkdown, markupToHtml } from "@/editor/lsp/markdown";
import type { RenderedDocMenuContext } from "@/workbench/contributions";
import { clipboardDocumentPath } from "./clipboard";
import { openRenderedDocLink } from "./docLinkNav";
import {
  DOC_LINK_TARGET_ATTRIBUTE,
  hasContent,
  renderDoc,
  type DocComment,
  type DocStyle,
  type RenderedDoc,
} from "./docRender";
import { addAlertIcons, docContent } from "./renderedDocContent";
import { LINE_INSET } from "./lineInset";
import { peekRenderedDoc, watchRenderedDoc, type RenderedDocQuery } from "./renderedDocPlugins";
import { docRefOffset, renderXmlDoc, xmlDocContent } from "./xmlDocRender";
import { SPACE, spaceWidth } from "./spaceWidth";

/** The editor's language id (`java`, `typescript`…), for services that name the document to plugins. */
export const documentLanguage = Facet.define<string, string>({ combine: (values) => values[0] ?? "" });

/** The file's default: render its doc comments or not. */
export const renderDocComments = Facet.define<boolean, boolean>({
  combine: (values) => values[0] ?? false,
});

/**
 * Follows a link in a rendered comment to the symbol it names, spelled at `pos` in the source:
 * shows its documentation below `link`, or opens its declaration (`open`).
 */
export const followDocReference = Facet.define<(view: EditorView, pos: number, link: Element, open: boolean) => void>();

/** The comment a comment inherits, from the member it overrides. */
export interface InheritedDoc {
  /** The member it is written on: `IOrderService.Total`. */
  name: string;
  /** Null when nothing is written there. */
  comment: { text: string; style: DocStyle } | null;
  /** The link to a name spelled in that comment. */
  refHref: (line: number, col: number) => string;
  /** Opens the member, or what a link of its comment names. */
  open: (href: string | null) => void;
}

/** Tells `show` what the comment ending at `to` inherits, now or once a server can answer; returns how to stop. */
export type InheritDocs = (
  view: EditorView,
  comment: { from: number; to: number; text: string },
  show: (doc: InheritedDoc) => void,
) => () => void;
export const inheritDocs = Facet.define<InheritDocs>();

const INHERIT_TAG = /<inheritdoc\b[^>]*?(?:\/>|>\s*<\/inheritdoc>)|\{@inheritdoc\b[^}]*\}|@inheritdoc\b/gi;
const inherits = (text: string) => text.search(INHERIT_TAG) >= 0;
/** The comment's own words; everything keeps its place, as links count from the start. */
const ownText = (text: string) => text.replace(INHERIT_TAG, (tag) => tag.replace(/[^\n]/g, " "));

/** Flips the comment starting at this position away from the file's default. */
export const toggleRenderedView = StateEffect.define<number>();

/** The mouse is over the comment starting here, or (null) over none. */
const hoverDoc = StateEffect.define<number | null>();

/** Announces that the Markdown parser has loaded and the comments can be rendered again. */
const markdownLoaded = StateEffect.define<null>();

/** Announces a new UI language: titles and tooltips are drawn again in it. */
const relabel = StateEffect.define<null>();

// --- finding the comments -----------------------------------------------------

/** A doc comment opens with `/**`, except when those are an empty block comment's four characters. */
function blockDocAt(text: string): boolean {
  return text.startsWith("/**") && !text.startsWith("/**/");
}

/** rustdoc and C# `///`, and the `//!` that documents the enclosing item. */
function lineDocAt(text: string): boolean {
  return /^\/\/[/!](?!\/)/.test(text);
}

/** Comment nodes, whatever the grammar calls them: `BlockComment`, `LineComment`, `docComment`, `comment`. */
const COMMENT_NODE = /comment/i;

/** Whether only whitespace lies between two document positions. */
function adjoins(state: EditorState, from: number, to: number): boolean {
  return !state.doc.sliceString(from, to).trim();
}

/**
 * The doc comments of `state`, in document order. Only comments that have their lines
 * to themselves are listed: one sharing a line with code cannot be replaced by a block.
 *
 * A comment is assembled from the comment nodes rather than taken as one: a Lezer
 * grammar (Java, JavaScript, PHP, Rust…) gives a block comment one node, but the
 * line-based modes (Kotlin, Scala, Groovy, Dart, C#, Swift) give each of its lines a
 * node of its own. So a `/**` node opens a comment that takes in the nodes after it
 * until one closes it, and consecutive `///` lines join into one, as they are one doc
 * block in every language that has them.
 */
export function docComments(state: EditorState): DocComment[] {
  // Languages without a CodeMirror grammar (Zig, GDScript…) have no syntax tree to walk.
  // Find their doc comments from the text instead: a `///` / `//!` run or a `/** */` block
  // that owns its lines, exactly as the tree walk below would.
  if (!syntaxTree(state).length) return textDocComments(state);
  // Only `//`/`///`/`//!` line comments and `/**` block comments can be rendered docs.
  // A language whose line token is defined and cannot open one of those, and whose
  // block token cannot open `/**`, has none: skip the walk (Python `#`, shell, YAML,
  // Ruby, …). Unknown or block-only token syntax keeps walking, so a markup host
  // embedding a `//` language still finds its comments.
  const tokens = state.languageDataAt<{ line?: string; block?: { open: string } }>("commentTokens", 0)[0];
  const lineFits =
    !!tokens?.line && ("///".startsWith(tokens.line) || "//!".startsWith(tokens.line) || "/**".startsWith(tokens.line));
  const blockFits = !!tokens?.block?.open && "/**".startsWith(tokens.block.open);
  if (tokens?.line && !lineFits && !blockFits) return [];
  const out: DocComment[] = [];
  /** The block comment being assembled, until a node ends it with the closing marker. */
  let open: DocComment | null = null;
  const finish = (comment: DocComment) => {
    const first = state.doc.lineAt(comment.from);
    const last = state.doc.lineAt(comment.to);
    if (first.text.slice(0, comment.from - first.from).trim()) return;
    if (last.text.slice(comment.to - last.from).trim()) return;
    comment.text = state.doc.sliceString(comment.from, comment.to);
    out.push(comment);
  };
  syntaxTree(state).iterate({
    enter(node) {
      if (!COMMENT_NODE.test(node.name)) return;
      const text = state.doc.sliceString(node.from, node.to);
      if (open) {
        if (adjoins(state, open.to, node.from)) {
          open.to = node.to;
          if (text.trimEnd().endsWith("*/")) {
            finish(open);
            open = null;
          }
          return false;
        }
        // Something other than comment came first: it was never closed, so it is not one.
        open = null;
      }
      if (blockDocAt(text)) {
        const comment: DocComment = { from: node.from, to: node.to, style: "block", text };
        if (text.length > 3 && text.trimEnd().endsWith("*/")) finish(comment);
        else open = comment;
        return false;
      }
      if (!lineDocAt(text)) return false;
      const previous = out.at(-1);
      if (
        previous?.style === "line" &&
        state.doc.lineAt(previous.to).number === state.doc.lineAt(node.from).number - 1 &&
        adjoins(state, previous.to, node.from)
      ) {
        // The next line of the same run: extend it rather than starting a comment.
        previous.to = node.to;
        previous.text = state.doc.sliceString(previous.from, node.to);
        return false;
      }
      finish({ from: node.from, to: node.to, style: "line", text });
      return false;
    },
  });
  return out;
}

/**
 * Doc comments of a document with no syntax tree, from its lines alone. Zig's `///` and
 * `//!` and other unparsed languages' doc comments are recognized by the same markers as
 * the tree walk; `finish` applies the same "owns its line" rule.
 */
function textDocComments(state: EditorState): DocComment[] {
  // Only where the language's own comments use these markers: not plain text, logs or `#` languages.
  const tokens = state.languageDataAt<{ line?: string; block?: { open: string } }>("commentTokens", 0)[0];
  const lineDocs = tokens?.line === "//";
  const blockDocs = tokens?.block?.open === "/*";
  if (!lineDocs && !blockDocs) return [];
  const out: DocComment[] = [];
  const ws = (text: string) => /^[ \t]*/.exec(text)![0].length;
  const finish = (comment: DocComment) => {
    comment.text = state.doc.sliceString(comment.from, comment.to);
    out.push(comment);
  };
  let open: DocComment | null = null;
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const indent = ws(line.text);
    const text = line.text.slice(indent);
    if (open) {
      open.to = line.to;
      if (text.trimEnd().endsWith("*/")) {
        finish(open);
        open = null;
      }
      continue;
    }
    const from = line.from + indent;
    if (blockDocs && blockDocAt(text)) {
      const comment: DocComment = { from, to: line.to, style: "block", text: "" };
      if (text.length > 3 && text.trimEnd().endsWith("*/")) finish(comment);
      else open = comment;
      continue;
    }
    if (!lineDocs || !lineDocAt(text)) continue;
    const previous = out.at(-1);
    if (
      previous?.style === "line" &&
      state.doc.lineAt(previous.to).number === n - 1 &&
      adjoins(state, previous.to, from)
    ) {
      previous.to = line.to;
      previous.text = state.doc.sliceString(previous.from, line.to);
      continue;
    }
    finish({ from, to: line.to, style: "line", text: "" });
  }
  return out;
}

/**
 * The comment Toggle Rendered View acts on from `pos`: the one around it, else the one
 * right above its line (the documentation of the declaration the caret is on).
 */
export function commentAt(state: EditorState, pos: number): DocComment | null {
  const line = state.doc.lineAt(pos).number;
  for (const comment of docComments(state)) {
    if (pos >= comment.from && pos <= comment.to) return comment;
    if (state.doc.lineAt(comment.to).number === line - 1) return comment;
  }
  return null;
}

// --- per-comment flips ---------------------------------------------------------

/**
 * Start positions of the comments flipped away from the file's default, mapped through
 * edits so a flip follows its comment. A position that no longer starts a comment is
 * simply never matched.
 */
const flipped = StateField.define<readonly number[]>({
  create: () => [],
  update(value, tr) {
    if (tr.startState.facet(renderDocComments) !== tr.state.facet(renderDocComments)) return [];
    // A flip whose comment lost its opening character is gone with it; one left behind
    // would keep the feature active (scanning, its column) with nothing to show.
    let next = tr.docChanged
      ? value.flatMap((pos) => {
          const mapped = tr.changes.mapPos(pos, 1, MapMode.TrackAfter);
          return mapped === null ? [] : [mapped];
        })
      : value;
    for (const e of tr.effects) {
      if (!e.is(toggleRenderedView)) continue;
      next = next.includes(e.value) ? next.filter((pos) => pos !== e.value) : [...next, e.value];
    }
    return next;
  },
});

/** Whether the file renders its comments, or has one flipped: else there is nothing to find or draw. */
function active(state: EditorState): boolean {
  return state.facet(renderDocComments) || state.field(flipped).length > 0;
}

/** Whether the comment starting at `from` is rendered now. */
function isRendered(state: EditorState, from: number): boolean {
  return state.facet(renderDocComments) !== state.field(flipped).includes(from);
}

// --- the widget ---------------------------------------------------------------

/** Bumped when the UI language changes: widgets made before draw their titles in the old one. */
let labelEpoch = 0;

/** The doc comment behind each rendered widget, as the editor context menu needs it. */
const renderedDocElements = new WeakMap<HTMLElement, () => RenderedDocMenuContext>();
/** Unsubscribes a rendered widget's plugin answer. */
const renderedDocStops = new WeakMap<HTMLElement, () => void>();

/** The rendered doc comment under `target` (a right-click in the editor), or null. */
export function renderedDocAtTarget(target: EventTarget | null): RenderedDocMenuContext | null {
  const dom = target instanceof Element ? target.closest?.(".cm-openidea-renderedDoc") : null;
  return dom instanceof HTMLElement ? (renderedDocElements.get(dom)?.() ?? null) : null;
}

/** Whether the Markdown parser has loaded: widgets made before drew their text as plain text. */
let markdownIsLoaded = false;

/** Height of one rendered line, for the estimate of a widget not drawn yet. */
const ESTIMATED_LINE_HEIGHT = 20;

/** Links of the inherited part: the member itself. */
const INHERITED_MEMBER = "#inherited-member";
const inheritStops = new WeakMap<HTMLElement, () => void>();
/** What comments inherited when last drawn: a widget drawn again shows it at once, and asks anew. */
const inheritedSeen = new Map<string, InheritedDoc>();
const INHERITED_SEEN = 500;

function followingLine(state: EditorState, pos: number): string {
  const { number } = state.doc.lineAt(pos);
  return number < state.doc.lines ? state.doc.line(number + 1).text : "";
}

function inheritedContent({ name, comment, refHref }: InheritedDoc): DocumentFragment {
  const out = document.createDocumentFragment();
  const markdown = (md: string) => markupToHtml({ kind: "markdown", value: md });
  let doc: RenderedDoc | null = null;
  if (comment) {
    const xml =
      xmlDocContent(comment.text, comment.style) === null ? null : renderXmlDoc(comment.text, markdown, refHref);
    doc = xml !== null && typeof xml !== "string" ? xml : renderDoc(xml ?? comment.text, comment.style, markdown);
  }
  if (doc) out.append(...docContent(doc).childNodes);
  const from = document.createElement("div");
  from.className = "cm-openidea-renderedDocFrom";
  const link = document.createElement("a");
  link.href = INHERITED_MEMBER;
  link.textContent = name;
  from.append(doc ? tx("From") : tx("Nothing is written in"), " ", link);
  out.append(from);
  addAlertIcons(out);
  return out;
}

/**
 * A rendered comment. It keeps the comment's source and renders it only when the editor
 * draws it, which is when it scrolls into view: opening a file with a thousand comments
 * renders the dozen on screen. Until then its height is estimated from the source.
 */
class DocWidget extends WidgetType {
  /** Everything the DOM depends on, made once: the editor compares widgets on every update. */
  readonly key: string;

  constructor(
    readonly style: DocStyle,
    readonly text: string,
    /** The comment's indent, in columns. */
    readonly indent: number,
    /** The comment's range in the document. */
    readonly from: number,
    readonly to: number,
    readonly path: string,
    readonly language: string,
  ) {
    super();
    this.key = `${indent}\u0000${labelEpoch}\u0000${markdownIsLoaded ? 1 : 0}\u0000${style}\u0000${text}\u0000${path}\u0000${language}\u0000${from}\u0000${to}`;
  }

  override eq(other: DocWidget): boolean {
    return this.key === other.key;
  }

  /** The source's lines less its opening and closing ones: about what the rendered text takes. */
  override get estimatedHeight(): number {
    let lines = 1;
    for (let i = this.text.indexOf("\n"); i >= 0; i = this.text.indexOf("\n", i + 1)) lines++;
    return Math.max(1, this.style === "block" ? lines - 2 : lines) * ESTIMATED_LINE_HEIGHT;
  }

  override toDOM(view: EditorView): HTMLElement {
    const inherit = inherits(this.text) ? view.state.facet(inheritDocs)[0] : undefined;
    const doc = renderCached(this.style, inherit ? ownText(this.text) : this.text) ?? { description: "", sections: [] };
    const dom = document.createElement("div");
    dom.className = "cm-openidea-renderedDoc";
    // In columns of the code's font (`spaceWidth`): the DOM stays right through a font
    // size change or zoom, which does not draw the widget again.
    const left = `(${this.indent} * ${SPACE} + ${LINE_INSET}px)`;
    dom.style.marginLeft = `calc${left}`;
    // The content is as wide as its longest line; the comment wraps at `docBlockWidth` instead,
    // which its indent is part of, as in IDEA. The widest one until the editor is measured.
    dom.style.maxWidth = `calc(var(--openidea-doc-width, ${DOC_MAX_WIDTH}px) - ${left})`;
    dom.setAttribute("role", "note");
    const content = docContent(doc);
    const html = content.innerHTML;
    let inherited: { dom: HTMLElement; doc: InheritedDoc | null } | null = null;
    const query: RenderedDocQuery | null =
      markdownIsLoaded && this.path && this.language
        ? {
            path: this.path,
            language: this.language,
            style: this.style,
            start: this.from,
            end: this.to,
            text: this.text,
            html,
          }
        : null;
    const cached = query ? peekRenderedDoc(query) : undefined;
    // Not `dom.innerHTML`: highlighting changes the code blocks after the content is in.
    let shown: string | null = null;
    const fill = (inner: string) => {
      shown = inner;
      dom.innerHTML = inner;
      for (const code of dom.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')) {
        const language = /\blanguage-(\S+)/.exec(code.className)![1]!;
        void highlightInto(code, (code.textContent ?? "").trimEnd(), language);
      }
      addAlertIcons(dom);
      if (inherited) dom.append(inherited.dom);
    };
    if (inherit) {
      const key = `${this.path}\u0000${this.text}\u0000${followingLine(view.state, this.to)}`;
      inherited = { dom: document.createElement("div"), doc: null };
      inherited.dom.className = "cm-openidea-renderedDocInherited";
      const target = inherited;
      const show = (next: InheritedDoc) => {
        target.doc = next;
        target.dom.replaceChildren(inheritedContent(next));
        inheritedSeen.delete(key);
        inheritedSeen.set(key, next);
        if (inheritedSeen.size > INHERITED_SEEN) inheritedSeen.delete(inheritedSeen.keys().next().value!);
        view.requestMeasure();
      };
      const seen = inheritedSeen.get(key);
      if (seen) show(seen);
      else target.dom.textContent = tx("Inherited documentation");
      inheritStops.set(dom, inherit(view, this, show));
    }
    fill(cached ?? html);
    if (query) {
      const menu: RenderedDocMenuContext = {
        path: this.path,
        language: this.language,
        style: this.style,
        start: this.from,
        end: this.to,
        text: this.text,
        html,
        translated: cached != null,
      };
      renderedDocElements.set(dom, () => menu);
      renderedDocStops.set(
        dom,
        watchRenderedDoc(query, (next) => {
          menu.translated = next !== null;
          const show = next ?? html;
          if (show === shown) return;
          fill(show);
          // The exchanged content can be taller or shorter: let the editor measure it.
          view.requestMeasure();
        }),
      );
    }
    const onAnchor = linkClickHandler((href, e) => {
      if (inherited?.doc && inherited.dom.contains(e.target as Node)) {
        inherited.doc.open(href === INHERITED_MEMBER ? null : href);
        return true;
      }
      const offset = docRefOffset(href);
      if (offset === null) return false;
      const line = view.state.doc.lineAt(view.posAtDOM(dom));
      const start = line.from + line.text.length - line.text.trimStart().length;
      const link = (e.target as Element).closest("a")!;
      view.state.facet(followDocReference)[0]?.(view, start + offset, link, hasPrimaryModifier(e));
      return true;
    });
    dom.addEventListener("click", (e) => {
      const target = e.target as Element | null;
      if (target?.closest?.("a")) return onAnchor(e);
      const link = target?.closest?.(`[${DOC_LINK_TARGET_ATTRIBUTE}]`)?.getAttribute(DOC_LINK_TARGET_ATTRIBUTE);
      // The end of a drag that selected text is no click on the link.
      if (!link || !(document.getSelection()?.isCollapsed ?? true)) return;
      e.preventDefault();
      void openRenderedDocLink(view, view.posAtDOM(dom), this.text, link);
    });
    return dom;
  }

  /**
   * The editor leaves every event inside the widget to the browser: its text selects
   * and copies like any prose, and a click does not move the caret or switch the mode.
   */
  override ignoreEvent(): boolean {
    return true;
  }

  override destroy(dom: HTMLElement): void {
    inheritStops.get(dom)?.();
    inheritStops.delete(dom);
    renderedDocStops.get(dom)?.();
    renderedDocStops.delete(dom);
    renderedDocElements.delete(dom);
  }
}

// --- decorations and gutter markers -------------------------------------------

/**
 * The comment's mode switch, with IDEA's icons: lines while it is source (to render
 * it), a pencil while rendered (to edit it). The gutter takes it with the mouse, so the
 * button is not in the tab order.
 */
class ToggleMarker extends GutterMarker {
  constructor(
    readonly rendered: boolean,
    readonly label: string,
  ) {
    super();
  }

  override eq(other: GutterMarker): boolean {
    return other instanceof ToggleMarker && other.rendered === this.rendered && other.label === this.label;
  }

  override toDOM(): Node {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.className = "cm-openidea-docToggle";
    button.title = this.label;
    button.setAttribute("aria-label", this.label);
    button.setAttribute("aria-pressed", String(this.rendered));
    button.innerHTML = gutterIconMarkup(this.rendered ? "gutter-javadoc-edit" : "gutter-javadoc-read") ?? "";
    return button;
  }
}

/** The toggle in the UI language of the moment: a new language makes a new marker, which the gutter draws again. */
function toggleMarker(rendered: boolean): ToggleMarker {
  return new ToggleMarker(rendered, tx("Toggle Rendered View"));
}

/** A doc comment, with where its first line starts and its last line ends, and whether it is rendered now. */
type PlacedComment = DocComment & { line: number; end: number; rendered: boolean };

interface DocsView {
  decorations: DecorationSet;
  /** Every doc comment, rendered or not, in document order. */
  comments: ReadonlyArray<PlacedComment>;
  /**
   * Moved along with keystrokes since the last scan, instead of found again: what the
   * parser made of them may differ, until `deferredScanner` rebuilds.
   */
  stale: boolean;
}

const INACTIVE: DocsView = { decorations: Decoration.none, comments: [], stale: false };

/** Asks for the scan a stale view is waiting for. */
const rescanDocs = StateEffect.define<null>();

/** Comments moved along with a change, as an edit elsewhere moves them; their text is unchanged. */
function mapComments(comments: ReadonlyArray<PlacedComment>, changes: ChangeSet): PlacedComment[] {
  return comments.map((c) => ({
    ...c,
    from: changes.mapPos(c.from, 1),
    to: changes.mapPos(c.to, -1),
    line: changes.mapPos(c.line, 1),
    end: changes.mapPos(c.end, -1),
  }));
}

/**
 * Whether a change can skip the scan: a keystroke (typed or deleted characters) that
 * touches no comment's lines. Everything else (paste, undo, formatting, a reload) brings
 * comments in or out at once, so it rebuilds at once; a keystroke on a comment's line
 * moves its edges. A keystroke elsewhere can still change comments (`/*` makes the rest of
 * the file one), which the scan after the pause takes in.
 */
function typedOutsideComments(view: DocsView, tr: Transaction): boolean {
  if (!(tr.isUserEvent("input.type") || tr.isUserEvent("delete"))) return false;
  const { comments } = view;
  let touches = false;
  tr.changes.iterChangedRanges((fromA, toA) => {
    // The first comment that does not end before the change.
    let lo = 0;
    let hi = comments.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (comments[mid]!.end < fromA) lo = mid + 1;
      else hi = mid;
    }
    if (lo < comments.length && comments[lo]!.line <= toA) touches = true;
  });
  return !touches;
}

/**
 * Rendered comments by their source, shared by every editor, least recently used first.
 * A widget drawn again (scrolled back into view, or after an edit elsewhere) finds its
 * comment here instead of rendering it again. Past `RENDER_CACHE_SIZE` the least recently
 * used is dropped, so a large file does not empty the cache for the next one. Emptied
 * when the Markdown parser loads: what was rendered before it is plain text.
 */
const renderCache = new Map<string, RenderedDoc | null>();
const RENDER_CACHE_SIZE = 2000;

function renderCached(style: DocStyle, text: string): RenderedDoc | null {
  const key = style + "\u0000" + text;
  let rendered = renderCache.get(key);
  if (rendered === undefined) {
    const markdown = (md: string) => markupToHtml({ kind: "markdown", value: md });
    const xml = xmlDocContent(text, style) === null ? text : renderXmlDoc(text, markdown);
    rendered = typeof xml === "string" ? renderDoc(xml, style, markdown) : xml;
    if (renderCache.size >= RENDER_CACHE_SIZE) renderCache.delete(renderCache.keys().next().value!);
  } else {
    // Move it to the most recently used end.
    renderCache.delete(key);
  }
  renderCache.set(key, rendered);
  return rendered;
}

/**
 * Whether a comment has anything to render, by its source. Each edit rebuilds the view
 * and asks it of every comment in the file; this keeps that to a lookup for all but the
 * comment being edited.
 */
const contentCache = new Map<string, boolean>();

function hasContentCached(style: DocStyle, text: string): boolean {
  const key = style + "\u0000" + text;
  let content = contentCache.get(key);
  if (content === undefined) {
    content = renderCache.has(key)
      ? renderCache.get(key) !== null
      : (xmlDocContent(text, style) ?? hasContent(text, style));
    if (contentCache.size >= RENDER_CACHE_SIZE * 5) contentCache.delete(contentCache.keys().next().value!);
    contentCache.set(key, content);
  }
  return content;
}

/** Exported for tests: the number of comments rendered and cached. */
export function renderCacheSize(): number {
  return renderCache.size;
}

/** Whether a comment has something to show: words of its own, or those it inherits. */
const shows = (state: EditorState, c: DocComment) =>
  hasContentCached(c.style, c.text) || (inherits(c.text) && state.facet(inheritDocs).length > 0);

function build(state: EditorState): DocsView {
  if (!active(state)) return INACTIVE;
  const decorations = [];
  const comments: PlacedComment[] = [];
  for (const comment of docComments(state)) {
    const first = state.doc.lineAt(comment.from);
    const last = state.doc.lineAt(comment.to);
    // A comment with nothing to render keeps its source, and its icon says so. Telling
    // which those are does not render anything: the widget renders when it is drawn.
    const rendered = isRendered(state, comment.from) && shows(state, comment);
    comments.push({ ...comment, line: first.from, end: last.to, rendered });
    if (!rendered) continue;
    const indent = countColumn(first.text.slice(0, first.text.length - first.text.trimStart().length), state.tabSize);
    decorations.push(
      Decoration.replace({
        widget: new DocWidget(
          comment.style,
          comment.text,
          indent,
          comment.from,
          comment.to,
          state.facet(clipboardDocumentPath),
          state.facet(documentLanguage),
        ),
        block: true,
      }).range(first.from, last.to),
    );
  }
  return { decorations: Decoration.set(decorations), comments, stale: false };
}

/** Start of the comment the mouse is over, or null. Cleared by any edit, which moves the text under it. */
const hovered = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(hoverDoc)) value = e.value;
    return tr.docChanged && !tr.effects.some((e) => e.is(hoverDoc)) ? null : value;
  },
});

/**
 * The comments of a file that renders none, as source, with where their lines start and
 * end. Those that would render to nothing are left out: they get no icon, and a file of
 * only those no column.
 */
function placeComments(state: EditorState): PlacedComment[] {
  return docComments(state)
    .filter((c) => shows(state, c))
    .map((c) => ({
      ...c,
      line: state.doc.lineAt(c.from).from,
      end: state.doc.lineAt(c.to).to,
      rendered: false,
    }));
}

/** Replaces the comments found while the file renders none. */
const setPassive = StateEffect.define<readonly PlacedComment[]>();

/**
 * The doc comments of a file that renders none, for their icons. Rescanning the file on
 * each keystroke would make typing in a large file several times slower for a feature
 * that is off, so `deferredScanner` rescans once typing pauses; meanwhile the comments
 * found are mapped through the edits. Empty while the file renders comments: `docsField`
 * has them then.
 */
const passiveDocs = StateField.define<readonly PlacedComment[]>({
  create: (state) => (active(state) ? [] : placeComments(state)),
  update(value, tr) {
    if (active(tr.state)) return value.length ? [] : value;
    // Switched off: the comments rendered a moment ago are known only to the last scan.
    if (active(tr.startState)) return placeComments(tr.state);
    for (const e of tr.effects) if (e.is(setPassive)) return e.value;
    return tr.docChanged ? mapComments(value, tr.changes) : value;
  },
});

/**
 * Scans the file once edits and the parser have paused: a file that renders no comments,
 * for their icons; one that does, when keystrokes have only moved its comments along.
 */
const deferredScanner = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | null = null;
    constructor(readonly view: EditorView) {}
    update(update: ViewUpdate) {
      if (!update.docChanged && syntaxTree(update.startState) === syntaxTree(update.state)) return;
      // Rendering and up to date: the view was just built, nothing is waiting.
      if (active(update.state) && !update.state.field(docsField).stale) return this.cancel();
      this.cancel();
      this.timer = setTimeout(() => {
        this.timer = null;
        const { state } = this.view;
        if (!active(state)) this.view.dispatch({ effects: setPassive.of(placeComments(state)) });
        else if (state.field(docsField).stale) this.view.dispatch({ effects: rescanDocs.of(null) });
      }, RESCAN_DELAY);
    }
    cancel() {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
    }
    destroy() {
      this.cancel();
    }
  },
);

/** How long edits and parsing must pause before the file is scanned again. */
const RESCAN_DELAY = 300;

/** Every doc comment of the file, as last found. */
function placedComments(state: EditorState): ReadonlyArray<PlacedComment> {
  return active(state) ? state.field(docsField).comments : state.field(passiveDocs);
}

/**
 * The source-mode toggle, beside the source comment the mouse is over, if it is over one
 * that has something to render: one that would render to nothing stays source anyway.
 */
function sourceToggle(state: EditorState): RangeSet<GutterMarker> {
  const at = state.field(hovered);
  const comment = at === null ? null : placedComments(state).find((c) => c.from === at && !c.rendered);
  if (!comment || (!active(state) && !hasContentCached(comment.style, comment.text))) return RangeSet.empty;
  return RangeSet.of([toggleMarker(false).range(comment.line)]);
}

/** The comment whose lines, source or rendered, make up part of the line block `[from, to]`. */
function commentOverlapping(state: EditorState, from: number, to: number): number | null {
  return placedComments(state).find((c) => from <= c.to && to >= c.line)?.from ?? null;
}

/**
 * Follows the mouse over the editor, text and gutters alike, by the line block under it,
 * so a comment's icon shows wherever on its lines the mouse is.
 */
const hoverTracker = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {
      view.dom.addEventListener("mousemove", this.move);
      view.dom.addEventListener("mouseleave", this.leave);
    }
    move = (event: MouseEvent) => {
      const { view } = this;
      if (!placedComments(view.state).length) return;
      const block = view.lineBlockAtHeight(event.clientY - view.documentTop);
      const inside = event.clientY - view.documentTop <= block.bottom && event.clientY >= view.documentTop;
      this.set(inside ? commentOverlapping(view.state, block.from, block.to) : null);
    };
    leave = () => this.set(null);
    set(at: number | null) {
      if (this.view.state.field(hovered) !== at) this.view.dispatch({ effects: hoverDoc.of(at) });
    }
    destroy() {
      this.view.dom.removeEventListener("mousemove", this.move);
      this.view.dom.removeEventListener("mouseleave", this.leave);
    }
  },
);

/** The comment ranges rendered in place of their source, as `[from, to]` offsets. Exported for tests. */
export function renderedRanges(state: EditorState): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  state.field(docsField).decorations.between(0, state.doc.length, (from, to) => void out.push([from, to]));
  return out;
}

const docsField = StateField.define<DocsView>({
  create: build,
  update(value, tr) {
    if (tr.effects.some((e) => e.is(markdownLoaded))) renderCache.clear();
    if (
      tr.reconfigured ||
      tr.effects.some((e) => e.is(toggleRenderedView) || e.is(markdownLoaded) || e.is(relabel) || e.is(rescanDocs))
    )
      return build(tr.state);
    if (tr.docChanged) {
      // A keystroke away from every comment moves them along; the scan waits for a pause.
      if (active(tr.state) && typedOutsideComments(value, tr))
        return {
          decorations: value.decorations.map(tr.changes),
          comments: mapComments(value.comments, tr.changes),
          stale: true,
        };
      return build(tr.state);
    }
    // The parser finishing more of the file can bring comments it had not reached: built
    // at once, so a file opens with the comments on screen rendered, unless keystrokes
    // already have the scan waiting for a pause.
    if (syntaxTree(tr.startState) !== syntaxTree(tr.state)) return value.stale ? value : build(tr.state);
    return value;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
});

const toggleSource = iconAreaSource.of({
  order: 90,
  // Comments left as source: their first line is a text line, which reads these markers.
  // Asked again on every update, so the icon follows the mouse.
  markers: (view) => sourceToggle(view.state),
  // Rendered comments: a block widget is not a text line, and the gutter never looks at
  // `markers` for one, only at this.
  widgetMarker: (view, widget, block) =>
    widget instanceof DocWidget && view.state.field(hovered) === commentOverlapping(view.state, block.from, block.to)
      ? toggleMarker(true)
      : null,
  // The widget markers are asked for only when the gutter redraws, which it must when the
  // mouse moves on, or the language changes.
  lineMarkerChange: (update) =>
    update.startState.field(hovered) !== update.state.field(hovered) ||
    update.transactions.some((tr) => tr.effects.some((e) => e.is(relabel))),
  // A file with doc comments keeps an icon's width while the icon comes and goes, so the
  // text does not shift; it shares the icon area with the run and inheritance icons.
  reserve: (state) => placedComments(state).length > 0,
  mousedown(view, block, event) {
    const target = event.target instanceof Element ? event.target.closest(".cm-openidea-docToggle") : null;
    if (event.button !== 0 || !target) return false;
    // A file that renders none may not have been scanned since its last edit: the flip
    // must land on where its comment starts now.
    const comment = active(view.state)
      ? commentOverlapping(view.state, block.from, block.to)
      : (placeComments(view.state).find((c) => block.from <= c.to && block.to >= c.line)?.from ?? null);
    if (comment === null) return false;
    event.preventDefault();
    view.dispatch({ effects: toggleRenderedView.of(comment) });
    return true;
  },
});

/**
 * Until the Markdown parser has loaded, a comment renders as plain text. It loads the
 * first time the editor renders anything, so an editor that never does never loads it,
 * and each that does waits for it once and then rebuilds.
 */
const markdownReady = ViewPlugin.fromClass(
  class {
    alive = true;
    started = false;
    constructor(readonly view: EditorView) {
      this.start();
    }
    update(update: ViewUpdate) {
      if (!this.started && (update.docChanged || update.transactions.length)) this.start();
    }
    start() {
      if (!active(this.view.state)) return;
      this.started = true;
      void loadMarkdown()
        .then(() => {
          markdownIsLoaded = true;
          if (this.alive) this.view.dispatch({ effects: markdownLoaded.of(null) });
        })
        .catch(() => {});
    }
    destroy() {
      this.alive = false;
    }
  },
);

/**
 * A selection that ends inside a rendered comment shows that comment's source. A click
 * cannot put it there (the widget keeps its events); Find, Go to Line or undo can, and
 * the text they land on must be visible to be edited. The edges are outside: arrow keys
 * stop there on their way past.
 */
const showSourceAtCaret = EditorState.transactionExtender.of((tr: Transaction) => {
  if (!tr.selection) return null;
  const docs = tr.startState.field(docsField, false);
  if (!docs?.comments.length) return null;
  const map = (pos: number, assoc: number) => (tr.docChanged ? tr.changes.mapPos(pos, assoc) : pos);
  const effects = [];
  for (const c of docs.comments) {
    if (!c.rendered) continue;
    const from = map(c.line, 1);
    const to = map(c.end, -1);
    if (tr.selection.ranges.some((r) => r.head > from && r.head < to))
      effects.push(toggleRenderedView.of(map(c.from, 1)));
  }
  return effects.length ? { effects } : null;
});

/** Draws titles and tooltips again when the UI language changes. */
const languageWatcher = ViewPlugin.fromClass(
  class {
    readonly unsubscribe: () => void;
    constructor(view: EditorView) {
      this.unsubscribe = useI18n.subscribe((next, previous) => {
        if (next.locale !== previous.locale || next.texts !== previous.texts) {
          labelEpoch++;
          view.dispatch({ effects: relabel.of(null) });
        }
      });
    }
    destroy() {
      this.unsubscribe();
    }
  },
);

/** Toggle Rendered View at the caret: the comment around it or right above its line. */
export function toggleRenderedViewAtCaret(view: EditorView): boolean {
  const comment = commentAt(view.state, view.state.selection.main.head);
  if (!comment) return false;
  // One with nothing to render would stay source, and its flip would linger to no end.
  if (!isRendered(view.state, comment.from) && !hasContentCached(comment.style, comment.text)) return false;
  view.dispatch({ effects: toggleRenderedView.of(comment.from) });
  return true;
}

/** IDEA's narrowest and (by default) widest rendered comment, DocRendererAppearanceSettings MIN_WIDTH / DEFAULT_MAX_WIDTH. */
const DOC_MIN_WIDTH = 350;
const DOC_MAX_WIDTH = 680;

/**
 * How wide a rendered comment is, its indent included, in a text area `visible` pixels
 * wide: IDEA's DocRenderer.calcWidth. Prose is read best in a column, so a wide editor
 * doesn't stretch it to the edge; a narrow one doesn't squeeze it below 350.
 */
export function docBlockWidth(visible: number): number {
  return Math.min(Math.max(visible, DOC_MIN_WIDTH), DOC_MAX_WIDTH);
}

/**
 * Publishes on the content the width of a rendered comment, `--openidea-doc-width`, from
 * the visible width of the text area (`docBlockWidth`). A block widget is as wide as the
 * content, which without soft wraps is as wide as the longest line, so a rendered comment
 * needs it to wrap where the reader can see.
 * Scrolling leaves it unchanged, so lines are not restyled while scrolling.
 */
const docMetrics = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {
      this.measure();
    }
    update(update: ViewUpdate) {
      if (update.geometryChanged) this.measure();
    }
    measure() {
      this.view.requestMeasure({
        key: this,
        read: (view) => view.scrollDOM.clientWidth - view.contentDOM.offsetLeft,
        write: (width, view) => {
          const style = view.contentDOM.style;
          const value = `${docBlockWidth(Math.floor(width))}px`;
          if (style.getPropertyValue("--openidea-doc-width") !== value)
            style.setProperty("--openidea-doc-width", value);
        },
      });
    }
  },
);

/** An accent inside a comment, quieter than in the code around it. */
const muted = (token: string) => `color-mix(in oklab, var(${token}) 60%, var(--fg-secondary))`;
const guideTone = (token: string) => `color-mix(in oklab, var(${token}) 60%, var(--bg-editor))`;

const docsTheme = EditorView.theme({
  ".cm-openidea-renderedDoc": {
    // No vertical margin: the editor measures a block widget by its border box, so a
    // margin would push every line below it away from its line number.
    margin: "0",
    // The content keeps its whitespace (`pre`); prose reflows instead, so the comment's
    // own line breaks do not carry over and its paragraphs wrap at the comment's width.
    whiteSpace: "normal",
    overflowWrap: "break-word",
    // IDEA's insets: the text starts 14px from the guide's left edge (the 2px guide and 12)
    // and ends 12px before the comment's right edge.
    padding: "4px 12px 6px 12px",
    // The colour scheme's Doc comment guide (DOC_COMMENT_GUIDE).
    borderLeftWidth: "2px",
    borderLeftStyle: "solid",
    borderLeftColor: "var(--border-doc-comment-guide, var(--border))",
    color: "var(--fg-secondary)",
    // The details stack in a narrow comment.
    containerType: "inline-size",
    textWrap: "pretty",
    fontFamily: "var(--font-ui)",
    fontSize: "var(--fs-ui)",
    lineHeight: "20px",
    cursor: "auto",
    WebkitUserSelect: "text",
    userSelect: "text",
  },
  // The guide takes the most severe tone of what the comment warns of.
  ".cm-openidea-renderedDoc:has(.cm-openidea-renderedDocMust-info)": { borderLeftColor: guideTone("--info") },
  ".cm-openidea-renderedDoc:has(.cm-openidea-renderedDocMust-warn)": { borderLeftColor: guideTone("--warning") },
  ".cm-openidea-renderedDoc:has(.cm-openidea-renderedDocMust-bad)": { borderLeftColor: guideTone("--danger") },
  ".cm-openidea-renderedDocSummary": {
    marginBottom: "2px",
    color: "var(--fg-editor)",
    fontSize: "14px",
    fontWeight: "600",
  },
  ".cm-openidea-renderedDoc p": { margin: "0" },
  ".cm-openidea-renderedDoc blockquote": { margin: "0", paddingLeft: "var(--space-3)" },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDocBody > * + *, .cm-openidea-renderedDoc .cm-openidea-renderedDocText > * + p, .cm-openidea-renderedDoc .cm-openidea-renderedDocText > * + pre":
    {
      marginTop: "var(--space-2)",
    },
  ".cm-openidea-renderedDoc a": { color: muted("--link"), textDecoration: "none" },
  ".cm-openidea-renderedDoc a:hover": { textDecoration: "underline", textUnderlineOffset: "3px" },
  ".cm-openidea-renderedDoc code": {
    fontFamily: "var(--font-mono)",
    fontSize: "var(--fs-small)",
    color: "var(--fg-editor)",
  },
  ".cm-openidea-renderedDoc a code": { color: "inherit" },
  // As specific as the code rule it must beat, or a link takes the plain code colour.
  ".cm-openidea-renderedDoc code.cm-openidea-docLink": { color: muted("--link") },
  ".cm-openidea-renderedDoc code[data-doc-link-target]": { cursor: "pointer" },
  ".cm-openidea-renderedDoc code[data-doc-link-target]:hover": { textDecoration: "underline" },
  ".cm-openidea-renderedDoc code.cm-openidea-docType": { color: "var(--fg-muted)" },
  ".cm-openidea-renderedDoc code.cm-openidea-renderedDoc-name": { color: muted("--syn-constant") },
  ".cm-openidea-renderedDoc code.cm-openidea-renderedDoc-number": { color: muted("--syn-number") },
  ".cm-openidea-renderedDoc code.cm-openidea-renderedDoc-keyword": { color: muted("--syn-keyword") },
  ".cm-openidea-renderedDoc code.cm-openidea-renderedDoc-string": { color: muted("--syn-string") },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDoc-good": { color: muted("--success") },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDoc-warn": { color: muted("--warning") },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDoc-bad": { color: muted("--danger") },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDoc-info": { color: muted("--info") },
  ".cm-openidea-renderedDoc pre": {
    margin: "0",
    whiteSpace: "pre",
    padding: "6px var(--space-3)",
    overflowX: "auto",
    borderRadius: "var(--radius-tab)",
    background: "var(--bg-elev)",
    fontSize: "var(--fs-small)",
    lineHeight: "20px",
  },
  ".cm-openidea-renderedDoc ul, .cm-openidea-renderedDoc ol": {
    margin: "0",
    padding: "0 0 0 var(--space-4)",
  },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDocBody > * + ul, .cm-openidea-renderedDoc .cm-openidea-renderedDocBody > * + ol":
    { marginTop: "var(--space-1)" },
  ".cm-openidea-renderedDoc li": { paddingLeft: "var(--space-1)" },
  ".cm-openidea-renderedDoc li + li": { marginTop: "2px" },
  ".cm-openidea-renderedDoc li::marker": { color: "var(--fg-muted)" },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDocHeading, .cm-openidea-renderedDoc .cm-openidea-renderedDocBody > * + .cm-openidea-renderedDocHeading":
    {
      margin: "var(--space-3) 0 2px",
      color: "var(--fg-editor)",
      fontSize: "var(--fs-ui)",
      fontWeight: "600",
    },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDocHeading:first-child": { marginTop: "0" },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDocBody > .cm-openidea-renderedDocHeading + *": { marginTop: "0" },
  ".cm-openidea-renderedDocKnow": {
    display: "grid",
    rowGap: "var(--space-1)",
    margin: "var(--space-2) 0 var(--space-3)",
  },
  ".cm-openidea-renderedDocKnow:first-child": { marginTop: "0" },
  ".cm-openidea-renderedDocKnow:last-child": { marginBottom: "0" },
  ".cm-openidea-renderedDocMust": {
    display: "grid",
    gridTemplateColumns: "16px minmax(0, 1fr)",
    columnGap: "var(--space-3)",
    padding: "var(--space-2) var(--space-3)",
    borderRadius: "var(--radius-tab)",
  },
  ".cm-openidea-renderedDocMust > svg": { marginTop: "2px", opacity: "0.85" },
  ".cm-openidea-renderedDocMustBody": { gridColumn: "2" },
  ".cm-openidea-renderedDocMust-warn": { background: "color-mix(in oklab, var(--warning) 11%, var(--bg-editor))" },
  ".cm-openidea-renderedDocMust-bad": { background: "color-mix(in oklab, var(--danger) 12%, var(--bg-editor))" },
  ".cm-openidea-renderedDocMust-info": { background: "color-mix(in oklab, var(--info) 12%, var(--bg-editor))" },
  ".cm-openidea-renderedDocKind": { fontSize: "var(--fs-small)", fontWeight: "600" },
  ".cm-openidea-renderedDocFirst": { color: "var(--fg-strong)", fontWeight: "500" },
  ".cm-openidea-renderedDocFirst code": { fontSize: "var(--fs-ui)", fontWeight: "500" },
  ".cm-openidea-renderedDocFacts": {
    display: "grid",
    // The names take their own width, but never leave the text without room.
    gridTemplateColumns: "80px fit-content(45%) minmax(0, 1fr)",
    columnGap: "var(--space-3)",
    rowGap: "var(--space-1)",
    alignItems: "baseline",
    margin: "var(--space-3) 0 0",
  },
  ".cm-openidea-renderedDocFacts + .cm-openidea-renderedDocFacts": { marginTop: "var(--space-2)" },
  ".cm-openidea-renderedDocFacts:first-child, .cm-openidea-renderedDocKnow + .cm-openidea-renderedDocFacts": {
    marginTop: "0",
  },
  ".cm-openidea-renderedDocLabel": { gridColumn: "1", color: "var(--fg-muted)", fontSize: "var(--fs-small)" },
  ".cm-openidea-renderedDocName": { gridColumn: "2", minWidth: "64px", overflowWrap: "anywhere" },
  ".cm-openidea-renderedDocFacts > dd": { gridColumn: "3", minWidth: "0", margin: "0" },
  ".cm-openidea-renderedDocFacts > dd.cm-openidea-renderedDocWide": { gridColumn: "2 / -1" },
  "@container (max-width: 420px)": {
    ".cm-openidea-renderedDocFacts": { gridTemplateColumns: "fit-content(45%) minmax(0, 1fr)" },
    ".cm-openidea-renderedDocLabel": { gridColumn: "1 / -1" },
    ".cm-openidea-renderedDocName": { gridColumn: "1", minWidth: "0" },
    ".cm-openidea-renderedDocFacts > dd": { gridColumn: "2" },
    ".cm-openidea-renderedDocFacts > dd.cm-openidea-renderedDocWide": { gridColumn: "1 / -1" },
  },
  ".cm-openidea-renderedDocSheet": {
    borderRadius: "var(--radius-tab)",
    background: "var(--bg-elev)",
    overflowX: "auto",
  },
  ".cm-openidea-renderedDoc .cm-openidea-renderedDocBody > * + .cm-openidea-renderedDocSheet": {
    marginTop: "var(--space-3)",
  },
  ".cm-openidea-renderedDocSheet table": { width: "100%", borderCollapse: "collapse" },
  ".cm-openidea-renderedDocSheet th": {
    padding: "6px var(--space-3) var(--space-1)",
    color: "var(--fg-muted)",
    fontSize: "var(--fs-small)",
    fontWeight: "400",
    textAlign: "start",
  },
  ".cm-openidea-renderedDocSheet td": { padding: "var(--space-1) var(--space-3)" },
  ".cm-openidea-renderedDocSheet tr + tr td, .cm-openidea-renderedDocSheet thead + tbody td": {
    borderTop: "1px solid var(--bg-hover)",
  },
  ".cm-openidea-renderedDocInherited:not(:first-child)": { marginTop: "var(--space-2)" },
  ".cm-openidea-renderedDocFrom": {
    marginTop: "var(--space-3)",
    fontSize: "var(--fs-small)",
    color: "var(--fg-muted)",
  },
  ".cm-openidea-renderedDocFrom:first-child": { marginTop: "0" },
  ".cm-openidea-docToggle": {
    // At the comment's first line, at the right of the icon area (IDEA aligns it right).
    alignSelf: "flex-start",
    marginLeft: "auto",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    // An icon's width, like the other icons of the area, so showing it doesn't widen the area.
    width: "var(--openidea-gutter-icon-size, 14px)",
    height: "var(--openidea-editor-line-height, var(--lh-code))",
    padding: "0",
    border: "none",
    background: "none",
    color: "var(--fg-muted)",
    cursor: "pointer",
  },
  ".cm-openidea-docToggle:hover": { color: "var(--fg-strong)" },
});

/** Installed always; a file without doc comments gets no column and no decorations. */
export const renderedDocsExtension: Extension = [
  flipped,
  docsField,
  passiveDocs,
  deferredScanner,
  hovered,
  hoverTracker,
  showSourceAtCaret,
  toggleSource,
  markdownReady,
  languageWatcher,
  docMetrics,
  spaceWidth,
  docsTheme,
];

/**
 * Semantic highlighting: `lsp_semantic_tokens` → mark decorations with
 * `cm-sem-*` classes (styled with the --syn-* tokens) layered over the Lezer
 * highlighting. The view requests tokens as soon as it opens; edits refresh
 * them after a debounce, and existing marks are mapped through the changes.
 * In a long file the lines on screen are asked for before the whole file.
 * A server that can't send the whole file (gopls refuses files over 100 KB,
 * Roslyn answers ranges only) answers `byRange`: the lines on screen are asked
 * for as they come into view.
 *
 * Semantic highlighting (Color Scheme › Language Defaults, IDEA's rainbow
 * identifiers): local variables and parameters additionally get
 * `cm-sem-rainbow-<n>`, `n` derived from the name, so one name keeps one
 * colour (`--syn-rainbow-<n>`) throughout the file.
 *
 * Language-specific behaviour lives in the `python/` and `php/` folders,
 * registered into `languages.ts`; everything here is language-agnostic.
 */
import { syntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
} from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { shownAgain, type EditorDocContext } from "@/editor/api";
import { commands, isCancelled, nextRequestId, type RequestId, type SemanticTokens } from "@/platform/ipc";
import { editorPrefs } from "@/platform/editorSettings";
import { debounce, docOf, isUnavailable, lspRequest } from "../lsp";
import { featureBackoff, onLspRefresh, onServerSettled } from "../availability";
import { offsetToPos } from "../positions";
import {
  ensureLanguageSemantics,
  languageSemantics,
  onLanguageSemanticsChanged,
  type LanguageSemantics,
  type SemanticRange,
  type SemanticToken,
} from "./languages";
import { previewHighlights } from "@/editor/core/cm/renderLineContent";
import { highlightingLevelOf, setHighlightingLevel } from "@/editor/core/cm/localAppearance";

// Language folders register their semantics on first use; lookups elsewhere go
// through the re-exported `languageSemantics`, which loads the language's module.
export { languageSemantics } from "./languages";

const semanticBackoff = featureBackoff();

const TYPE_CLASS: Record<string, string> = {
  type: "type",
  class: "type",
  enum: "type",
  interface: "type",
  struct: "type",
  typeAlias: "type",
  builtinType: "type",
  selfTypeKeyword: "keyword",
  typeParameter: "typeParameter",
  function: "function",
  method: "function",
  // typescript-language-server passes tsserver's name for methods through (vtsls renames it `method`).
  member: "function",
  macro: "macro",
  decorator: "annotation",
  // jdtls extensions
  annotation: "annotation",
  annotationMember: "function",
  record: "type",
  recordComponent: "property",
  attribute: "annotation",
  // Roslyn extensions
  recordClass: "type",
  recordStruct: "type",
  delegate: "type",
  extensionMethod: "function",
  field: "property",
  constant: "constant",
  enumMember: "constant",
  property: "property",
  parameter: "parameter",
  variable: "variable",
  namespace: "namespace",
  lifetime: "annotation",
  selfParameter: "self",
  clsParameter: "self",
  // rust-analyzer's `self`: RustRover colours the self parameter as a keyword.
  selfKeyword: "keyword",
};

const MODIFIER_CLASS: Record<string, string> = {
  deprecated: "deprecated",
  static: "static",
  mutable: "mutable",
  declaration: "declaration",
  definition: "declaration",
  defaultLibrary: "builtin",
  global: "global",
  selfParameter: "self",
  byteString: "python-bytes",
  escapeSequence: "python-escape",
  formatSpecifier: "python-format",
  formatPlaceholder: "python-format",
};

/** Number of `--syn-rainbow-<n>` colours (IDEA's five semantic highlighting colours). */
export const RAINBOW_COLORS = 5;

/** Stable 1-based palette index of an identifier (FNV-1a over its UTF-16 units). */
export function rainbowIndex(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % RAINBOW_COLORS) + 1;
}

/** Locals and parameters only: no fields, statics, constants, library or `self` names. */
const RAINBOW_TYPES = new Set(["variable", "parameter"]);
const NOT_LOCAL = new Set(["static", "constant", "defaultLibrary", "global", "classScope", "fileScope"]);

/** A name being typed parses as a zero-width recovery node, and a mark decoration may not be empty. */
const nonEmpty = (r: { from: number; to: number }) => r.from < r.to;

function rangeCoverage(ranges: Array<{ from: number; to: number }>) {
  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  const ends: number[] = [];
  for (const r of ranges) ends.push(Math.max(ends.at(-1) ?? 0, r.to));
  return (from: number, to: number) => {
    let low = 0,
      high = ranges.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (ranges[mid]!.from <= from) low = mid + 1;
      else high = mid;
    }
    return low > 0 && ends[low - 1]! >= to;
  };
}

/** Decodes absolute `[line, col, len, type, modifiers]` quintuples into styled ranges. */
export function semanticRanges(
  doc: Text,
  tokens: SemanticTokens,
  rainbow = false,
  language?: string,
  tree?: Tree,
): SemanticRange[] {
  const semantics = languageSemantics(language);
  const symbols = semantics?.symbolKinds && tree ? semantics.symbolKinds(tree, doc) : undefined;
  const format = editorPrefs().docstringFormat;
  const syntax = semantics?.syntaxRanges && tree ? semantics.syntaxRanges(tree, doc, symbols ?? new Map(), format) : [];
  const covered = rangeCoverage(syntax);
  const kindOf = symbols ? (from: number, to: number) => symbols.get(`${from}:${to}`) : undefined;
  const server = serverTokenRanges(doc, tokens, rainbow, semantics, tree, kindOf);
  const out = server.marks.filter((r) => !covered(r.from, r.to));
  if (semantics?.fallbackRanges && tree) {
    const serverCovered = rangeCoverage(server.extents);
    out.push(
      ...semantics
        .fallbackRanges(
          tree,
          doc,
          rainbow ? (name) => `cm-sem-rainbow-${rainbowIndex(name)}` : undefined,
          symbols ?? new Map(),
        )
        .filter((r) => !covered(r.from, r.to) && !serverCovered(r.from, r.to)),
    );
  }
  out.push(...syntax);
  return out.filter(nonEmpty).sort((a, b) => a.from - b.from || a.to - b.to);
}

interface ServerTokenRanges {
  /** Styled server marks, before syntax coverage; their `source` is undefined. */
  marks: SemanticRange[];
  /** Geometry of every valid token seen, for `fallbackRanges` coverage. */
  extents: Array<{ from: number; to: number }>;
}

/**
 * The marks `semanticRanges` gives `tokens`, with `kindOf` resolving each identifier's kind and `windows`
 * (whole lines) leaving out the tokens of other lines.
 */
function serverTokenRanges(
  doc: Text,
  tokens: SemanticTokens,
  rainbow: boolean,
  semantics: LanguageSemantics | undefined,
  tree: Tree | undefined,
  kindOf: ((from: number, to: number) => string | undefined) | undefined,
  windows?: ReadonlyArray<{ from: number; to: number }>,
): ServerTokenRanges {
  const marks: SemanticRange[] = [];
  const extents: Array<{ from: number; to: number }> = [];
  const { data, tokenTypes, tokenModifiers } = tokens;
  // Servers with a `local` modifier (TypeScript) tell module-level variables apart.
  const marksLocals = tokenModifiers.includes("local");
  const rows = windows?.map((w) => [doc.lineAt(w.from).number - 1, doc.lineAt(w.to).number - 1] as const);
  for (let i = 0; i + 4 < data.length; i += 5) {
    const line = data[i]!,
      col = data[i + 1]!,
      len = data[i + 2]!,
      typeIdx = data[i + 3]!,
      mods = data[i + 4]!;
    if (line >= doc.lines || len <= 0) continue;
    if (rows && !rows.some(([first, last]) => line >= first && line <= last)) continue;
    const l = doc.line(line + 1);
    const from = l.from + Math.min(col, l.length);
    const to = Math.min(from + len, l.to);
    if (from >= to) continue;
    const type = tokenTypes[typeIdx] ?? "";
    const kind = kindOf?.(from, to);
    const names: string[] = [];
    for (let b = 0; b < tokenModifiers.length; b++) if (mods & (1 << b)) names.push(tokenModifiers[b]!);
    const classes: string[] = [];
    let base = Object.hasOwn(TYPE_CLASS, type) ? TYPE_CLASS[type] : undefined;
    // jdtls marks constructors as a class with a `constructor` modifier; IDEA colours them as methods.
    if (names.includes("constructor")) base = "function";
    const constant =
      names.includes("constant") || (type === "variable" && names.includes("readonly") && names.includes("static"));
    if (constant && (type === "variable" || type === "property")) base = "constant";
    if (base && base !== "variable") classes.push(`cm-sem-${base}`);
    // `hasOwn`: servers send names like `constructor` (jdtls) that `Object.prototype` also has.
    for (const n of names) if (Object.hasOwn(MODIFIER_CLASS, n)) classes.push(`cm-sem-${MODIFIER_CLASS[n]}`);
    const token: SemanticToken = { type, modifiers: names, kind, classes, marksLocals, from, doc, tree };
    semantics?.tokenClasses?.(token);
    const local =
      rainbow &&
      token.local !== false &&
      !constant &&
      !names.includes("selfParameter") &&
      !names.some((n) => NOT_LOCAL.has(n)) &&
      (semantics?.isLocal
        ? semantics.isLocal({ type, modifiers: names, kind })
        : RAINBOW_TYPES.has(type) && (type === "parameter" || !marksLocals || names.includes("local")));
    extents.push({ from, to });
    if (!classes.length && !local) continue;
    if (local) classes.push(`cm-sem-rainbow-${rainbowIndex(doc.sliceString(from, to))}`);
    marks.push({ from, to, className: classes.join(" ") });
  }
  return { marks, extents };
}

const markCache = new Map<string, Decoration>();
const markFor = (cls: string, source?: SemanticRange["source"]) => {
  const key = `${source ?? "semantic"}:${cls}`;
  let m = markCache.get(key);
  if (!m) markCache.set(key, (m = Decoration.mark({ class: cls, languageSyntax: source !== undefined })));
  return m;
};

// A server mark also remembers its spelling so edits can invalidate it. Share the mark, never
// its positions, and only within this pass: file contents must not enter the global mark cache.
function serverMarks(doc: Text) {
  const byStyle = new Map<string, Map<string, Decoration>>();
  // Bound the scratch space for generated files full of distinct names or long literals.
  let remaining = 2_048;
  return ({ className, from, to }: SemanticRange) => {
    const symbol = doc.sliceString(from, to);
    let symbols = byStyle.get(className);
    let mark = symbols?.get(symbol);
    if (!mark) {
      mark = Decoration.mark({ class: className, symbol });
      if (remaining && symbol.length <= 128) {
        if (!symbols) byStyle.set(className, (symbols = new Map()));
        symbols.set(symbol, mark);
        remaining--;
      }
    }
    return mark.range(from, to);
  };
}

/**
 * The marks of `semanticRanges`; server marks carry their text (`symbol`), so a later
 * syntax pass keeps only those whose text is unchanged.
 */
export function semanticMarks(
  doc: Text,
  tokens: SemanticTokens | null,
  rainbow: boolean,
  language: string | undefined,
  tree: Tree,
): DecorationSet {
  const ranges = semanticRanges(
    doc,
    tokens ?? { data: [], tokenTypes: [], tokenModifiers: [] },
    rainbow,
    language,
    tree,
  );
  const serverMark = serverMarks(doc);
  return Decoration.set(
    ranges.map((r) => (r.source ? markFor(r.className, r.source).range(r.from, r.to) : serverMark(r))),
    true,
  );
}

/** Replaces the semantic marks of a view with `semanticState` (see `revision.ts`). */
export const setSemantic = StateEffect.define<DecorationSet>();

const semanticField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) if (e.is(setSemantic)) return e.value;
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
});

/** The semantic marks the editor shows over the syntax colours (empty without semantic highlighting). */
export function semanticHighlights(state: EditorState): DecorationSet {
  return state.field(semanticField, false) ?? Decoration.none;
}

/** Files longer than this get the semantic colours of the lines on screen before the whole file's. */
const VISIBLE_FIRST_LINES = 400;

/**
 * After an edit to a file longer than this, the server is asked for the colours of the lines on
 * screen first (`semanticTokens/range`): Roslyn answers a screenful several times sooner than a
 * whole file. The whole file follows once typing pauses.
 */
const RANGE_AFTER_EDIT_LINES = 120;
/** Lines above and below the screen that the colours asked for after an edit cover too. */
const RANGE_MARGIN_LINES = 30;
/** After the last keystroke, how long until the colours of the lines on screen are asked for. */
const EDIT_MS = 250;
/** After the last keystroke, how long until the whole file's colours are asked for. */
const IDLE_MS = 1500;
/** Waits before asking again after a request failed (a timeout while the server loads). */
const RETRY_MS = [1000, 3000, 8000, 20000];

/** Lines asked for above and below the visible ones when a server answers the document by range. */
const RANGE_MARGIN = 100;

/** The first and last of the lines `from..to` (0-based, inclusive) that `asked` doesn't cover, or null. */
export function missingLines(
  asked: ReadonlyArray<[number, number]>,
  from: number,
  to: number,
): [number, number] | null {
  const covered = (line: number) => asked.some(([a, b]) => a <= line && line <= b);
  let first = from;
  while (first <= to && covered(first)) first++;
  if (first > to) return null;
  let last = to;
  while (covered(last)) last--;
  return [first, last];
}

/** `into` with its tokens on lines `first..last` replaced by `answer`'s there, mapped onto `into`'s legend. */
export function mergeRangeTokens(into: SemanticTokens, answer: SemanticTokens, first: number, last: number) {
  const index = (names: string[], name: string) => {
    const i = names.indexOf(name);
    return i >= 0 ? i : names.push(name) - 1;
  };
  const types = answer.tokenTypes.map((t) => index(into.tokenTypes, t));
  const modifiers = answer.tokenModifiers.map((m) => index(into.tokenModifiers, m));
  const data: number[] = [];
  for (let i = 0; i + 4 < into.data.length; i += 5)
    if (into.data[i]! < first || into.data[i]! > last) data.push(...into.data.slice(i, i + 5));
  const d = answer.data;
  for (let i = 0; i + 4 < d.length; i += 5) {
    if (d[i]! < first || d[i]! > last) continue;
    let bits = 0;
    for (let b = 0; b < modifiers.length; b++)
      if (d[i + 4]! & (1 << b) && modifiers[b]! < 32) bits |= 1 << modifiers[b]!;
    data.push(d[i]!, d[i + 1]!, d[i + 2]!, types[d[i + 3]!] ?? d[i + 3]!, bits);
  }
  into.data = data;
}

/** After the last edit, how long until the whole file's syntax colours are recomputed (see `rangesIn`). */
const SETTLE_MS = 300;
/** More separate edited places than this (Replace All, many carets) are recomputed with the whole file at once. */
const MAX_WINDOWS = 8;
/** Files shorter than this settle with one synchronous pass (see `settlePass`). */
const SETTLE_SLICE_MIN = 20_000;
/** Settle slices walk about this many characters of the document at a time (see `settlePass`). */
const SETTLE_SLICE_CHARS = 30_000;

/** `ranges` grown to whole lines, sorted and merged. */
function lineWindows(doc: Text, ranges: ReadonlyArray<{ from: number; to: number }>) {
  const lines = ranges
    .map((r) => ({
      from: doc.lineAt(Math.min(r.from, doc.length)).from,
      to: doc.lineAt(Math.min(Math.max(r.from, r.to), doc.length)).to,
    }))
    .sort((a, b) => a.from - b.from);
  const out: Array<{ from: number; to: number }> = [];
  for (const r of lines) {
    const last = out.at(-1);
    if (last && r.from <= last.to + 1) last.to = Math.max(last.to, r.to);
    else out.push(r);
  }
  return out;
}

/** `ranges` sorted and merged where they overlap. */
function mergeRanges(ranges: ReadonlyArray<{ from: number; to: number }>) {
  const out: Array<{ from: number; to: number }> = [];
  for (const r of [...ranges].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = out.at(-1);
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else out.push({ from: r.from, to: r.to });
  }
  return out;
}

/** Whether two server answers carry the same tokens. */
function sameTokens(a: SemanticTokens | null, b: SemanticTokens | null): boolean {
  if (!a || !b) return a === b;
  const same = (x: readonly unknown[], y: readonly unknown[]) => x.length === y.length && x.every((v, i) => v === y[i]);
  return same(a.data, b.data) && same(a.tokenTypes, b.tokenTypes) && same(a.tokenModifiers, b.tokenModifiers);
}

const semanticPlugin = ViewPlugin.fromClass(
  class {
    private refresh = debounce(() => void this.run(), 600);
    private afterEdit = debounce(() => void this.runVisible(), EDIT_MS);
    private whenIdle = debounce(() => void this.run(), IDLE_MS);
    private retryTimer: ReturnType<typeof setTimeout> | undefined;
    /** Failed requests in a row, for the wait before the next one. */
    private failures = 0;
    /** A request was skipped while the view was hidden: it is made when the view shows again. */
    private skipped = false;
    /** The server has answered the whole file at least once. */
    private answered = false;
    /** The request for the lines on screen that is on its way: the next one waits for it. */
    private visibleRequest: RequestId | null = null;
    private settle = debounce(() => {
      if (!this.destroyed) this.settlePass(this.view.state.doc);
    }, SETTLE_MS);
    /** Changed ranges (in the current document) waiting for `refreshWindows`; null when none is queued. */
    private pending: Array<{ from: number; to: number }> | null = null;
    /** Whether the queued ranges come from an edit or a new tree, which restart the wait for `settle`. */
    private pendingEdit = false;
    /** Lines off screen may still have mapped marks: `settle` has not run since the last windowed pass. */
    private unsettled = false;
    private offReady: () => void;
    private offSettled: () => void;
    private offSemantics: () => void;
    private rainbow = editorPrefs().semanticHighlighting;
    private dimInactive = editorPrefs().dimInactiveCode;
    private docstringFormat = editorPrefs().docstringFormat;
    /** Last answer, re-decorated without a request when Semantic highlighting is toggled. */
    private last: { doc: Text; tokens: SemanticTokens | null } | null = null;
    /** Inputs of the last whole-file `decorate` computation, so a repeated call with the same answer skips it. */
    private decorated: {
      doc: Text;
      tokens: SemanticTokens | null;
      tree: Tree;
      rainbow: boolean;
      docstringFormat: string;
      semantics: LanguageSemantics | undefined;
    } | null = null;
    /**
     * The text whose parse-tree colours are all shown, or will be once the settle pass under way ends. Null after
     * an edit, a new tree or a changed setting, until a pass covers the whole file again.
     */
    private coloured: Text | null = null;
    /** Generation of the sliced settle pass; an edit, a new tree or a new answer cancels the pending slices. */
    private sliceToken = 0;
    private destroyed = false;
    private tree: Tree | null = null;
    private semantics: LanguageSemantics | undefined;
    /** Edited ranges (in the current document) whose server marks `checkEdited` has yet to check; null when none. */
    private edited: Array<{ from: number; to: number }> | null = null;
    /** A whole-file `refreshSyntax` is queued; a later edit that would not need one still runs it. */
    private wholeQueued = false;
    /** Edited ranges (in the current document) since the last whole-file answer, for a windowed server apply. */
    private editRanges: Array<{ from: number; to: number }> | null = null;
    /** An answer shown in the edited and visible lines whose slices for the rest of the file have not all run. */
    private unspread: { doc: Text; tokens: SemanticTokens } | null = null;
    /** The tokens of a document the server answers by range, and the lines (0-based, inclusive) asked so far. */
    private ranged: { doc: Text; tokens: SemanticTokens; lines: Array<[number, number]> } | null = null;
    /** The range request in flight: one at a time, so fast scrolling doesn't pile them up. */
    private rangeRequest: RequestId | null = null;
    private fetchRanges = debounce(() => void this.fetchRange(), 100);
    constructor(private view: EditorView) {
      this.semantics = languageSemantics(docOf(view)?.language);
      queueMicrotask(() => {
        if (!this.destroyed) this.decorate(this.view.state.doc, null);
      });
      this.offReady = onLspRefresh("semanticTokens", () => this.refreshWhole());
      // A server whose request timed out while it was loading the project
      // (`csharp-ls: textDocument/semanticTokens/full timed out`) sends no
      // `workspace/semanticTokens/refresh` when the load ends; ask once its
      // long busy spell settles, like the other background features do.
      this.offSettled = onServerSettled(() => this.refreshWhole());
      // The language's parse-tree rules may arrive after this view opened (its module is lazy).
      this.offSemantics = onLanguageSemanticsChanged(() => {
        if (this.destroyed) return;
        const semantics = languageSemantics(docOf(this.view)?.language);
        if (semantics === this.semantics) return;
        this.semantics = semantics;
        this.editRanges = null;
        if (!semantics) return;
        const last = this.last;
        if (last && last.doc === this.view.state.doc) this.decorate(last.doc, last.tokens);
        else this.refreshSyntax(this.view.state.doc);
      });
      // Requests semantic tokens while the view opens, those on screen first in a long file.
      // Later refreshes still use the debounced `refresh`.
      void this.run(true);
    }
    update(u: ViewUpdate) {
      const tree = syntaxTree(u.state);
      const semantics = languageSemantics(docOf(this.view)?.language);
      // The parser and the document's language are reconfigured in separate transactions.
      const switched = semantics !== this.semantics;
      this.semantics = semantics;
      if (switched) this.editRanges = null;
      if (this.skipped && (shownAgain(u) || this.view.dom.isConnected)) {
        this.skipped = false;
        this.refresh();
      }
      // The answer in flight is for text that is gone; `run` starts over once the edits settle.
      if (u.docChanged) {
        this.cancelRange();
        this.sliceToken++;
      } else if (u.viewportChanged && this.ranged) this.fetchRanges();
      if (u.docChanged || tree !== this.tree || switched) {
        this.tree = tree;
        this.sliceToken++;
        this.coloured = null;
        // A new parse tree alone changes no server colours once the server has answered: the
        // syntax passes below redo theirs.
        if (switched) this.refresh();
        else if (u.docChanged) this.serverColoursAfterEdit();
        else if (!this.answered) this.refresh();
        const edited =
          switched ||
          semantics?.rangesIn ||
          semantics?.syntaxRanges ||
          semantics?.fallbackRanges ||
          this.wholeQueued ||
          highlightingLevelOf(u.state) === "none"
            ? null
            : this.editedRanges(u);
        if (semantics?.rangesIn && !switched) {
          // Recompute the lines on screen and those edited; the rest of the file waits for a pause.
          const queued = this.pending !== null;
          const ranges = (this.pending ?? []).map((r) => ({
            from: u.changes.mapPos(r.from, -1),
            to: u.changes.mapPos(r.to, 1),
          }));
          const reach = semantics.rangesReach ?? 0;
          const end = u.state.doc.length;
          const changed: Array<{ from: number; to: number }> = [];
          u.changes.iterChangedRanges((_fromA, _toA, from, to) => {
            const range = { from, to: Math.min(end, to + reach) };
            ranges.push(range);
            changed.push(range);
          });
          this.pending = ranges;
          this.pendingEdit = true;
          if (!queued) queueMicrotask(() => this.refreshWindows());
          if (u.docChanged) {
            const edits = (this.editRanges ?? []).map((r) => ({
              from: u.changes.mapPos(r.from, -1),
              to: u.changes.mapPos(r.to, 1),
            }));
            this.editRanges = mergeRanges([...edits, ...changed]);
          }
        } else if (edited) {
          // Without parse-tree colours only the server marks an edit changed can go, and only there.
          const queued = this.edited !== null;
          this.edited = edited;
          if (!queued) queueMicrotask(() => this.checkEdited());
        } else {
          this.wholeQueued = true;
          this.edited = null;
          const doc = u.state.doc;
          queueMicrotask(() => {
            if (!this.destroyed && this.view.state.doc === doc) this.refreshSyntax(doc);
          });
        }
      } else if (u.viewportChanged && this.unsettled && this.pending === null) {
        // Lines scrolled into view before the pause get their colours now.
        this.pending = [];
        queueMicrotask(() => this.refreshWindows());
      }
      const rainbow = editorPrefs().semanticHighlighting;
      const dimInactive = editorPrefs().dimInactiveCode;
      const docstringFormat = editorPrefs().docstringFormat;
      // The None highlighting level takes the semantic colouring out too; coming back
      // re-decorates from the cached answer without a new request.
      if (u.transactions.some((tr) => tr.effects.some((e) => e.is(setHighlightingLevel)))) {
        this.editRanges = null;
        const last = this.last;
        queueMicrotask(() => {
          if (this.destroyed) return;
          if (last && last.doc === this.view.state.doc) this.decorate(last.doc, last.tokens);
          else {
            this.coloured = null;
            this.refresh();
          }
        });
        return;
      }
      if (rainbow === this.rainbow && dimInactive === this.dimInactive && docstringFormat === this.docstringFormat)
        return;
      this.rainbow = rainbow;
      this.dimInactive = dimInactive;
      this.docstringFormat = docstringFormat;
      this.editRanges = null;
      const last = this.last;
      // Settings arrive as a compartment reconfiguration; no dispatching inside an update.
      if (last && last.doc === u.state.doc)
        queueMicrotask(() => {
          if (!this.destroyed && this.view.state.doc === last.doc) this.decorate(last.doc, last.tokens);
        });
      else {
        this.coloured = null;
        this.refresh();
      }
    }
    /** A server-requested refresh or a busy spell ending decorates the whole file, as opening it does. */
    private refreshWhole() {
      this.editRanges = null;
      this.refresh();
    }
    /** After an edit: the lines on screen soon in a long file, the whole file once typing pauses. */
    serverColoursAfterEdit() {
      clearTimeout(this.retryTimer);
      if (this.view.state.doc.lines > RANGE_AFTER_EDIT_LINES) {
        this.afterEdit();
        this.whenIdle();
      } else {
        this.afterEdit.cancel();
        this.whenIdle.cancel();
        this.refresh();
      }
    }
    /**
     * `refreshSyntax` limited to the queued ranges and the viewport, through `rangesIn`: there the marks come out
     * as the whole-file pass would make them. Lines outside keep their mapped marks until `settle` runs it.
     */
    refreshWindows() {
      const ranges = this.pending;
      const edit = this.pendingEdit;
      this.pending = null;
      this.pendingEdit = false;
      if (this.destroyed || !ranges) return;
      const state = this.view.state;
      const doc = state.doc;
      const semantics = languageSemantics(docOf(this.view)?.language);
      const windows = lineWindows(doc, [...ranges, this.view.viewport]);
      if (
        !semantics?.rangesIn ||
        highlightingLevelOf(state) === "none" ||
        windows.length > MAX_WINDOWS ||
        windows.reduce((n, w) => n + w.to - w.from, 0) > doc.length / 2
      ) {
        this.settle.cancel();
        this.refreshSyntax(doc);
        return;
      }
      const tree = syntaxTree(state);
      let deco = state.field(semanticField);
      const { syntax, fallback } = semantics.rangesIn(
        tree,
        doc,
        windows,
        this.rainbow ? (name) => `cm-sem-rainbow-${rainbowIndex(name)}` : undefined,
        editorPrefs().docstringFormat,
      );
      for (const w of windows) deco = this.applyWindowRanges(deco, doc, w, syntax, fallback);
      this.view.dispatch({ effects: setSemantic.of(deco) });
      this.unsettled = true;
      if (edit) this.settle();
    }
    /**
     * `deco` with window `w`'s parse-tree marks replaced by a fresh pass: shown `syntax` ranges win, the
     * `fallback` fills what neither they nor the server tokens already shown there cover.
     */
    private applyWindowRanges(
      deco: DecorationSet,
      doc: Text,
      w: { from: number; to: number },
      syntax: SemanticRange[],
      fallback: SemanticRange[],
    ): DecorationSet {
      const touches = (r: { from: number; to: number }) => r.from <= w.to && r.to >= w.from;
      const shown = syntax.filter((r) => nonEmpty(r) && touches(r));
      const covered = rangeCoverage([...shown]);
      const keep = (from: number, to: number, d: Decoration) =>
        !d.spec.languageSyntax && !covered(from, to) && d.spec.symbol === doc.sliceString(from, to);
      const retained: Array<{ from: number; to: number }> = [];
      deco.between(w.from, w.to, (from, to, d) => {
        if (keep(from, to, d)) retained.push({ from, to });
      });
      const retainedCovered = rangeCoverage(retained);
      const add: Range<Decoration>[] = shown.map((r) => markFor(r.className, r.source).range(r.from, r.to));
      for (const r of fallback)
        if (nonEmpty(r) && touches(r) && !covered(r.from, r.to) && !retainedCovered(r.from, r.to))
          add.push(markFor(r.className, r.source).range(r.from, r.to));
      return deco.update({ filter: keep, filterFrom: w.from, filterTo: w.to, add, sort: true });
    }
    /**
     * `deco` with window `w`'s parse-tree and server marks replaced by a fresh pass: shown `syntax` ranges win
     * over the fresh `server` marks, which win over `fallback`; marks outside `w` stay mapped.
     */
    private applyServerWindowRanges(
      deco: DecorationSet,
      doc: Text,
      w: { from: number; to: number },
      syntax: SemanticRange[],
      server: SemanticRange[],
      fallback: SemanticRange[],
    ): DecorationSet {
      const touches = (r: { from: number; to: number }) => r.from <= w.to && r.to >= w.from;
      const shown = syntax.filter((r) => nonEmpty(r) && touches(r));
      const covered = rangeCoverage([...shown]);
      const add: Range<Decoration>[] = shown.map((r) => markFor(r.className, r.source).range(r.from, r.to));
      const serverMark = serverMarks(doc);
      for (const r of server) if (nonEmpty(r) && touches(r) && !covered(r.from, r.to)) add.push(serverMark(r));
      for (const r of fallback)
        if (nonEmpty(r) && touches(r) && !covered(r.from, r.to))
          add.push(markFor(r.className, r.source).range(r.from, r.to));
      return deco.update({ filter: () => false, filterFrom: w.from, filterTo: w.to, add, sort: true });
    }
    /** The marks shown now with `windows` (whole lines) coloured from `tokens` and the parse tree. */
    private serverWindows(
      doc: Text,
      tokens: SemanticTokens,
      windows: Array<{ from: number; to: number }>,
      semantics: LanguageSemantics,
    ): DecorationSet {
      const state = this.view.state;
      const tree = syntaxTree(state);
      const rainbow = this.rainbow;
      const { syntax, fallback } = semantics.rangesIn!(
        tree,
        doc,
        windows,
        rainbow ? (name) => `cm-sem-rainbow-${rainbowIndex(name)}` : undefined,
        editorPrefs().docstringFormat,
      );
      let wholeSymbols: Map<string, string> | null = null;
      const kindOf = semantics.symbolKindAt
        ? (from: number, to: number) => semantics.symbolKindAt!(tree, doc, from, to)
        : semantics.symbolKinds
          ? (from: number, to: number) => {
              wholeSymbols ??= semantics.symbolKinds!(tree, doc);
              return wholeSymbols.get(`${from}:${to}`);
            }
          : undefined;
      const server = serverTokenRanges(doc, tokens, rainbow, semantics, tree, kindOf, windows);
      const covered = rangeCoverage([...syntax]);
      const serverCovered = rangeCoverage(server.extents);
      const freshFallback = fallback.filter(
        (r) => nonEmpty(r) && !covered(r.from, r.to) && !serverCovered(r.from, r.to),
      );
      const serverMarks = server.marks.filter((r) => !covered(r.from, r.to));
      let deco = state.field(semanticField);
      for (const w of windows) deco = this.applyServerWindowRanges(deco, doc, w, syntax, serverMarks, freshFallback);
      return deco;
    }
    /**
     * Applies a fresh whole-file server answer to the edited and visible lines at once, as `refreshWindows`
     * recomputes the parse tree, and to the rest of the file in slices. Returns false when the language has no
     * windowed semantics or the file's windows are past the limits, so the caller decorates all of it.
     */
    private applyServerWindows(doc: Text, tokens: SemanticTokens): boolean {
      const state = this.view.state;
      if (state.doc !== doc || highlightingLevelOf(state) === "none") return false;
      const semantics = languageSemantics(docOf(this.view)?.language);
      const edits = this.editRanges;
      if (!semantics?.rangesIn || !edits) return false;
      const windows = lineWindows(doc, [...edits, this.view.viewport]);
      if (windows.length > MAX_WINDOWS || windows.reduce((n, w) => n + w.to - w.from, 0) > doc.length / 2) return false;
      this.view.dispatch({ effects: setSemantic.of(this.serverWindows(doc, tokens, windows, semantics)) });
      this.last = { doc, tokens };
      this.decorated = null;
      this.editRanges = null;
      this.pending = null;
      this.pendingEdit = false;
      // An edit can change tokens anywhere (a renamed class and its uses): the other lines follow in slices.
      this.unspread = { doc, tokens };
      this.settle.cancel();
      this.settlePass(doc);
      return true;
    }
    /**
     * The whole-file pass `settle` runs. When the language's `rangesIn` can compute any window on its own
     * (its contract makes windows independent), the file is walked as complete-line windows about
     * `SETTLE_SLICE_CHARS` wide, one dispatched per macrotask: a long file's pause no longer blocks typing
     * for the length of the whole-tree passes, and an edit that arrives mid-pass cancels the remaining
     * slices (its own windowed recomputation and a new `settle` take over). Smaller files keep the one
     * synchronous pass, as do languages without `rangesIn`.
     */
    settlePass(doc: Text) {
      const tokens = this.unspread?.doc === doc ? this.unspread.tokens : null;
      const semantics = languageSemantics(docOf(this.view)?.language);
      if (!semantics?.rangesIn || highlightingLevelOf(this.view.state) === "none" || doc.length < SETTLE_SLICE_MIN)
        return this.refreshSyntax(doc);
      const token = ++this.sliceToken;
      this.coloured = doc;
      const per = Math.max(1, Math.round(SETTLE_SLICE_CHARS / (doc.length / doc.lines)));
      const windows: Array<{ from: number; to: number }> = [];
      for (let first = 0; first < doc.lines; first += per) {
        const last = Math.min(doc.lines - 1, first + per - 1);
        windows.push({ from: doc.line(first + 1).from, to: doc.line(last + 1).to });
      }
      const rainbow = this.rainbow ? (name: string) => `cm-sem-rainbow-${rainbowIndex(name)}` : undefined;
      const format = editorPrefs().docstringFormat;
      const step = (index: number) => {
        if (this.destroyed || token !== this.sliceToken || this.view.state.doc !== doc) return;
        const state = this.view.state;
        const window = windows[index]!;
        let deco: DecorationSet;
        if (tokens) deco = this.serverWindows(doc, tokens, [window], semantics);
        else {
          const { syntax, fallback } = semantics.rangesIn!(syntaxTree(state), doc, [window], rainbow, format);
          deco = this.applyWindowRanges(state.field(semanticField), doc, window, syntax, fallback);
        }
        this.view.dispatch({ effects: setSemantic.of(deco) });
        if (index + 1 >= windows.length) {
          this.unspread = null;
          this.unsettled = false;
          this.wholeQueued = false;
          this.edited = null;
          return;
        }
        setTimeout(() => step(index + 1), 0);
      };
      step(0);
    }
    /** `this.edited` with the ranges `u` changed, mapped to its document; null past `MAX_WINDOWS` places. */
    editedRanges(u: ViewUpdate): Array<{ from: number; to: number }> | null {
      const ranges = (this.edited ?? []).map((r) => ({
        from: u.changes.mapPos(r.from, -1),
        to: u.changes.mapPos(r.to, 1),
      }));
      u.changes.iterChangedRanges((_fromA, _toA, from, to) => {
        if (ranges.length <= MAX_WINDOWS) ranges.push({ from, to });
      });
      return ranges.length > MAX_WINDOWS ? null : ranges;
    }
    /** `refreshSyntax` for a language without parse-tree colours, limited to the edited ranges. */
    checkEdited() {
      const ranges = this.edited;
      this.edited = null;
      if (this.destroyed || !ranges) return;
      const doc = this.view.state.doc;
      const before = this.view.state.field(semanticField);
      let deco = before;
      const filter = (from: number, to: number, d: Decoration) =>
        !d.spec.languageSyntax && d.spec.symbol === doc.sliceString(from, to);
      for (const { from, to } of ranges) deco = deco.update({ filter, filterFrom: from, filterTo: to });
      if (deco.size !== before.size) this.view.dispatch({ effects: setSemantic.of(deco) });
    }
    refreshSyntax(doc: Text) {
      if (this.unspread?.doc === doc) return this.decorate(doc, this.unspread.tokens);
      this.sliceToken++;
      this.unsettled = false;
      this.wholeQueued = false;
      this.edited = null;
      if (highlightingLevelOf(this.view.state) === "none") {
        this.view.dispatch({ effects: setSemantic.of(Decoration.none) });
        return;
      }
      const tree = syntaxTree(this.view.state);
      const semantics = languageSemantics(docOf(this.view)?.language);
      // Without parse-tree colours this pass only checks the server's marks.
      if (semantics?.syntaxRanges || semantics?.fallbackRanges) this.coloured = doc;
      // Only the parse-tree passes read the kinds here; server tokens use them in `semanticRanges`.
      const symbols =
        semantics?.symbolKinds && (semantics.syntaxRanges || semantics.fallbackRanges)
          ? semantics.symbolKinds(tree, doc)
          : undefined;
      const syntax = semantics?.syntaxRanges
        ? semantics.syntaxRanges(tree, doc, symbols ?? new Map(), editorPrefs().docstringFormat)
        : [];
      const covered = rangeCoverage(syntax);
      const retained: Array<{ from: number; to: number }> = [];
      const marks = syntax.filter(nonEmpty).map((r) => markFor(r.className, r.source).range(r.from, r.to));
      this.view.state.field(semanticField).between(0, doc.length, (from, to, decoration) => {
        if (
          !decoration.spec.languageSyntax &&
          !covered(from, to) &&
          decoration.spec.symbol === doc.sliceString(from, to)
        ) {
          marks.push(decoration.range(from, to));
          retained.push({ from, to });
        }
      });
      if (semantics?.fallbackRanges) {
        const retainedCovered = rangeCoverage(retained);
        for (const r of semantics.fallbackRanges(
          tree,
          doc,
          this.rainbow ? (name) => `cm-sem-rainbow-${rainbowIndex(name)}` : undefined,
          symbols ?? new Map(),
        ))
          if (nonEmpty(r) && !covered(r.from, r.to) && !retainedCovered(r.from, r.to))
            marks.push(markFor(r.className, r.source).range(r.from, r.to));
      }
      this.view.dispatch({ effects: setSemantic.of(Decoration.set(marks, true)) });
    }
    decorate(doc: Text, tokens: SemanticTokens | null) {
      this.last = { doc, tokens };
      this.unspread = null;
      this.editRanges = null;
      this.unsettled = false;
      this.sliceToken++;
      if (highlightingLevelOf(this.view.state) === "none") {
        this.decorated = null;
        this.view.dispatch({ effects: setSemantic.of(Decoration.none) });
        return;
      }
      const state = this.view.state;
      const tree = syntaxTree(state);
      const rainbow = this.rainbow;
      const docstringFormat = editorPrefs().docstringFormat;
      // The whole-file passes below cost hundreds of milliseconds on a large file; a repeated call
      // with the same answer (a server refresh while nothing changed) reuses the last computation.
      if (
        this.decorated &&
        this.decorated.doc === doc &&
        this.decorated.tree === tree &&
        this.decorated.rainbow === rainbow &&
        this.decorated.docstringFormat === docstringFormat &&
        this.decorated.semantics === this.semantics &&
        sameTokens(this.decorated.tokens, tokens)
      )
        return;
      // A copy: `mergeRangeTokens` adds each range answer to the same object.
      const seen = tokens && {
        ...tokens,
        tokenTypes: [...tokens.tokenTypes],
        tokenModifiers: [...tokens.tokenModifiers],
      };
      this.decorated = { doc, tokens: seen, tree, rainbow, docstringFormat, semantics: this.semantics };
      this.view.dispatch({
        effects: setSemantic.of(semanticMarks(doc, tokens, rainbow, docOf(this.view)?.language, tree)),
      });
    }
    /**
     * The colours of the lines on screen (and a margin) after an edit, put in place of theirs; the
     * rest of the file keeps its mapped marks until the whole file's answer.
     */
    async runVisible() {
      const view = this.view;
      const doc = docOf(view);
      if (!doc || semanticBackoff.active(doc.doc)) return;
      if (!view.dom.isConnected) {
        this.skipped = true;
        return;
      }
      if (this.visibleRequest !== null) {
        this.afterEdit();
        return;
      }
      const state = view.state;
      const first = state.doc.lineAt(view.viewport.from).number;
      const last = state.doc.lineAt(view.viewport.to).number;
      const from = state.doc.line(Math.max(1, first - RANGE_MARGIN_LINES)).from;
      const to = state.doc.line(Math.min(state.doc.lines, last + RANGE_MARGIN_LINES)).to;
      const range = { start: offsetToPos(state.doc, from), end: offsetToPos(state.doc, to) };
      const request = nextRequestId();
      this.visibleRequest = request;
      let tokens: SemanticTokens | null = null;
      try {
        tokens = await lspRequest(() => commands.lspSemanticTokensRange(request, doc.doc, range));
      } catch (e) {
        if (isUnavailable(e)) semanticBackoff.mark(doc.doc);
        return;
      } finally {
        this.visibleRequest = null;
      }
      if (this.destroyed) return;
      // A server that answers no ranges: the whole file now instead of after the pause.
      if (!tokens) {
        this.whenIdle.cancel();
        return this.run();
      }
      if (view.state.doc === state.doc) this.decorateRange(state.doc, tokens, from, to);
    }
    /** `decorate` for the lines from `from` to `to` alone, with the server's tokens for them. */
    decorateRange(doc: Text, tokens: SemanticTokens, from: number, to: number) {
      if (highlightingLevelOf(this.view.state) === "none") return;
      this.decorated = null;
      // The windowed passes, as for a whole answer after an edit: no whole-file pass per keystroke pause.
      const semantics = languageSemantics(docOf(this.view)?.language);
      if (semantics?.rangesIn) {
        const deco = this.serverWindows(doc, tokens, [{ from, to }], semantics);
        this.view.dispatch({ effects: setSemantic.of(deco) });
        return;
      }
      const marks: Range<Decoration>[] = [];
      semanticMarks(doc, tokens, this.rainbow, docOf(this.view)?.language, syntaxTree(this.view.state)).between(
        from,
        to,
        (f, t, d) => {
          if (f >= from && t <= to) marks.push(d.range(f, t));
        },
      );
      const deco = this.view.state.field(semanticField).update({
        filter: (f, t) => f < from || t > to,
        filterFrom: from,
        filterTo: to,
        add: marks,
        sort: true,
      });
      this.view.dispatch({ effects: setSemantic.of(deco) });
    }
    /** `visibleFirst`: in a long file, the lines on screen are coloured before the whole file's answer. */
    async run(visibleFirst = false) {
      const view = this.view;
      const doc = docOf(view);
      if (!doc || semanticBackoff.active(doc.doc)) return;
      if (!view.dom.isConnected) {
        this.skipped = true;
        return;
      }
      this.whenIdle.cancel();
      const state = view.state;
      let whole = false;
      if (visibleFirst && state.doc.lines > VISIBLE_FIRST_LINES) {
        const { from, to } = view.viewport;
        const range = { start: offsetToPos(state.doc, from), end: offsetToPos(state.doc, to) };
        void lspRequest(() => commands.lspSemanticTokensRange(nextRequestId(), doc.doc, range)).then(
          (tokens) => {
            if (tokens && !whole && !this.destroyed && view.state.doc === state.doc) this.decorate(state.doc, tokens);
          },
          () => {},
        );
      }
      try {
        const tokens = await lspRequest(() => commands.lspSemanticTokens(doc.doc));
        whole = true;
        this.failures = 0;
        this.answered = true;
        if (this.destroyed) return;
        if (view.state.doc !== state.doc) return this.refresh();
        this.cancelRange();
        const wasRanged = this.ranged !== null;
        if (tokens?.byRange) {
          // Marks mapped from before stay until the first range answer replaces them.
          this.ranged = { doc: state.doc, tokens: { ...tokens, data: [] }, lines: [] };
          return void this.fetchRange();
        }
        this.ranged = null;
        // No server marks to add or take away, and the parse tree's are up to date, or will be once
        // the settle pass the edit queued runs (an answer for the lines on screen can come before it).
        const settled = this.coloured === state.doc || this.unsettled || this.pending !== null;
        if (settled && this.last && !this.last.tokens?.data.length && !tokens?.data.length) {
          this.last = { doc: state.doc, tokens };
          this.editRanges = null;
          return;
        }
        // After an edit the edited and visible lines are updated first, the rest in slices.
        if (
          !wasRanged &&
          tokens?.data.length &&
          this.last?.tokens?.data.length &&
          this.applyServerWindows(state.doc, tokens)
        )
          return;
        this.decorate(state.doc, tokens);
      } catch (e) {
        if (isUnavailable(e)) semanticBackoff.mark(doc.doc);
        else if (!this.destroyed && !isCancelled(e)) {
          // A timeout or an error while the server loads: ask again, less often each time, so
          // the colours come back without waiting for an edit.
          const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!;
          this.failures++;
          clearTimeout(this.retryTimer);
          this.retryTimer = setTimeout(() => void this.run(), wait);
        }
      }
    }
    /** Asks for the lines around the viewport that the server hasn't answered yet. */
    async fetchRange() {
      const ranged = this.ranged;
      const doc = docOf(this.view);
      const text = this.view.state.doc;
      if (this.destroyed || !ranged || !doc || this.rangeRequest !== null || text !== ranged.doc) return;
      const { from, to } = this.view.viewport;
      const missing = missingLines(
        ranged.lines,
        Math.max(0, text.lineAt(from).number - 1 - RANGE_MARGIN),
        Math.min(text.lines - 1, text.lineAt(to).number - 1 + RANGE_MARGIN),
      );
      if (!missing) return;
      const [first, last] = missing;
      const request = nextRequestId();
      this.rangeRequest = request;
      const range = { start: { line: first, col: 0 }, end: { line: last, col: text.line(last + 1).length } };
      let answer: SemanticTokens | null;
      try {
        answer = await lspRequest(() => commands.lspSemanticTokensRange(request, doc.doc, range));
      } catch (e) {
        if (isUnavailable(e)) semanticBackoff.mark(doc.doc);
        return;
      } finally {
        if (this.rangeRequest === request) this.rangeRequest = null;
      }
      if (this.destroyed || this.ranged !== ranged || this.view.state.doc !== text) return;
      ranged.lines.push([first, last]);
      if (answer) mergeRangeTokens(ranged.tokens, answer, first, last);
      this.decorate(text, ranged.tokens);
      // The view may have moved on while the answer was on its way.
      void this.fetchRange();
    }
    cancelRange() {
      this.fetchRanges.cancel();
      if (this.rangeRequest !== null) void commands.cancelRequest(this.rangeRequest).catch(() => {});
      this.rangeRequest = null;
    }
    destroy() {
      this.destroyed = true;
      this.sliceToken++;
      this.cancelRange();
      if (this.visibleRequest !== null) void commands.cancelRequest(this.visibleRequest).catch(() => {});
      this.refresh.cancel();
      this.afterEdit.cancel();
      this.whenIdle.cancel();
      clearTimeout(this.retryTimer);
      this.settle.cancel();
      this.offReady();
      this.offSettled();
      this.offSemantics();
    }
  },
);

/** The semantic marks' field and its decorations, without the plugin that requests them. */
export function semanticState(): Extension {
  // Higher-precedence decoration sources create the *inner* DOM nodes, so this
  // must outrank Lezer's highlighter for Color Scheme attributes to win (see `semanticExtension`).
  return [
    semanticField,
    Prec.highest(EditorView.decorations.from(semanticField)),
    previewHighlights.of(semanticHighlights),
  ];
}

export function semanticExtension(ctx?: Partial<Pick<EditorDocContext, "large" | "language">>): Extension {
  if (ctx?.language) void ensureLanguageSemantics(ctx.language);
  if (ctx?.large) return [];
  // Higher-precedence decoration sources create the *inner* DOM nodes, so this
  // must outrank Lezer's highlighter for Color Scheme attributes to win.
  // `Prec.highest`, not `Prec.high`: the
  // highlighter (`treeHighlighter` in @codemirror/language) is itself
  // `Prec.high`, and at equal precedence the later source ends up outside —
  // its inner span then re-set the colour (a field's `variableName` grey hid
  // `cm-sem-property`).
  return [semanticState(), semanticPlugin];
}

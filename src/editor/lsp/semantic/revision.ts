/**
 * Semantic highlighting for a diff pane that shows another version of a file (a commit, a
 * pull request's text): the colours its editor shows, from the working copy's semantic tokens.
 *
 * The tokens of the working copy's document (the editor buffer of that path when one is
 * open) are mapped onto the pane's text: lines the two texts share, matched by a line diff,
 * get the tokens of their working copy line; lines only the revision has keep the syntax
 * colours. Asking the server about the revision's text instead would mean opening it as
 * a second document: under a `file:` URI it would shadow the real file in the server's
 * project, and under another scheme (`git-revision:`) servers put it in a miscellaneous
 * project without the project's references, so its own types and members are unresolved
 * (Roslyn, jdtls) or it is refused. One request for the real file, shared by both sides
 * and cached per text, is cheap and gives the editor's own answer.
 *
 * Work is bounded: the document is joined and asked only once the pane is on screen,
 * answers are cached per (path, text), refreshes are debounced and dropped when the pane
 * closes or either text moved on.
 */
import { diff } from "@codemirror/merge";
import { syntaxTree } from "@codemirror/language";
import type { Extension, Text } from "@codemirror/state";
import { Decoration, ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import type { RevisionDocument } from "@/editor/api";
import { commands, type SemanticTokens } from "@/platform/ipc";
import { editorPrefs } from "@/platform/editorSettings";
import { highlightingLevelOf } from "@/editor/core/cm/localAppearance";
import { debounce, isUnavailable, lspRequest } from "../lsp";
import { featureBackoff, onLspRefresh, onServerSettled } from "../availability";
import { lspTheme } from "../theme";
import { semanticMarks, semanticState, setSemantic } from "./index";

const LINE_BREAK = /\r\n?|\n/;
/** Line diffs give up refining past this (they stay correct, only coarser). */
const DIFF_TIMEOUT_MS = 50;
/** Distinct lines a diff can encode as one UTF-16 unit each, below the surrogates. */
const MAX_DISTINCT_LINES = 0xd800;

/**
 * For each line of `to`, the line of `from` it is unchanged from in a line diff of the two,
 * or -1 for lines only `to` has (added, or changed).
 */
export function lineMapping(from: readonly string[], to: readonly string[]): Int32Array {
  const out = new Int32Array(to.length).fill(-1);
  const codes = new Map<string, number>();
  const encode = (lines: readonly string[]) => {
    let s = "";
    for (const line of lines) {
      let c = codes.get(line);
      if (c === undefined) codes.set(line, (c = codes.size));
      if (c >= MAX_DISTINCT_LINES) return null;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const a = encode(from);
  const b = a === null ? null : encode(to);
  const pair = (i: number, j: number) => {
    if (from[i] === to[j]) out[j] = i;
  };
  if (a === null || b === null) {
    // Too many distinct lines to diff: the common head and tail still match.
    let head = 0;
    while (head < from.length && head < to.length && from[head] === to[head]) pair(head, head++);
    for (let i = from.length - 1, j = to.length - 1; i >= head && j >= head && from[i] === to[j]; i--, j--) pair(i, j);
    return out;
  }
  let i = 0,
    j = 0;
  for (const c of diff(a, b, { timeout: DIFF_TIMEOUT_MS })) {
    while (i < c.fromA && j < c.fromB) pair(i++, j++);
    i = c.toA;
    j = c.toB;
  }
  while (i < from.length && j < to.length) pair(i++, j++);
  return out;
}

/**
 * The tokens of `fromText` (absolute `[line, col, len, type, modifiers]` quintuples) that fall
 * on lines `toText` has unchanged, moved to those lines. Equal texts keep them as they are.
 */
export function mapSemanticTokens(tokens: SemanticTokens, fromText: string, toText: string): SemanticTokens {
  if (fromText === toText) return tokens;
  const map = lineMapping(fromText.split(LINE_BREAK), toText.split(LINE_BREAK));
  const back = new Map<number, number>();
  map.forEach((i, j) => i >= 0 && back.set(i, j));
  const data: number[] = [];
  const src = tokens.data;
  for (let k = 0; k + 4 < src.length; k += 5) {
    const line = back.get(src[k]!);
    if (line !== undefined) data.push(line, src[k + 1]!, src[k + 2]!, src[k + 3]!, src[k + 4]!);
  }
  return { ...tokens, data };
}

/** Answers per working copy path for its text, shared by the panes of both sides and rebuilt views. */
const MAX_CACHED = 32;
const answers = new Map<string, { text: string; tokens: Promise<SemanticTokens | null> }>();

function workingTokens(doc: number, path: string, text: string): Promise<SemanticTokens | null> {
  const hit = answers.get(path);
  if (hit?.text === text) {
    answers.delete(path);
    answers.set(path, hit);
    return hit.tokens;
  }
  const tokens = lspRequest(() => commands.lspSemanticTokens(doc));
  const entry = { text, tokens };
  answers.set(path, entry);
  if (answers.size > MAX_CACHED) answers.delete(answers.keys().next().value!);
  tokens.catch(() => {
    if (answers.get(path) === entry) answers.delete(path);
  });
  return tokens;
}

/** Forgets the cached answers: a server may answer better once it has loaded the project. */
export function forgetRevisionTokens(): void {
  answers.clear();
}

const revisionBackoff = featureBackoff();

const revisionPlugin = (open: () => Promise<RevisionDocument | null>) =>
  ViewPlugin.fromClass(
    class {
      private document: RevisionDocument | null = null;
      private started = false;
      /** A refresh came while the pane was off screen: it runs once the pane is back. */
      private stale = false;
      private destroyed = false;
      private visible = typeof IntersectionObserver === "undefined";
      private observer: IntersectionObserver | null = null;
      private offs: Array<() => void> = [];
      /** The mapped tokens last decorated, re-decorated without a request for new trees and settings. */
      private last: { doc: Text; tokens: SemanticTokens } | null = null;
      private rainbow = editorPrefs().semanticHighlighting;
      private refresh = debounce(() => void this.run(), 600);
      private redecorate = debounce(() => {
        const last = this.last;
        if (!this.destroyed && last && last.doc === this.view.state.doc) this.decorate(last.doc, last.tokens);
      }, 300);
      constructor(private view: EditorView) {
        if (!this.visible) {
          this.observer = new IntersectionObserver((entries) => {
            const visible = entries.some((e) => e.isIntersecting);
            if (visible === this.visible) return;
            this.visible = visible;
            if (visible) this.start();
          });
          this.observer.observe(view.dom);
        } else queueMicrotask(() => this.start());
      }
      start() {
        if (this.destroyed || !this.visible) return;
        if (this.started) {
          if (this.stale) void this.run();
          return;
        }
        this.started = true;
        void open().then(
          (document) => {
            if (this.destroyed) return document?.release?.();
            this.document = document;
            if (!document) return;
            const again = () => {
              forgetRevisionTokens();
              this.refresh();
            };
            this.offs.push(
              document.subscribeExternalChanges(() => this.refresh()),
              onLspRefresh("semanticTokens", again),
              onServerSettled(again),
            );
            void this.run();
          },
          () => {},
        );
      }
      update(u: ViewUpdate) {
        if (u.docChanged) {
          this.last = null;
          this.refresh();
          return;
        }
        const rainbow = editorPrefs().semanticHighlighting;
        const changed =
          rainbow !== this.rainbow ||
          syntaxTree(u.state) !== syntaxTree(u.startState) ||
          highlightingLevelOf(u.state) !== highlightingLevelOf(u.startState);
        this.rainbow = rainbow;
        // Settings arrive as a reconfiguration; no dispatching inside an update.
        if (changed && this.last) this.redecorate();
      }
      async run() {
        const document = this.document;
        if (!document || this.destroyed) return;
        if (!this.visible || !this.view.dom.isConnected) {
          this.stale = true;
          return;
        }
        this.stale = false;
        const ctx = document.context();
        if (ctx.large || revisionBackoff.active(ctx.doc)) return;
        const doc = this.view.state.doc;
        try {
          await document.synced();
          const text = document.text();
          const tokens = await workingTokens(ctx.doc, ctx.path, text);
          if (this.destroyed) return;
          if (document.text() !== text || this.view.state.doc !== doc) return this.refresh();
          if (!tokens) return;
          const mapped = mapSemanticTokens(tokens, text, doc.toString());
          this.last = { doc, tokens: mapped };
          this.decorate(doc, mapped);
        } catch (e) {
          if (isUnavailable(e)) revisionBackoff.mark(ctx.doc);
        }
      }
      decorate(doc: Text, tokens: SemanticTokens) {
        const view = this.view;
        const marks =
          highlightingLevelOf(view.state) === "none"
            ? Decoration.none
            : semanticMarks(doc, tokens, this.rainbow, this.document?.context().language, syntaxTree(view.state));
        view.dispatch({ effects: setSemantic.of(marks) });
      }
      destroy() {
        this.destroyed = true;
        this.refresh.cancel();
        this.redecorate.cancel();
        this.observer?.disconnect();
        this.offs.forEach((off) => off());
        this.document?.release?.();
        this.document = null;
      }
    },
  );

/** Semantic colours for a pane showing another version of the file `open` joins the document of. */
export function revisionSemanticExtension(open: () => Promise<RevisionDocument | null>): Extension {
  return [lspTheme, semanticState(), revisionPlugin(open)];
}

/**
 * What a documentation comment inherits (`<inheritdoc/>`, `{@inheritDoc}`): the comment of the
 * member its declaration overrides or implements, or of the one its `cref` names.
 */
import type { EditorView } from "@codemirror/view";
import type { InheritDocs, InheritedDoc } from "@/editor/core/cm/renderedDocs";
import { whenSynced, type EditorDocContext } from "@/editor/api";
import { onServerSettled } from "@/editor/lsp/availability";
import { followSourceRef, sourceRef, sourceRefHref } from "@/editor/lsp/docLinks/sourceRef";
import { readFileLines } from "@/editor/lsp/files";
import { docOf, lspRequest } from "@/editor/lsp/lsp";
import { navigateTo } from "@/editor/lsp/navigation";
import { offsetToPos } from "@/editor/lsp/positions";
import { declarationAt } from "@/editor/lsp/semantic/csharp/declaration";
import { crefNameOffset } from "@/editor/lsp/semantic/csharp/xmlDoc";
import { commands, type OutlineItem, type Pos } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { baseName, memberAt, methodSignature, superMethodTargets, type SuperDeps } from "./structureNav";

/** A member and where its name is. */
interface Member {
  path: string;
  pos: Pos;
  name: string;
}

const INHERITS = /<inheritdoc\b|@inheritdoc\b/i;
/** An interface's comment may inherit another's. */
const MAX_HOPS = 4;
const MAX_LEVELS = 3;

const before = (a: Pos, b: Pos) => a.line < b.line || (a.line === b.line && a.col < b.col);

/** The first declaration after `end`: what a comment that ends there documents. */
export function declaredAfter(outline: readonly OutlineItem[], end: Pos): OutlineItem | null {
  let next: OutlineItem | null = null;
  const visit = (items: readonly OutlineItem[]) => {
    for (const item of items) {
      const { start } = item.selection_range;
      if (!before(start, end) && (!next || before(start, next.selection_range.start))) next = item;
      visit(item.children);
    }
  };
  visit(outline);
  return next;
}

function itemAt(outline: readonly OutlineItem[], pos: Pos): OutlineItem | null {
  for (const item of outline) {
    const { start } = item.selection_range;
    if (start.line === pos.line && start.col === pos.col) return item;
    const inner = itemAt(item.children, pos);
    if (inner) return inner;
  }
  return null;
}

const holds = (item: OutlineItem, inner: OutlineItem): boolean =>
  item.children.some((c) => c === inner || holds(c, inner));

function typeAround(outline: readonly OutlineItem[], item: OutlineItem): OutlineItem | null {
  const outer = outline.find((o) => holds(o, item));
  return outer ? (typeAround(outer.children, item) ?? outer) : null;
}

/** The member that `item` of `path` overrides or implements, or the first supertype of a type. */
async function superOf(
  path: string,
  outline: readonly OutlineItem[],
  item: OutlineItem,
  deps: SuperDeps,
): Promise<Member | null> {
  const { method, type } = memberAt(outline, item.selection_range.start);
  if (method === item && type) {
    const name = methodSignature(method.name, method.detail);
    const [found] = await superMethodTargets(path, type.selection_range.start, name, deps);
    return found
      ? {
          path: found.location.path,
          pos: found.location.range.start,
          name: `${found.owner.name}.${baseName(found.method.name)}`,
        }
      : null;
  }
  if (type === item) {
    const [found] = await deps.supertypes(path, item.selection_range.start);
    return found ? { path: found.path, pos: found.selectionRange.start, name: found.name } : null;
  }
  // A property or an event.
  const owner = typeAround(outline, item);
  let level = owner ? [{ path, pos: owner.selection_range.start }] : [];
  for (let depth = 0; depth < MAX_LEVELS && level.length; depth++) {
    // oxlint-disable-next-line no-await-in-loop -- a level is asked for once the nearer one has no such member
    const supers = (await Promise.all(level.map((t) => deps.supertypes(t.path, t.pos)))).flat();
    // oxlint-disable-next-line no-await-in-loop -- see above
    const outlines = await Promise.all(supers.map((s) => deps.outline(s.path)));
    for (const [i, s] of supers.entries()) {
      const same = itemAt(outlines[i]!, s.selectionRange.start)?.children.find((c) => c.name === item.name);
      if (same) return { path: s.path, pos: same.selection_range.start, name: `${s.name}.${same.name}` };
    }
    level = supers.map((s) => ({ path: s.path, pos: s.selectionRange.start }));
  }
  return null;
}

/** The comment above the declaration whose name is at `pos`, as lines of its file. */
export function commentAbove(lines: readonly string[], { line, col }: Pos): { from: number; to: number } | null {
  const slashes = declarationAt(lines, line, col)?.comment;
  if (slashes) return slashes;
  let to = line - 1;
  // Annotations and attributes stand between a comment and what it documents.
  while (to >= 0 && /^\s*(?:$|@(?!\/)|\[|#\[)/.test(lines[to]!)) to--;
  if (to < 0 || !lines[to]!.trimEnd().endsWith("*/")) return null;
  for (let from = to; from >= 0; from--) {
    if (/^\s*\/\*\*/.test(lines[from]!)) return { from, to };
    if (from < to && lines[from]!.includes("*/")) return null;
  }
  return null;
}

/** The place a `cref` in `text` names, as an offset in it. */
function crefIn(text: string): { at: number; name: string } | null {
  const m = /<inheritdoc\b[^>]*?\bcref\s*=\s*["']([^"']+)/i.exec(text);
  if (!m) return null;
  const at = m.index + m[0].length - m[1]!.length + crefNameOffset(m[1]!);
  return { at, name: m[1]!.replace(/^[A-Z]:/, "").replace(/\(.*$/, "") };
}

async function readInherited(member: Member, deps: SuperDeps): Promise<InheritedDoc> {
  let at = member;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    // oxlint-disable-next-line no-await-in-loop -- each step starts from the one before
    const lines = await readFileLines(at.path);
    const range = lines && commentAbove(lines, at.pos);
    const text = range ? lines.slice(range.from, range.to + 1).join("\n") : null;
    if (text === null || !INHERITS.test(text) || hop === MAX_HOPS - 1) return shown(at, text, range?.from ?? 0);
    // oxlint-disable-next-line no-await-in-loop -- see above
    const outline = await deps.outline(at.path);
    const item = itemAt(outline, at.pos);
    // oxlint-disable-next-line no-await-in-loop -- see above
    const next = item && (await superOf(at.path, outline, item, deps));
    if (!next) return shown(at, null, 0);
    at = next;
  }
  return shown(at, null, 0);
}

const shown = ({ path, pos, name }: Member, text: string | null, from: number): InheritedDoc => ({
  name,
  comment: text === null ? null : { text, style: /^\s*\/\*/.test(text) ? "block" : "line" },
  refHref: (line, col) => sourceRefHref({ path, line: from + line, col }),
  open: (href) => {
    const ref = href === null ? null : sourceRef(href);
    if (href !== null && !ref) return;
    void (async () => {
      const to = ref ? await followSourceRef(ref) : { path, ...pos };
      if (!to) return;
      const start = { line: to.line, col: to.col };
      await navigateTo({ path: to.path, range: { start, end: start }, uri: null });
    })();
  },
});

/** `depsOf` and `outlineOf` are Super Method's. */
export function inheritedDocsWith(
  depsOf: (ctx: EditorDocContext) => Promise<SuperDeps>,
  outlineOf: (doc: number) => Promise<OutlineItem[]>,
): InheritDocs {
  const find = async (view: EditorView, comment: { from: number; to: number; text: string }) => {
    const ctx = docOf(view);
    if (!ctx) return null;
    await whenSynced(view);
    const deps = await depsOf(ctx);
    const cref = crefIn(comment.text);
    if (cref) {
      const pos = offsetToPos(view.state.doc, comment.from + cref.at);
      const [found] = await lspRequest(() => commands.lspGoto(ctx.doc, pos, "definition", null));
      return found ? readInherited({ path: found.path, pos: found.range.start, name: cref.name }, deps) : null;
    }
    const end = offsetToPos(view.state.doc, comment.to);
    const outline = await outlineOf(ctx.doc);
    const item = declaredAfter(outline, end);
    const member = item && (await superOf(ctx.path, outline, item, deps));
    return member ? readInherited(member, deps) : null;
  };
  return (view, comment, show) => {
    let over = false;
    let found = false;
    const range = { from: comment.from, to: comment.to, text: comment.text };
    const ask = () => {
      if (found || over || view.state.sliceDoc(range.from, range.to) !== range.text) return;
      find(view, range).then(
        (doc) => {
          if (over || !doc) return;
          found = true;
          show(doc);
        },
        // The server is not there yet: asked again once it has settled.
        () => undefined,
      );
    };
    ask();
    const off = onServerSettled(ask);
    return () => {
      over = true;
      off();
    };
  };
}

/** The languages whose comments can inherit, by their files. */
export const inheritsDocs = (path: string) => /\.(?:cs|java|kt|php|tsx?|jsx?)$/i.test(basename(path));

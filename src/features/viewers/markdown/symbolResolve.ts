/**
 * Re-resolves a document's code-symbol links when it opens: a symbol still at its line is found,
 * one that moved (in its file or to another) is followed, one that is gone is stale. The symbol
 * index answers first (one request for every name), the language server's workspace symbols then
 * for names the index lacks, and the target file's text last.
 */
import { call, commands, nextRequestId } from "@/platform/ipc";
import { editorsFor } from "@/editor/api";
import type { SymbolLink } from "./symbolLinks";

export type SymbolResolution =
  | { status: "found"; path: string; line: number }
  | { status: "moved"; path: string; line: number }
  | { status: "stale" };

export interface SymbolCandidate {
  name: string;
  container: string | null;
  path: string;
  /** 0-based. */
  line: number;
}

export interface ResolveDeps {
  /** The file's current text (an open buffer first), or null when it can't be read. */
  readText: (path: string) => Promise<string | null>;
  /** Index definitions named exactly one of `names` under `within`. */
  indexSymbols: (names: string[], within: string) => Promise<SymbolCandidate[]>;
  /** Language-server workspace symbols matching `name`. */
  workspaceSymbols: (name: string) => Promise<SymbolCandidate[]>;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` mentions `name` as a whole identifier. */
export function mentions(text: string, name: string): boolean {
  return new RegExp(`(^|[^\\w$])${escapeRegExp(name)}($|[^\\w$])`).test(text);
}

/** The line of `lines` mentioning `name` nearest to `near`, or -1. */
export function nearestMention(lines: readonly string[], name: string, near: number): number {
  let best = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!mentions(lines[i]!, name)) continue;
    if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i;
  }
  return best;
}

const lastSegment = (container: string | null) => container?.split(/\.|::|\//).pop() ?? null;

/** The candidate `link` most likely names: same container, then same file (nearest line), then any. */
export function pickCandidate(link: SymbolLink, candidates: readonly SymbolCandidate[]): SymbolCandidate | null {
  let pool = candidates.filter((c) => c.name === link.name);
  if (!pool.length) return null;
  if (link.container) {
    const same = pool.filter(
      (c) => lastSegment(c.container) === link.container || c.path.includes(`/${link.container}.`),
    );
    if (same.length) pool = same;
  }
  const inFile = pool.filter((c) => c.path === link.path);
  if (inFile.length) pool = inFile;
  return [...pool].sort((a, b) => Math.abs(a.line - link.line) - Math.abs(b.line - link.line))[0]!;
}

const at = (status: "found" | "moved", link: SymbolLink, path: string, line: number): SymbolResolution =>
  status === "moved" && path === link.path && line === link.line
    ? { status: "found", path, line }
    : { status, path, line };

/** Resolves every link of a document in `root` (the project root). Keys are `linkKey`s. */
export async function resolveSymbolLinks(
  links: readonly SymbolLink[],
  root: string,
  deps: ResolveDeps,
): Promise<Map<string, SymbolResolution>> {
  const out = new Map<string, SymbolResolution>();
  const paths = [...new Set(links.map((l) => l.path))];
  const read = await Promise.all(paths.map((path) => deps.readText(path).catch(() => null)));
  const lines = new Map(paths.map((path, i) => [path, read[i]?.split("\n") ?? null]));
  const pending: SymbolLink[] = [];
  for (const link of links) {
    const key = linkKey(link);
    if (out.has(key)) continue;
    const file = lines.get(link.path) ?? null;
    if (link.generated) {
      // The generator's line doesn't name the generated symbol: the file and line existing is all there is to check.
      out.set(key, file && link.line < file.length ? at("found", link, link.path, link.line) : { status: "stale" });
      continue;
    }
    if (file && link.line < file.length && mentions(file[link.line]!, link.name)) {
      out.set(key, at("found", link, link.path, link.line));
      continue;
    }
    out.set(key, { status: "stale" });
    pending.push(link);
  }
  if (!pending.length) return out;

  const names = [...new Set(pending.map((l) => l.name))];
  const indexed = await deps.indexSymbols(names, root).catch(() => [] as SymbolCandidate[]);
  const unindexed = [...new Set(pending.filter((l) => !pickCandidate(l, indexed)).map((l) => l.name))];
  const fromServer = await Promise.all(unindexed.map((name) => deps.workspaceSymbols(name).catch(() => [])));
  const candidates = [...indexed, ...fromServer.flat()];
  for (const link of pending) {
    const hit = pickCandidate(link, indexed) ?? pickCandidate(link, candidates);
    const file = lines.get(link.path);
    const line = hit ? hit.line : file ? nearestMention(file, link.name, link.line) : -1;
    if (line >= 0) out.set(linkKey(link), at("moved", link, hit?.path ?? link.path, line));
  }
  return out;
}

export const linkKey = (link: Pick<SymbolLink, "symbol" | "path" | "line">) =>
  `${link.path}#${link.line}#${link.symbol}`;

/** How many links of `resolutions` are stale. */
export function staleCount(resolutions: Iterable<SymbolResolution>): number {
  let n = 0;
  for (const r of resolutions) if (r.status === "stale") n++;
  return n;
}

/** The IDE's index, language servers and files. */
export const ideResolveDeps: ResolveDeps = {
  readText: async (path) => {
    const open = editorsFor(path)[0];
    if (open) return open.view.state.doc.toString();
    return call(commands.fsReadText(path)).catch(() => null);
  },
  indexSymbols: async (names, within) =>
    (await call(commands.findSymbolsNamed(names, within))).map((s) => ({
      name: s.name,
      container: s.container,
      path: s.path,
      line: s.range.start.line,
    })),
  workspaceSymbols: async (name) =>
    (await call(commands.lspWorkspaceSymbols(nextRequestId(), name))).map((s) => ({
      name: s.name,
      container: s.container,
      path: s.location.path,
      line: s.location.range.start.line,
    })),
};

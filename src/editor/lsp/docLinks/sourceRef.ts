/**
 * Documentation links to a name by where the documentation's own source spells it
 * (`<see cref="Page{T}.Data"/>` in a C# comment): the language server's definition of
 * the name there is the target, looked up when the link is followed.
 */
import { commands } from "@/platform/ipc";
import { onOtherShare } from "@/platform/paths";
import { useProject } from "@/platform/project";
import { withDocument } from "../files";
import { lspRequest } from "../lsp";
import { unique, type DocTarget } from "./symbols";

const PREFIX = "#source-ref:";

/** The link to the name at `at`; a fragment, which every Markdown renderer lets through. */
export function sourceRefHref(at: DocTarget): string {
  // Parentheses would end a Markdown link's target.
  const path = encodeURIComponent(at.path).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"));
  return `${PREFIX}${at.line},${at.col}:${path}`;
}

/** Where `href` says the name is spelled; null for other links. */
export function sourceRef(href: string): DocTarget | null {
  const m = href.startsWith(PREFIX) ? /^(\d+),(\d+):(.+)$/.exec(href.slice(PREFIX.length)) : null;
  if (!m) return null;
  try {
    const path = decodeURIComponent(m[3]!);
    // Documentation is text someone else wrote.
    if (onOtherShare(path, useProject.getState().project?.root ?? "")) return null;
    return { path, line: Number(m[1]), col: Number(m[2]) };
  } catch {
    return null;
  }
}

/** The declaration of the name spelled at `ref`, when there is exactly one. */
export function followSourceRef(ref: DocTarget): Promise<DocTarget | null> {
  return withDocument(ref.path, async (doc) => {
    const found = await lspRequest(() => commands.lspGoto(doc, { line: ref.line, col: ref.col }, "definition", null));
    return unique(found.map((location) => ({ location })));
  }).catch(() => null);
}

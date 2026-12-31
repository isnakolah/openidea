/**
 * C# and F# documentation comments (`/// <summary>…`) for the rendered view. Their XML is not
 * HTML: a browser shows nothing for `<see cref="Page{T}.Data"/>`, which leaves holes in the
 * sentence, so they are read as the XML they are (`xmlDoc.ts`, as the documentation popups do).
 */
import { isXmlDoc, xmlDocParts, xmlDocSays, type XmlDocSection } from "@/editor/lsp/semantic/csharp/xmlDoc";
import type { DocStyle, RenderedDoc } from "./docRender";

const REF = "#doc-ref:";

/** Where in its comment the name a link refers to is spelled, as an offset; null for other links. */
export function docRefOffset(href: string): number | null {
  const m = href.startsWith(REF) ? /^\d+$/.exec(href.slice(REF.length)) : null;
  return m ? Number(m[0]) : null;
}

/** The titles the rendered view has for the same sections of other languages. */
const TITLES: Record<XmlDocSection["title"], string> = {
  "Type parameters": "Type params",
  Parameters: "Params",
  Value: "Value",
  Returns: "Returns",
  Responses: "Responses",
  Exceptions: "Throws",
  "See also": "See also",
};

/** Whether `comment` is XML documentation, and if so whether it has anything to show in place of its source. */
export function xmlDocContent(comment: string, style: DocStyle): boolean | null {
  if (style !== "line") return null;
  const lines = comment.split("\n");
  return isXmlDoc(lines) ? xmlDocSays(lines) : null;
}

/** A row's name, a code span or a link of one. */
function headName(head: string): { name: string | null; href?: string } {
  const m = /^\[?(`+) ?(.+?) ?\1(?:\]\((.+)\))?$/.exec(head);
  return { name: m?.[2] ?? (head || null), href: m?.[3] };
}

/** A block that can stand as the title: a paragraph, not an alert, a list, a table or code. */
const isParagraph = (block: string) => !/^(?:>|\||`{3}|- |\d+\. )/.test(block);

/** XML that does not parse still shows its references, as the names they are. */
const namedReferences = (comment: string) =>
  comment.replace(
    /<(?:see|seealso|paramref|typeparamref)\b[^<>]*?\b(?:cref|name|langword|href)\s*=\s*"([^"]*)"[^<>]*\/>/g,
    "`$1`",
  );

/** XML documentation rendered with `markdown`; a string is the comment to render as any other instead. */
export function renderXmlDoc(
  comment: string,
  markdown: (md: string) => string,
  refHref?: (line: number, col: number) => string,
): RenderedDoc | string {
  const lines = comment.split("\n");
  const starts: number[] = [];
  lines.reduce((at, line) => (starts.push(at), at + line.length + 1), 0);
  const doc = xmlDocParts({
    lines,
    rendered: true,
    refHref: refHref ?? ((line, col) => `${REF}${starts[line]! + col}`),
  });
  if (!doc) return namedReferences(comment);
  const { summary, loose, remarks, examples } = doc.prose;
  // A comment that says more than its summary is titled by the summary's first paragraph.
  const titled = doc.details && summary[0] && isParagraph(summary[0]);
  const before = [...summary.slice(titled ? 1 : 0), loose].filter(Boolean).join("\n\n");
  const render = (md: string) => (md ? markdown(md) : "");
  const sections: RenderedDoc["sections"] = doc.sections.map(({ title, rows }) => ({
    title: TITLES[title],
    translate: true,
    rows: rows.map(({ head, text }) =>
      title === "See also"
        ? { name: null, type: null, html: render(head) }
        : { ...headName(head), type: null, html: render(text) },
    ),
  }));
  if (examples.length) {
    const seeAlso = sections.findIndex((s) => s.title === TITLES["See also"]);
    sections.splice(seeAlso < 0 ? sections.length : seeAlso, 0, {
      title: "Example",
      translate: true,
      rows: examples.map((md) => ({ name: null, type: null, html: render(md) })),
    });
  }
  return {
    summary: titled ? markdown(summary[0]!) : undefined,
    // Remarks are headed only when they follow more than a title.
    description: render(before || remarks),
    remarks: before ? render(remarks) : "",
    names: [...comment.matchAll(/<(?:type)?paramref\b[^<>]*?\bname\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]!),
    sections,
  };
}

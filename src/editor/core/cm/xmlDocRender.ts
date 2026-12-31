/**
 * C# and F# documentation comments (`/// <summary>…`) for the rendered view. Their XML is not
 * HTML: a browser shows nothing for `<see cref="Page{T}.Data"/>`, which leaves holes in the
 * sentence, so they are read as the XML they are (`xmlDoc.ts`, as the documentation popups do).
 */
import { isXmlDoc, xmlDocParts, xmlDocRow, xmlDocSays, type XmlDocSection } from "@/editor/lsp/semantic/csharp/xmlDoc";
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
  const doc = xmlDocParts({ lines, refHref: refHref ?? ((line, col) => `${REF}${starts[line]! + col}`) });
  if (!doc) return namedReferences(comment);
  const { summary, details } = doc;
  return {
    summary: summary && details ? markdown(summary) : undefined,
    description: summary || details ? markdown(details || summary) : "",
    sections: doc.sections.map(({ title, rows }) => ({
      title: TITLES[title],
      translate: true,
      rows: rows.map((row) => ({ name: null, type: null, html: markdown(xmlDocRow(row)) })),
    })),
  };
}

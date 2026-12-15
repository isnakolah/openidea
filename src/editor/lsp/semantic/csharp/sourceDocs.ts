/** C# documentation from the declaration's source, in place of what the server's hover keeps of it. */
import type { Location, Markup } from "@/bindings";
import { sourceRefHref } from "../../docLinks/sourceRef";
import { readFileLines } from "../../files";
import { splitHover } from "../../hoverParts";
import type { SourceDocs } from "../languages";
import { declarationAt } from "./declaration";
import { xmlDocMarkdown, xmlDocParts } from "./xmlDoc";

/** What the server says of this use rather than of the declaration: type arguments, nullability, anonymous types. */
const OF_THIS_USE = /^(?:T\w* is \S|'.+' (?:is|may be) |\*\*Types:\*\*|- `'\w+ is new )/;

export async function csharpSourceDocs(markup: Markup, declared: Location): Promise<SourceDocs | null> {
  if (markup.kind !== "markdown" || !/\.cs$/i.test(declared.path)) return null;
  const lines = await readFileLines(declared.path);
  if (!lines) return null;
  const { line, col } = declared.range.start;
  const found = declarationAt(lines, line, col);
  if (!found) return null;
  const type = found.type && {
    declaration: found.type,
    namespace: lines.map((l) => /^\s*namespace\s+([\p{L}\p{N}_.]+)/u.exec(l)?.[1]).find(Boolean),
  };
  const same = type ? { markup, ...type } : null;
  if (!found.comment) return same;
  const { from, to } = found.comment;
  const doc = xmlDocParts({
    lines: lines.slice(from, to + 1),
    refHref: (at, start) => sourceRefHref({ path: declared.path, line: from + at, col: start }),
  });
  const name = /^@?([\p{L}\p{N}_]+)/u.exec((lines[line] ?? "").slice(col))?.[1] ?? "";
  const docs = found.parameter ? doc?.params.get(name) : doc && xmlDocMarkdown(doc);
  if (!docs) return same;
  const { signature, signatureLanguage, body } = splitHover(markup.value);
  const fence = signature && `\`\`\`${signatureLanguage ?? ""}\n${signature}\n\`\`\``;
  const use = body.split("\n").filter((l) => OF_THIS_USE.test(l));
  const value = [fence, docs, use.join("\n")].filter(Boolean).join("\n\n");
  return { markup: { kind: "markdown", value }, ...type };
}

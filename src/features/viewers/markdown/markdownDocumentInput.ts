/**
 * "Open as document": Markdown text (an agent reply) as a Read view tab. Other features reach it
 * through the `markdown.openAsDocument` action with an {@link OpenAsDocumentArg}.
 */
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { maybeEditorService, setDocumentAuthor, type EditorInput } from "@/workbench/contributions";

export const MARKDOWN_DOCUMENT_KIND = "markdown-document";
export const OPEN_AS_DOCUMENT = "markdown.openAsDocument";

export interface OpenAsDocumentArg {
  text: string;
  /** The tab title; defaults to the text's first heading. */
  title?: string;
  /** The folder relative links in the text are relative to (an agent task's folder). */
  cwd?: string;
  /** The agent task whose reply this is: comments on the document go to its chat. */
  task?: string;
}

export interface MarkdownDocumentData {
  title: string;
  text: string;
  /** Where the document is taken to live, for its relative links; no file is written. */
  path: string;
}

export function isOpenAsDocumentArg(arg: unknown): arg is OpenAsDocumentArg {
  return !!arg && typeof arg === "object" && typeof (arg as OpenAsDocumentArg).text === "string";
}

const TITLE_LENGTH = 60;

/** The first heading of `text`, else its first line, shortened for a tab. */
export function documentTitle(text: string): string {
  const heading = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(text)?.[1];
  const line =
    heading ??
    text
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ??
    "";
  const plain = line.replace(/[*_`[\]]/g, "").trim();
  return plain.length > TITLE_LENGTH ? `${plain.slice(0, TITLE_LENGTH - 1)}…` : plain;
}

/** FNV-1a of `text`, so opening the same reply again shows its tab. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function documentInput(arg: OpenAsDocumentArg): EditorInput {
  const id = hash(arg.text);
  const base = (arg.cwd ?? useProject.getState().project?.root ?? "").replace(/\/$/, "");
  const data: MarkdownDocumentData = {
    title: arg.title?.trim() || documentTitle(arg.text) || tx("Agent reply"),
    text: arg.text,
    path: `${base}/agent-reply-${id}.md`,
  };
  return {
    kind: MARKDOWN_DOCUMENT_KIND,
    key: `${MARKDOWN_DOCUMENT_KIND}:${id}`,
    data,
  };
}

export async function openAsDocument(arg: OpenAsDocumentArg): Promise<void> {
  const input = documentInput(arg);
  if (arg.task) setDocumentAuthor((input.data as MarkdownDocumentData).path, arg.task);
  await maybeEditorService()?.openInput(input, { focus: true });
}

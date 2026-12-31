import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { loadMarkdown } from "@/editor/lsp/markdown";
import { followDocReference, renderDocComments, renderedDocsExtension, renderedRanges } from "./renderedDocs";
import { docRefOffset, renderXmlDoc, xmlDocContent } from "./xmlDocRender";

const plain = (md: string) => md;

const LIST_TODOS = `/// <summary>List todos</summary>
    /// <remarks>
    /// Returns a page of todos as { <see cref="Page{T}.Data"/>, <see cref="Page{T}.NextCursor"/> }.
    /// Pass <see cref="Page{T}.NextCursor"/> back as <paramref name="Cursor"/> for the next page.
    /// </remarks>
    /// <param name="Limit">At least <c>1</c>.</param>
    /// <returns>The <see cref="Page{T}"/>.</returns>`;

describe("renderXmlDoc", () => {
  it("shows every reference in its sentence", () => {
    const doc = renderXmlDoc(LIST_TODOS, plain);
    if (typeof doc === "string") throw new Error("not read as XML");
    const shown = (md: string) => md.replace(/\]\(#doc-ref:\d+\)/g, "](ref)");
    expect(doc.summary).toBe("List todos");
    expect(shown(doc.description)).toBe(
      "Returns a page of todos as { [`Page<T>.Data`](ref), [`Page<T>.NextCursor`](ref) }. " +
        "Pass [`Page<T>.NextCursor`](ref) back as `Cursor` for the next page.",
    );
    expect(doc.sections.map((s) => [s.title, s.rows.map((r) => [r.name, shown(r.html)])])).toEqual([
      ["Params", [["Limit", "At least `1`."]]],
      ["Returns", [[null, "The [`Page<T>`](ref)."]]],
    ]);
  });

  it("links a reference to where the comment spells its name", () => {
    const doc = renderXmlDoc(LIST_TODOS, plain);
    const hrefs = [...(typeof doc === "string" ? "" : doc.description).matchAll(/\]\((#[^)]+)\)/g)].map((m) => m[1]!);
    expect(hrefs.map((href) => LIST_TODOS.slice(docRefOffset(href)!).match(/^\w+/)![0])).toEqual([
      "Data",
      "NextCursor",
      "NextCursor",
    ]);
  });

  it("keeps a lone summary as the text", () => {
    expect(renderXmlDoc("/// <summary>Only this.</summary>", plain)).toMatchObject({
      summary: undefined,
      description: "Only this.",
    });
  });

  it("names the references of XML that does not parse", () => {
    expect(renderXmlDoc('/// <summary>A List<int> of <see cref="Page"/>', plain)).toBe(
      "/// <summary>A List<int> of `Page`",
    );
  });
});

describe("xmlDocContent", () => {
  it.each([
    ["/// <summary>Text</summary>", true],
    ['/// <seealso cref="Page"/>', true],
    ["/// <summary>\n/// </summary>", false],
    ["/// <inheritdoc/>", false],
    ["/// Rust **docs**.", null],
    ["/// <details>\n/// <summary>Rust</summary>", null],
  ])("%j → %s", (comment, says) => expect(xmlDocContent(comment, "line")).toBe(says));
});

describe("in the editor", () => {
  let view: EditorView | undefined;
  afterEach(() => view?.destroy());

  const open = async (doc: string, follow = vi.fn()) => {
    await loadMarkdown();
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        extensions: [
          EditorState.languageData.of(() => [{ commentTokens: { line: "//" } }]),
          renderedDocsExtension,
          renderDocComments.of(true),
          followDocReference.of(follow),
        ],
      }),
    });
    return follow;
  };

  it("follows a clicked reference from where the comment is now", async () => {
    const follow = await open(`class A {\n    ${LIST_TODOS}\n    int x;\n}`);
    view!.dispatch({ changes: { from: 0, insert: "// moved\n" } });
    const link = [...view!.dom.querySelectorAll<HTMLElement>(".cm-openidea-renderedDoc a")].find(
      (a) => a.textContent === "Page<T>.NextCursor",
    )!;
    link.click();
    expect(follow).toHaveBeenCalledOnce();
    const [, pos, , source] = follow.mock.calls[0]!;
    expect(view!.state.sliceDoc(pos, pos + 10)).toBe("NextCursor");
    expect(source).toBe(false);
  });

  it("leaves an inherited comment as source", async () => {
    await open("/// <inheritdoc/>\nint x;");
    expect(renderedRanges(view!.state)).toEqual([]);
  });
});

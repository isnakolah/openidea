import { afterEach, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  inheritDocs,
  renderDocComments,
  renderedDocsExtension,
  renderedRanges,
  type InheritDocs,
} from "@/editor/core/cm/renderedDocs";
import { loadMarkdown } from "@/editor/lsp/markdown";
import { commentAbove } from "./inheritedDocs";

let view: EditorView | undefined;
afterEach(() => view?.destroy());

async function open(doc: string, inherit?: InheritDocs) {
  await loadMarkdown();
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        EditorState.languageData.of(() => [{ commentTokens: { line: "//", block: { open: "/*", close: "*/" } } }]),
        renderedDocsExtension,
        renderDocComments.of(true),
        ...(inherit ? [inheritDocs.of(inherit)] : []),
      ],
    }),
  });
  return view.dom.querySelector<HTMLElement>(".cm-openidea-renderedDoc");
}

it("shows the inherited comment after the comment's own words, and where it is from", async () => {
  const follow = vi.fn();
  const dom = await open("/// <summary>Rounds.</summary>\n/// <inheritdoc/>\nint x;", (_view, _comment, show) => {
    show({
      name: "IOrderService.Total",
      comment: { text: "    /// <summary>The price.</summary>\n    /// <returns>A total.</returns>", style: "line" },
      refHref: () => "#",
      open: follow,
    });
    return () => {};
  });
  expect(dom!.textContent!.replace(/\n/g, "")).toBe("Rounds.The price.Returns:A total.From IOrderService.Total");
  dom!.querySelector<HTMLElement>(".cm-openidea-renderedDocFrom a")!.click();
  expect(follow).toHaveBeenCalledWith(null);
});

it("says so when nothing is written there", async () => {
  const dom = await open("/// <inheritdoc/>\nint x;", (_view, _comment, show) => {
    show({ name: "IOrderService.Total", comment: null, refHref: () => "#", open() {} });
    return () => {};
  });
  expect(dom!.textContent).toBe("Nothing is written in IOrderService.Total");
});

it("keeps the source where nothing can tell what is inherited", async () => {
  await open("/// <inheritdoc/>\nint x;");
  expect(renderedRanges(view!.state)).toEqual([]);
});

it("finds the comment above a declaration, past its attributes", () => {
  const cs = ["/// <summary>One.</summary>", "[Pure]", "Money Total(Order order);"];
  expect(commentAbove(cs, { line: 2, col: 6 })).toEqual({ from: 0, to: 0 });
  const java = ["int a;", "/**", " * One.", " */", "@Override", "Money total();"];
  expect(commentAbove(java, { line: 5, col: 6 })).toEqual({ from: 1, to: 3 });
  expect(commentAbove(["int a;", "int b;"], { line: 1, col: 4 })).toBeNull();
});

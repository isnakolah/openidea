import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";

const { WORKING, texts, lspSemanticTokens, attachDocument } = vi.hoisted(() => {
  /** The working copy, and the file at the commit and at its parent. */
  const WORKING = "class Foo {\n  Bar bar;\n  void Run() {}\n}\n";
  const texts: Record<string, string> = {
    abc123: WORKING,
    "abc123^": "class Foo {\n  Baz bar;\n}\n",
  };
  // `Foo` and `Bar` are types, `Run` a method, as Roslyn reports them for the working copy.
  const lspSemanticTokens = vi.fn(async () => ({
    status: "ok" as const,
    data: {
      data: [0, 6, 3, 0, 0, 1, 2, 3, 0, 0, 2, 7, 3, 1, 0],
      tokenTypes: ["class", "method"],
      tokenModifiers: [] as string[],
    },
  }));
  const attachDocument = vi.fn((path: string) =>
    Promise.resolve({
      path,
      doc: 3,
      text: () => WORKING,
      lineEnding: () => "lf",
      readOnly: false,
      subscribeReadOnly: () => () => {},
      subscribeExternalChanges: () => () => {},
      synced: () => Promise.resolve(),
      extension: [],
      context: () => ({ doc: 3, path, language: "csharp", uiMode: null, readOnly: false }),
      save: () => Promise.resolve(),
      release: vi.fn(),
    }),
  );
  return { WORKING, texts, lspSemanticTokens, attachDocument };
});

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    commands: {
      ...real.commands,
      lspSemanticTokens,
      fsProbe: () => Promise.resolve({ status: "ok", data: { size: 3, binary: false, tooLarge: false } }),
      vcsFileAt: (_path: string, rev: string) => Promise.resolve({ status: "ok", data: texts[rev] ?? "" }),
      fsReadText: () => Promise.resolve({ status: "ok", data: WORKING }),
    },
  };
});

vi.mock("@/editor/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/editor/api")>()),
  attachDocument,
}));

import { registerEditorContribution } from "@/editor/api";
import { revisionSemanticExtension } from "@/editor/lsp/semantic/revision";
import { DiffEditor } from "../DiffEditor";
import { diffInput } from "../diffInput";

beforeAll(() => {
  registerEditorContribution({
    id: "lsp",
    extensions: () => [],
    revisionDocumentExtensions: revisionSemanticExtension,
  });
});
afterEach(cleanup);

const panes = () => document.querySelectorAll<HTMLElement>(".cm-mergeViewEditor .cm-editor");
const marked = (index: number, cls: string) =>
  [...EditorView.findFromDOM(panes()[index]!)!.contentDOM.querySelectorAll(`.${cls}`)].map((e) => e.textContent);

describe("a commit's diff", () => {
  it("gives both revision sides the working copy's semantic colours on the lines they share with it", async () => {
    render(
      <DiffEditor
        input={diffInput({
          path: "/p/Foo.cs",
          left: { type: "rev", rev: "abc123^" },
          right: { type: "rev", rev: "abc123" },
        })}
      />,
    );
    await waitFor(() => expect(panes().length).toBe(2));
    // The commit's text is the working copy's: every token applies.
    await waitFor(() => expect(marked(1, "cm-sem-type")).toEqual(["Foo", "Bar"]));
    expect(marked(1, "cm-sem-function")).toEqual(["Run"]);
    // The parent changed `Bar` to `Baz` and has no `Run`: only the shared line is coloured.
    await waitFor(() => expect(marked(0, "cm-sem-type")).toEqual(["Foo"]));
    expect(marked(0, "cm-sem-function")).toEqual([]);
    expect(attachDocument).toHaveBeenCalledWith("/p/Foo.cs");
    // One request for the working copy serves both sides.
    expect(lspSemanticTokens).toHaveBeenCalledTimes(1);
  });
});

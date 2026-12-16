import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, screen } from "@testing-library/react";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { defineLineInlays } from "@/workbench/review/lineInlays";

afterEach(cleanup);

function editor(...extensions: Extension[]) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({ state: EditorState.create({ doc: "a\nb\nc", extensions }), parent });
  return {
    view,
    dispose: () => {
      view.destroy();
      parent.remove();
    },
  };
}

const keys = () => [...document.querySelectorAll<HTMLElement>(".cm-lineInlay")].map((d) => d.dataset.inlay);

describe("defineLineInlays", () => {
  it("keeps each owner's inlays when another owner replaces its own", async () => {
    const comments = defineLineInlays();
    const review = defineLineInlays();
    const { view, dispose } = editor(comments.extension, review.extension);
    act(() => view.dispatch({ effects: comments.set([{ key: "c1", line: 0, content: <span>comment</span> }]) }));
    act(() => view.dispatch({ effects: review.set([{ key: "r1", line: 2, content: <span>review</span> }]) }));
    expect(await screen.findByText("comment")).toBeTruthy();
    expect(await screen.findByText("review")).toBeTruthy();
    expect(keys()).toEqual(["c1", "r1"]);

    act(() => view.dispatch({ effects: review.set([]) }));
    expect(keys()).toEqual(["c1"]);
    act(() => view.dispatch({ effects: [comments.set([]), review.set([{ key: "r2", line: 1, content: "x" }])] }));
    expect(keys()).toEqual(["r2"]);
    dispose();
  });

  it("follows edits above an inlay and starts with the initial inlays", async () => {
    const owner = defineLineInlays([{ key: "i", line: 1, content: <span>initial</span> }]);
    const { view, dispose } = editor(owner.extension);
    expect(await screen.findByText("initial")).toBeTruthy();
    act(() => view.dispatch({ changes: { from: 0, insert: "new\n" } }));
    const inlay = document.querySelector(".cm-lineInlay")!;
    expect(inlay.previousElementSibling?.textContent).toBe("b");
    dispose();
  });
});

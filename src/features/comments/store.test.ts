import { beforeEach, describe, expect, it } from "vitest";
import {
  closeComposer,
  dispatch,
  isCommentMode,
  openComposer,
  setActive,
  setCommentMode,
  updateComposer,
  useComments,
} from "./store";
import type { CommentThread } from "./model";

const target = { kind: "text" as const, quote: { exact: "x", prefix: "", suffix: "", start: 0, end: 1 } };

function thread(id: string): CommentThread {
  return {
    id,
    path: "/p/a.md",
    target,
    section: [],
    messages: [{ id: "m", author: "user", text: "note", at: 1 }],
    status: "draft",
    createdAt: 1,
    updatedAt: 1,
  };
}

beforeEach(() => {
  useComments.setState({
    root: null,
    loaded: true,
    threads: [],
    composers: [],
    active: null,
    modeTabs: [],
    focusedView: null,
  });
});

describe("comments store", () => {
  it("keeps one comment box per view", () => {
    const a = openComposer({ path: "/p/a.md", target, section: [], text: "@Claude ", view: "tab1" });
    const b = openComposer({ path: "/p/a.md", target, section: [], text: "@Claude ", view: "tab1" }, false);
    openComposer({ path: "/p/b.md", target, section: [], text: "", view: "tab2" });
    const { composers } = useComments.getState();
    expect(composers.map((c) => c.id)).toEqual(expect.arrayContaining([b.id]));
    expect(composers.some((c) => c.id === a.id)).toBe(false);
    expect(composers).toHaveLength(2);
    expect(b.focus).toBe(0);
  });

  it("updates and closes a box", () => {
    const c = openComposer({ path: "/p/a.md", target, section: [], text: "", view: "tab1" });
    updateComposer(c.id, { text: "hello" });
    expect(useComments.getState().composers[0]!.text).toBe("hello");
    closeComposer(c.id);
    expect(useComments.getState().composers).toEqual([]);
  });

  it("drops the open card when its thread goes away", () => {
    dispatch({ type: "add", thread: thread("t1") });
    setActive("t1");
    expect(useComments.getState().active).toBe("t1");
    dispatch({ type: "remove", id: "t1" });
    expect(useComments.getState().active).toBe(null);
  });

  it("turns Comment mode on and off per view", () => {
    setCommentMode("tab1", true);
    expect(isCommentMode("tab1")).toBe(true);
    expect(isCommentMode("tab2")).toBe(false);
    setCommentMode("tab1", false);
    expect(isCommentMode("tab1")).toBe(false);
  });
});

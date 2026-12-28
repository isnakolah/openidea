import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerEditorKind, type NotificationService } from "@/workbench/contributions";
import * as contributions from "@/workbench/contributions";
import { createMemoryBackend } from "./backend";
import { EditorController, useTabs } from "./controller";
import { findTab, initialTabsState, paneIds, splitPane, withGroup, type TabsState } from "./model/tabs";

const notify = vi.fn<NotificationService["notify"]>();
let ctrl: EditorController;
let off = () => {};

beforeEach(() => {
  notify.mockReset();
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  off = registerEditorKind({ kind: "board", component: () => null, title: () => "Work", singleton: true });
  ctrl = new EditorController(createMemoryBackend({ "/p/a.ts": "a", "/p/b.ts": "b" }));
  ctrl.start();
});
afterEach(() => {
  ctrl.stop();
  off();
  useTabs.setState(initialTabsState(), true);
  vi.restoreAllMocks();
});

const board = { kind: "board", key: "board" };
const isWhole = (s: TabsState) => {
  expect(paneIds(s).length).toBeGreaterThan(0);
  for (const id of paneIds(s)) expect(s.panes[id]).toBeDefined();
  expect(paneIds(s)).toContain(s.activePane);
};

it("opens a file where no editor group is left", async () => {
  useTabs.setState({ ...useTabs.getState(), panes: {}, activePane: "gone" }, true);
  await ctrl.openFile("/p/a.ts");
  const s = useTabs.getState();
  isWhole(s);
  expect(findTab(s, "file:/p/a.ts")?.paneId).toBe(s.activePane);
  expect(notify).not.toHaveBeenCalled();
});

it("keeps a group while the last tab closes and another opens", async () => {
  await ctrl.openInput(board);
  const at = findTab(useTabs.getState(), "board")!;
  const closing = ctrl.closeTab(at.paneId, at.tab.id);
  isWhole(useTabs.getState());
  await Promise.all([closing, ctrl.openFile("/p/a.ts")]);
  const s = useTabs.getState();
  isWhole(s);
  expect(findTab(s, "board")).toBeNull();
  expect(findTab(s, "file:/p/a.ts")).not.toBeNull();
});

it("opens a file whose group closed on the way beside the others", async () => {
  await ctrl.openFile("/p/a.ts");
  const first = useTabs.getState().activePane;
  const split = splitPane(useTabs.getState(), first, "row");
  useTabs.setState(split.state, true);
  const opening = ctrl.openFile("/p/b.ts", { pane: split.paneId });
  const { [split.paneId]: _, ...panes } = useTabs.getState().panes;
  useTabs.setState({ ...useTabs.getState(), panes, activePane: first }, true);
  const later = ctrl.openFile("/p/a.ts");
  await Promise.all([opening, later]);
  isWhole(useTabs.getState());
  expect(findTab(useTabs.getState(), "file:/p/b.ts")?.paneId).toBe(first);
});

it("opens a tab in the background beside the one in front, also while another one opens", async () => {
  const offBook = registerEditorKind({ kind: "book", component: () => null, title: () => "Book" });
  await ctrl.openInput(board, { pinned: true });
  await ctrl.openFile("/p/a.ts");
  const book = { kind: "book", key: "book" };
  await ctrl.openInput(book, { background: true, pinned: true, index: 1 });
  const keys = () => useTabs.getState().panes[useTabs.getState().activePane]!.tabs.map((t) => t.input.key);
  const front = () => ctrl.activeInput()?.key;
  expect(keys()).toEqual(["board", "book", "file:/p/a.ts"]);
  expect(front()).toBe("file:/p/a.ts");

  const opening = ctrl.openFile("/p/b.ts");
  await ctrl.openInput({ kind: "book", key: "other" }, { background: true });
  await opening;
  expect(front()).toBe("file:/p/b.ts");
  offBook();
});

it("says why a file did not open", async () => {
  const session = await ctrl.prepareClose();
  await expect(ctrl.openFile("/p/a.ts")).rejects.toThrow("The project is closing");
  expect(notify).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      title: "a.ts could not be opened",
      body: "The project is about to close. Finish or cancel that, then open it again.",
    }),
  );
  session.cancel();
  await ctrl.openFile("/p/a.ts");
  expect(findTab(useTabs.getState(), "file:/p/a.ts")).not.toBeNull();
});

it("a layout that lost its groups gets its tabs back in one", () => {
  const s = initialTabsState();
  expect(withGroup(s)).toBe(s);
  const tab = { id: "t", input: board, preview: false, pinned: true };
  const lost = { ...s, panes: { other: { id: "other", tabs: [tab], active: "t", mru: ["t"] } } };
  const whole = withGroup(lost);
  isWhole(whole);
  expect(whole.panes[whole.activePane]).toMatchObject({ tabs: [tab], active: "t" });
});

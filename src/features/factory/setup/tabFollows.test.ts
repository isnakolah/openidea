import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Setup } from "@/platform/ipc";
import { provideEditorService, type EditorService } from "@/workbench/contributions";
import { useSetup } from "./store";
import { followTab, SETUP_TAB } from "./tabFollows";
import { dropTab, wantTab } from "./wanted";

const setup = (id: string, idea: string | null = "A booking site") =>
  ({ id, idea, reading: false }) as unknown as Setup;
const WORK = { kind: "factory.board", key: "factory.board" };

let open: string[];
const openInput = vi.fn(async (input: { key: string }) => void open.push(input.key));
const closeInput = vi.fn(async (key: string) => void (open = open.filter((k) => k !== key)));

beforeEach(() => {
  open = [];
  openInput.mockClear();
  localStorage.clear();
  useSetup.setState({ setup: undefined });
  provideEditorService({
    openInput,
    closeInput,
    openTabs: () => open.map((key) => ({ input: { kind: key, key }, lastActive: 1 })),
  } as unknown as EditorService);
});

afterEach(() => provideEditorService(undefined));

it("opens the review in another window of the repository the person moves to", () => {
  // The CRT-799 worktree window started the review; the main checkout's window comes to the front.
  wantTab("review-1");
  const stop = followTab();
  useSetup.setState({ setup: setup("review-1") });
  expect(openInput).toHaveBeenCalledWith(SETUP_TAB, expect.objectContaining({ preview: false }));
  stop();
});

it("opens it again when the window is shown, not only when the review loads", () => {
  useSetup.setState({ setup: setup("review-1") });
  const stop = followTab();
  expect(openInput).not.toHaveBeenCalled();
  wantTab("review-1");
  window.dispatchEvent(new Event("focus"));
  expect(openInput).toHaveBeenCalledTimes(1);
  stop();
});

it("leaves a window alone that already shows it, or whose project has another review", () => {
  wantTab("review-1");
  open = [SETUP_TAB.key];
  const stop = followTab();
  useSetup.setState({ setup: setup("review-1") });
  open = [];
  useSetup.setState({ setup: setup("review-2") });
  expect(openInput).not.toHaveBeenCalled();
  stop();
});

it("stops following once the person closed the tab", () => {
  wantTab("review-1");
  dropTab();
  const stop = followTab();
  useSetup.setState({ setup: setup("review-1") });
  window.dispatchEvent(new Event("focus"));
  expect(openInput).not.toHaveBeenCalled();
  stop();
});

it("opens Work for an existing project, in place of the tab an older version left", () => {
  wantTab("review-1");
  open = [SETUP_TAB.key];
  const stop = followTab();
  useSetup.setState({ setup: setup("review-1", null) });
  expect(open).toEqual([WORK.key]);
  expect(openInput).toHaveBeenCalledExactlyOnceWith(WORK, { preview: false });
  stop();
});

it("opens nothing for a setup the team was started from", () => {
  wantTab("review-1");
  const stop = followTab();
  useSetup.setState({ setup: { ...setup("review-1", null), acceptedMs: 1 } });
  expect(openInput).not.toHaveBeenCalled();
  stop();
});

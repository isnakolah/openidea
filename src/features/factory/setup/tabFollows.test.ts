import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Setup } from "@/platform/ipc";
import { provideEditorService, type EditorService } from "@/workbench/contributions";
import { useSetup } from "./store";
import { dropTab, followTab, SETUP_TAB, wantTab } from "./tabFollows";

const setup = (id: string) => ({ id, reading: false }) as unknown as Setup;

let open: string[];
const openInput = vi.fn(async (input: { key: string }) => void open.push(input.key));

beforeEach(() => {
  open = [];
  openInput.mockClear();
  localStorage.clear();
  useSetup.setState({ setup: undefined });
  provideEditorService({
    openInput,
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

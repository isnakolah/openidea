import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useProject } from "@/platform/project";
import { registerEditorKind, registerEditorPlace } from "@/workbench/contributions";
import { createMemoryBackend } from "./backend";
import { EditorController, useTabs } from "./controller";
import { initialTabsState, inputsOf } from "./model/tabs";

let controller: EditorController;
let off: (() => void)[] = [];
const closed = vi.fn();

beforeEach(() => {
  closed.mockReset();
  controller = new EditorController(createMemoryBackend({}));
  controller.start();
  const kind = (kind: string, keepsState: boolean) =>
    registerEditorKind({ kind, title: (i) => i.key, component: () => null, keepsState, onClose: (i) => closed(i.key) });
  off = [kind("page", true), kind("plain", false)];
});
afterEach(() => {
  controller.stop();
  off.forEach((dispose) => dispose());
  useTabs.setState(initialTabsState(), true);
  useProject.setState({ project: null, settings: null });
});

const tabs = () => Object.values(useTabs.getState().panes).flatMap((p) => p.tabs);
async function openPlain(from: number, to: number) {
  // oxlint-disable-next-line no-await-in-loop -- the order of opening is what the limits go by
  for (let i = from; i <= to; i++) await controller.openInput({ kind: "plain", key: `plain:${i}` });
}

it("a live page stays behind in its place, however many views are looked at after it", async () => {
  off.push(
    registerEditorPlace({
      id: "work",
      takes: () => true,
      frame: () => null,
      title: () => "Work",
      icon: () => "web",
    }),
  );
  await controller.openInput({ kind: "page", key: "page" });
  await openPlain(1, 9);
  expect(tabs()).toHaveLength(1);
  const held = inputsOf(tabs()[0]!).map((i) => i.key);
  expect(held).toContain("page");
  expect(held).not.toContain("plain:1");
  expect(closed).not.toHaveBeenCalledWith("page");
  expect(closed).toHaveBeenCalledWith("plain:1");
});

it("the tab limit closes other tabs before a live page", async () => {
  useProject.setState({ settings: { editor: { tabs: { tabLimit: 1, closingPolicy: "lru" } } } as never });
  await controller.openInput({ kind: "page", key: "page" });
  await openPlain(1, 3);
  expect(tabs().map((t) => t.input.key)).toEqual(["page", "plain:3"]);
  expect(closed).not.toHaveBeenCalledWith("page");
});

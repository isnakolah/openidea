import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";

interface Tab {
  input: { kind: string; key: string };
  title: string;
  icon: string;
  lastActive: number;
}
let tabs: Tab[] = [];
let clock = 0;
const editor = {
  openTabs: () => tabs,
  openInput: async (input: Tab["input"], o?: { index?: number }) => {
    let tab = tabs.find((t) => t.input.key === input.key);
    if (!tab) tabs.splice(o?.index ?? tabs.length, 0, (tab = { input, title: "", icon: "", lastActive: 0 }));
    tab.lastActive = ++clock;
  },
  closeInput: (key: string) => void (tabs = tabs.filter((t) => t.input.key !== key)),
};
const show = vi.fn();
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<object>()),
  maybeEditorService: () => editor,
  toolWindowService: () => ({ show }),
  pickAgent: () => {},
}));

const { keepTabs, openTab, BOARD, PLAN } = await import("./tabs");
const { openWorkView } = await import("./workViews");
const { viewOf } = await import("./view");
const settle = () => new Promise((r) => setTimeout(r));
const keys = () => tabs.map((t) => t.input.key);
const front = () => tabs.toSorted((a, b) => b.lastActive - a.lastActive)[0]?.input.key;
const file = (): Tab => ({ input: { kind: "file", key: "/a.ts" }, title: "", icon: "", lastActive: ++clock });

let stop = () => {};
beforeEach(() => {
  tabs = [];
  useFactory.setState({ factory: undefined });
  stop = keepTabs();
});
afterEach(() => stop());

it("opens the one tab on the board for a project with a factory", async () => {
  useFactory.setState({ factory: tableForTwo() });
  await settle();
  expect(keys()).toEqual([BOARD]);
  expect(front()).toBe(BOARD);
});

it("opens nothing for a project without one", async () => {
  tabs = [file()];
  useFactory.setState({ factory: null });
  await settle();
  expect(keys()).toEqual(["/a.ts"]);
});

it("keeps the file the person was in in front", async () => {
  tabs = [file()];
  useFactory.setState({ factory: tableForTwo() });
  await settle();
  expect(keys()).toEqual([BOARD, "/a.ts"]);
  expect(front()).toBe("/a.ts");
});

it("does not cover a tab asked for meanwhile", async () => {
  tabs = [file()];
  useFactory.setState({ factory: tableForTwo() });
  await openTab(PLAN);
  await settle();
  expect(front()).toBe(PLAN);
});

it("opens Work on one of its views, which is there again after a restart", async () => {
  const factory = tableForTwo();
  useFactory.setState({ factory });
  await settle();
  await openTab(PLAN);
  await openWorkView("standup");
  expect(front()).toBe(BOARD);
  expect(viewOf(factory.projectId).view).toBe("standup");
  expect(JSON.parse(localStorage.getItem(`openidea.factory.board.${factory.projectId}`)!)).toMatchObject({
    view: "standup",
  });
});

it("opens it once: a tab the person closed stays closed", async () => {
  const factory = tableForTwo();
  useFactory.setState({ factory });
  await settle();
  editor.closeInput(BOARD);
  useFactory.setState({ factory: { ...factory, revision: factory.revision + 1 } });
  await settle();
  expect(keys()).toEqual([]);
});

it("takes it away when the project has no factory any more", async () => {
  useFactory.setState({ factory: tableForTwo() });
  await settle();
  useFactory.setState({ factory: null });
  await vi.waitFor(() => expect(keys()).toEqual([]));
});

it("leaves Work open when the factory was turned off, to turn it on again", async () => {
  const off = tableForTwo();
  useFactory.setState({ factory: off });
  await settle();
  setScene({ factory: null, off });
  const asked = vi.spyOn(sampleClient, "kept");
  useFactory.setState({ factory: null });
  await vi.waitFor(() => expect(asked).toHaveBeenCalled());
  await settle();
  expect(keys()).toEqual([BOARD]);
  setScene(null);
});

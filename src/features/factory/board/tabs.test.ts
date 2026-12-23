import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { historyRead } from "../sample/setup";
import { begin, hasBegun, putAway } from "../setup/page/begun";
import { useSetup } from "../setup/store";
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
  localStorage.clear();
  putAway();
  setScene(null);
  useSetup.setState(useSetup.getInitialState(), true);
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

it("opens a factory that an earlier version started on its board, not on the start page", async () => {
  const { startedMs: _at, startCanBeUndone: _can, ...older } = tableForTwo();
  // The start page was asked for earlier; the factory is there all the same.
  begin();
  useSetup.setState({ setup: null });
  useFactory.setState({ factory: older as never });
  await settle();
  expect(keys()).toEqual([BOARD]);
  expect(front()).toBe(BOARD);
  expect(hasBegun()).toBe(false);
});

it("opens nothing for a project without one that nobody makes a factory", async () => {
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

it("keeps Work while the project is made a factory, also after a restart, until it is put away", async () => {
  begin();
  tabs = [{ ...file(), input: { kind: BOARD, key: BOARD } }];
  useFactory.setState({ factory: null });
  await settle();
  expect(keys()).toEqual([BOARD]);

  // The next session finds the restored tab.
  stop();
  useFactory.setState({ factory: undefined });
  stop = keepTabs();
  useFactory.setState({ factory: null });
  await settle();
  expect(keys()).toEqual([BOARD]);

  putAway();
  useFactory.setState({ factory: undefined });
  useFactory.setState({ factory: null });
  await vi.waitFor(() => expect(keys()).toEqual([]));
});

it("keeps Work when the start was taken back: the plan is open there again", async () => {
  const factory = tableForTwo();
  setScene({ factory: null, setup: historyRead() });
  useFactory.setState({ factory });
  await settle();
  const asked = vi.spyOn(sampleClient, "setup");
  useFactory.setState({ factory: null });
  await vi.waitFor(() => expect(asked).toHaveBeenCalled());
  await settle();
  expect(keys()).toEqual([BOARD]);
});

it("goes on as the board of the factory that was started there", async () => {
  begin();
  tabs = [{ ...file(), input: { kind: BOARD, key: BOARD } }];
  useFactory.setState({ factory: null });
  await settle();
  useFactory.setState({ factory: tableForTwo() });
  await settle();
  expect(keys()).toEqual([BOARD]);
  // It is a factory now: without it the tab goes.
  useFactory.setState({ factory: null });
  await vi.waitFor(() => expect(keys()).toEqual([]));
});

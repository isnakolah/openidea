/** Start in the real editor area: two tasks begin together, each in a worktree of its own. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activate as activateEditor } from "@/editor/core";
import { useTabs } from "@/editor/core/controller";
import { initialTabsState } from "@/editor/core/model/tabs";
import { activateAgentsTab } from "@/features/agents/place/place";
import { emitLocalIdeEvent, type FactorySnapshot } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  keepPlace,
  maybeEditorService,
  registerEditorKind,
  shownPlace,
  useWorkPlaces,
} from "@/workbench/contributions";
import { EditorArea } from "@/workbench/EditorArea";
import { activate } from "../index";
import { currentScene, setScene } from "../sample/scene";
import { setupPageScenes } from "../sample/scenes/setupPage";
import { twoAtWork } from "../sample/setupWay";
import { useFactory } from "../store";
import { loadSetup, useSetup } from "./store";

const BOARD = { kind: "factory.board", key: "factory.board" };
const settle = (ms = 100) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
const active = () => {
  const { panes, activePane } = useTabs.getState();
  return panes[activePane]?.tabs.find((t) => t.id === panes[activePane]!.active)?.input.key;
};
const board = () => document.querySelector("[data-factory-board]");
const changed = (revision: number) => emitLocalIdeEvent({ type: "factoryChanged", revision, tasks: [] });

let stops: (() => unknown)[] = [];
let errors: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  errors = vi.spyOn(console, "error");
  Element.prototype.scrollIntoView ??= () => {};
  setScene(setupPageScenes.SetupReady!());
  useProject.setState({ project: { root: "/dev/orders", name: "orders", displayName: "orders" } as never });
  const stopEditor = activateEditor() as unknown;
  stops = [
    typeof stopEditor === "function" ? (stopEditor as () => void) : () => {},
    activateAgentsTab(),
    activate(),
    registerEditorKind({ kind: "notes", component: () => <p>Notes</p>, title: () => "Notes" }),
  ];
  render(<EditorArea />);
  await settle();
  await act(() => loadSetup());
  await maybeEditorService()!.openInput(BOARD);
  await settle();
});
afterEach(() => {
  cleanup();
  stops.reverse().forEach((stop) => stop());
  setScene(null);
  useTabs.setState(initialTabsState(), true);
  useFactory.setState({ factory: undefined });
  useSetup.setState(useSetup.getInitialState(), true);
  vi.restoreAllMocks();
});

/** The host answers the start with two tasks at work. */
function startsTwo(meanwhile: () => Promise<unknown> = async () => {}) {
  const { answers } = currentScene()!;
  const start = answers!.activate!;
  answers!.activate = async (revision, withoutTasks) => {
    await start(revision, withoutTasks);
    currentScene()!.factory = twoAtWork(currentScene()!.factory!);
    changed(1);
    await meanwhile();
  };
}
const press = () => act(async () => screen.getByRole("button", { name: /^Start on/ }).click());

it("lands on the board with both tasks, and files still open", async () => {
  startsTwo();
  await press();
  await settle(200);
  const building = currentScene()!.factory!.members.filter((m) => m.state === "working" && m.worktree);
  expect(building.map((m) => m.name)).toEqual(["Builder-1", "Builder-2"]);
  expect(active()).toBe(BOARD.key);
  expect(board()).toBeVisible();
  // The arrows go on from a card, not from "Undo the Start…".
  expect(document.activeElement?.closest("[data-card]")).toBeTruthy();
  // Neither worktree is in Git's list yet: the places come from the team alone.
  expect(useWorkPlaces.getState().places.map((p) => p.root)).toEqual(
    expect.arrayContaining(["/dev/orders", ...building.map((m) => m.worktree)]),
  );
  await act(async () => maybeEditorService()!.openInput({ kind: "notes", key: "notes" }));
  expect(screen.getByText("Notes", { selector: "p" })).toBeVisible();
  expect(errors).not.toHaveBeenCalled();
});

it("gives the keyboard to the first control when the tab opens, and again when it is come back to", async () => {
  const start = () => screen.getByRole("button", { name: /^Start on/ });
  expect(start()).toHaveFocus();
  await act(async () => maybeEditorService()!.openInput({ kind: "notes", key: "notes" }));
  expect(screen.queryByRole("button", { name: /^Start on/ })).toBeNull();
  await act(async () => maybeEditorService()!.openInput(BOARD));
  await settle();
  expect(start()).toHaveFocus();
  act(() => start().blur());
  act(() => maybeEditorService()!.focus!());
  expect(start()).toHaveFocus();
});

it("leaves the keyboard on the page after a press on its empty space, where the stroke still starts", async () => {
  const activate = vi.spyOn(currentScene()!.answers!, "activate");
  const page = document.querySelector<HTMLElement>("[data-setup]")!;
  act(() => page.focus());
  expect(page).toHaveFocus();
  await act(async () => void fireEvent.keyDown(page, { key: "Enter", metaKey: true, ctrlKey: true }));
  expect(activate).toHaveBeenCalledTimes(1);
});

it("a press beside the page is no wish for its button", () => {
  const box = document.querySelector<HTMLElement>("[data-editor-focus]")!;
  fireEvent.pointerDown(box);
  act(() => box.focus());
  expect(box).toHaveFocus();
  fireEvent.pointerUp(box);
});

it("follows the tab while the folder of the place that was kept is not there", async () => {
  startsTwo();
  await press();
  act(() => keepPlace("task:999"));
  await settle(200);
  expect(shownPlace()).toMatchObject({ root: "/dev/orders", isProject: true });
  await act(async () => maybeEditorService()!.openInput({ kind: "notes", key: "notes" }));
  expect(screen.getByText("Notes", { selector: "p" })).toBeVisible();
  act(() => keepPlace(null));
});

it("comes back to Work when another page was opened while it started", async () => {
  startsTwo(async () => maybeEditorService()!.openInput({ kind: "notes", key: "notes" }));
  await press();
  await settle(200);
  expect(active()).toBe(BOARD.key);
});

it("opens Work again when the factory was not read for a moment", async () => {
  startsTwo();
  await press();
  await settle();
  const factory: FactorySnapshot = currentScene()!.factory!;
  currentScene()!.factory = null;
  changed(2);
  await settle();
  currentScene()!.factory = factory;
  changed(3);
  await settle(200);
  expect(active()).toBe(BOARD.key);
  expect(board()).toBeVisible();
});

it("a card the board cannot draw leaves the tab row and the other pages", async () => {
  startsTwo(async () => {
    const { factory } = currentScene()!;
    // What a host of another version may leave out.
    currentScene()!.factory = { ...factory!, columns: undefined as never, cards: undefined as never };
  });
  errors.mockImplementation(() => {});
  await press();
  await settle(200);
  expect(screen.getAllByRole("tab").length).toBeGreaterThan(0);
  await act(async () => maybeEditorService()!.openInput({ kind: "notes", key: "notes" }));
  expect(screen.getByText("Notes", { selector: "p" })).toBeVisible();
});

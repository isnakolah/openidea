import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { provideBrowserPages, useBrowserPages, useWebRunConfigs } from "@/workbench/contributions";
import { samplePages } from "../sample/browserPages";
import { currentScene, setScene, type Scene } from "../sample/scene";
import { browserScenes } from "../sample/scenes/browser";
import { quickScenes } from "../sample/scenes/quick";
import { useFactory } from "../store";
import { useBrowserView } from "./browserModel";
import { BrowserView } from "./BrowserView";

const DRIVEN = { session: "sample-browser-tester", url: "http://localhost:5173/checkout" };

const MAIN = { id: "npm:dev", name: "dev", url: "http://localhost:5174/", running: false };

function show(name: string, driven?: typeof DRIVEN) {
  const scene: Scene = (browserScenes[name] ?? quickScenes[name])!();
  setScene(scene);
  provideBrowserPages(samplePages(driven));
  useFactory.setState({
    factory: scene.factory,
    details: new Map(Object.entries(scene.tasks ?? {}).map(([id, detail]) => [Number(id), detail])),
  });
  return render(<BrowserView />);
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const tester = () => currentScene()!.factory!.members.find((m) => m.name === "Tester-2")!;

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  useBrowserView.setState(useBrowserView.getInitialState(), true);
});
afterEach(() => {
  cleanup();
  setScene(null);
  provideBrowserPages(null);
  useWebRunConfigs.setState({ configs: [] });
  vi.restoreAllMocks();
});

it("shows who drives, where, and what was tried", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  show("Browser", DRIVEN);
  expect(screen.getByRole("status").textContent).toContain("The Tester is driving");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Address" }).value).toBe("localhost:5173/checkout");
  const beside = within(screen.getByRole("complementary", { name: "What was tried" }));
  expect(beside.getAllByRole("listitem")).toHaveLength(4);
  expect(beside.getByText(/14 requests/).textContent).toBe("14 requests, 1 refused (409)");
  expect(beside.getByText("Test clock").nextElementSibling?.textContent).toBe("22:30");
  fireEvent.click(beside.getByRole("button", { name: "Opened the menu at 22:30" }));
  expect(run).toHaveBeenCalledWith("factory.task.proof", {
    proof: expect.objectContaining({ digest: "browser-menu" }),
  });
});

it("takes the product and hands it back with the same button", async () => {
  show("Browser", DRIVEN);
  button("Take Over").focus();
  fireEvent.click(button("Take Over"));
  await screen.findByRole("button", { name: "Hand Back" });
  expect(tester().state).toBe("paused");
  expect(screen.getByRole("status").textContent).toContain("You are driving");
  expect(screen.getByText("You are driving. The Tester waits.")).toBeTruthy();
  expect(document.activeElement).toBe(button("Hand Back"));
  fireEvent.click(button("Hand Back"));
  await screen.findByRole("button", { name: "Take Over" });
  expect(tester().state).toBe("working");
  expect(screen.getByRole("status").textContent).toContain("The Tester is driving");
});

it("says when an address is none, and goes to one that is", () => {
  show("Browser", DRIVEN);
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Address" });
  fireEvent.change(field, { target: { value: "no address" } });
  fireEvent.submit(field);
  expect(field.getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(field, { target: { value: "localhost:5173/menu" } });
  fireEvent.submit(field);
  expect(field.getAttribute("aria-invalid")).toBeNull();
  expect(field.value).toBe("localhost:5173/menu");
});

it("offers to start the app and nothing else when no task has a result", () => {
  useWebRunConfigs.setState({ configs: [MAIN] });
  show("BrowserEmpty");
  expect(screen.getByText("Nothing is running")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^(Start|Play)/ })).toEqual([button("Start the App")]);
  // Where it will serve can be read and copied; there is no page to send anywhere.
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Address" });
  expect(field.value).toBe("localhost:5174/");
  expect(field.readOnly).toBe(true);
});

it("offers the result of a task and the last recording", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  useWebRunConfigs.setState({ configs: [MAIN] });
  show("BrowserStart");
  expect(button("Start the App")).toBeTruthy();
  expect(button("Start the Result of ORD-733")).toBeTruthy();
  fireEvent.click(button(/^Play the last recording, #46/));
  expect(run).toHaveBeenCalledWith("factory.task.proof", {
    proof: expect.objectContaining({ digest: "browser-paying" }),
  });
});

it("keeps several results behind one button", () => {
  useWebRunConfigs.setState({ configs: [MAIN] });
  show("BrowserStart");
  const { details } = useFactory.getState();
  const of52 = details.get(52)!;
  const card = currentScene()!.factory!.cards.find((c) => c.id === 45)!;
  act(() => useFactory.setState({ details: new Map(details).set(45, { ...of52, card }) }));
  expect(screen.queryByRole("button", { name: "Start the Result of ORD-733" })).toBeNull();
  fireEvent.click(button("Start a Task's Result"));
  expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
    "ORD-741 Photo menu",
    "ORD-733 Refuse orders after closing",
  ]);
});

it("keeps the keyboard in the view while a result starts, when it shows and when it fails", () => {
  useWebRunConfigs.setState({ configs: [MAIN] });
  show("BrowserStart");
  const starting = (shown: "merged" | null) => act(() => useBrowserView.setState({ starting: shown }));
  button("Start the App").focus();
  starting("merged");
  expect(document.activeElement).toBe(screen.getByText("Starting the app"));
  starting(null);
  expect(document.activeElement).toBe(button("Start the App"));

  starting("merged");
  act(() => useWebRunConfigs.setState({ configs: [{ ...MAIN, running: true }] }));
  expect(screen.getByTitle("Trattoria Nove")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Address" }));

  // Somebody who went on elsewhere meanwhile is left there.
  act(() => useWebRunConfigs.setState({ configs: [MAIN] }));
  starting("merged");
  const elsewhere = document.body.appendChild(document.createElement("button"));
  elsewhere.focus();
  act(() => useWebRunConfigs.setState({ configs: [{ ...MAIN, running: true }] }));
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});

it("leaves the keyboard where it went when the view is drawn after the start", () => {
  useWebRunConfigs.setState({ configs: [MAIN] });
  const answer = document.body.appendChild(document.createElement("button"));
  answer.focus();
  useBrowserView.setState({ starting: "merged" });
  show("BrowserStart");
  expect(screen.getByText("Starting the app")).toBeTruthy();
  expect(document.activeElement).toBe(answer);
  act(() => useWebRunConfigs.setState({ configs: [{ ...MAIN, running: true }] }));
  expect(screen.getByTitle("Trattoria Nove")).toBeTruthy();
  expect(document.activeElement).toBe(answer);
  answer.remove();
});

it("changes what is watched from the App row", () => {
  useWebRunConfigs.setState({ configs: [{ ...MAIN, running: true }] });
  show("Browser", DRIVEN);
  fireEvent.click(button("worktree of ORD-733"));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Main checkout" }));
  expect(button("main checkout")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Address" }).value).toBe("localhost:5174/");
});

it("leads to the run configurations when none serves a page", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  show("BrowserEmpty");
  expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
  fireEvent.click(button("Edit Configurations…"));
  expect(run).toHaveBeenCalledWith("run.editConfigs");
});

it("points to the tab where a game runs", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  const off = actions.registerAction({ id: "game.place", title: "Game", run: () => {} });
  show("BrowserGame");
  expect(screen.getByText("This product runs in Game, not in a browser")).toBeTruthy();
  expect(screen.queryByRole("toolbar")).toBeNull();
  fireEvent.click(button("Open Game"));
  expect(run).toHaveBeenCalledWith("game.place", { task: null });
  off();
});

const address = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Address" });

it("keeps a typed address when the person clicks elsewhere, until Escape or the page moves on", () => {
  show("Browser", DRIVEN);
  const type = (value: string) => {
    fireEvent.focus(address());
    fireEvent.change(address(), { target: { value } });
    fireEvent.blur(address());
  };
  type("localhost:5173/orders?open=1");
  expect(address().value).toBe("localhost:5173/orders?open=1");
  cleanup();
  // The view was left and came back.
  render(<BrowserView />);
  expect(address().value).toBe("localhost:5173/orders?open=1");
  fireEvent.keyDown(address(), { key: "Escape" });
  expect(address().value).toBe("localhost:5173/checkout");

  type("localhost:5173/orders");
  act(() => void useBrowserPages.getState().service!.navigate("driven", "localhost:5173/menu"));
  expect(address().value).toBe("localhost:5173/menu");
});

it("stays on the page of a result when its Tester is done, and never shows the page of another", () => {
  useWebRunConfigs.setState({ configs: [{ ...MAIN, running: true }] });
  show("Browser", DRIVEN);
  const { factory, details } = useFactory.getState();
  const url = "http://localhost:5173/";
  const detail = details.get(52)!;
  act(() =>
    useFactory.setState({
      factory: { ...factory!, members: factory!.members.map((m) => ({ ...m, state: "idle", session: null })) },
      details: new Map(details).set(52, { ...detail, workspace: { ...detail.workspace, running: url } }),
    }),
  );
  expect(address().value).toBe("localhost:5173/checkout");
  const open = vi.spyOn(useBrowserPages.getState().service!, "open");
  act(() => useBrowserView.setState({ project: factory!.projectId, chosen: "merged" }));
  expect(open).toHaveBeenCalledWith(MAIN.url, ["driven"]);
  expect(address().value).toBe("localhost:5174/");
  act(() => useBrowserView.setState({ chosen: 52 }));
  expect(address().value).toBe("localhost:5173/checkout");
  expect(open).toHaveBeenCalledOnce();
});

describe("the result of a quick task", () => {
  const OWN = "http://localhost:5174/";
  /** #56 with its own copy running. */
  function running(name: string) {
    useWebRunConfigs.setState({ configs: [{ ...MAIN, url: "http://localhost:5173/", running: true }] });
    useBrowserView.setState({ project: "table-for-two", chosen: 56 });
    const view = show(name);
    const { details } = useFactory.getState();
    const detail = details.get(56)!;
    act(() =>
      useFactory.setState({
        details: new Map(details).set(56, { ...detail, workspace: { ...detail.workspace, running: OWN } }),
      }),
    );
    return view;
  }

  it("has no list of what was tried, and compares with the main checkout", () => {
    running("QuickReady");
    expect(screen.queryByRole("complementary")).toBeNull();
    const copy = button("Which copy runs: #56");
    expect(copy.dataset.tooltip).toBe("#56, in its own folder. Choose main to compare.");
    fireEvent.click(copy);
    expect(screen.getByRole("menuitemcheckbox", { name: "#56" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Main checkout" }));
    expect(button("Which copy runs: Main checkout")).toBeTruthy();
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("says how far the whole suite is", () => {
    running("QuickKeeping");
    expect(screen.getByRole("status").textContent).toBe("The whole suite runs: 211 of 312");
  });
});

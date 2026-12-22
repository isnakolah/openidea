import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { provideBrowserPages, useWebRunConfigs } from "@/workbench/contributions";
import { samplePages } from "../sample/browserPages";
import { currentScene, setScene, type Scene } from "../sample/scene";
import { browserScenes } from "../sample/scenes/browser";
import { useFactory } from "../store";
import { useBrowserView } from "./browserModel";
import { BrowserView } from "./BrowserView";

const DRIVEN = { session: "sample-browser-tester", url: "http://localhost:5173/checkout" };

function show(name: string, driven?: typeof DRIVEN) {
  const scene: Scene = browserScenes[name]!();
  setScene(scene);
  provideBrowserPages(samplePages(driven));
  useFactory.setState({
    factory: scene.factory,
    details: new Map(Object.entries(scene.tasks ?? {}).map(([id, detail]) => [Number(id), detail])),
  });
  return render(<BrowserView />);
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const tester = () => currentScene()!.factory!.members.find((m) => m.name === "Tester-1")!;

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

it("offers to start a result and plays the last recording when nothing runs", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  useWebRunConfigs.setState({
    configs: [{ id: "npm:dev", name: "dev", url: "http://localhost:5174/", running: false }],
  });
  show("BrowserEmpty");
  expect(screen.getByText("Nothing is running")).toBeTruthy();
  expect(button("Start the Result of #52")).toBeTruthy();
  expect(button("Start the Merged Result")).toBeTruthy();
  fireEvent.click(button(/^Play the last recording, #41/));
  expect(run).toHaveBeenCalledWith("factory.task.proof", {
    proof: expect.objectContaining({ digest: "browser-booking" }),
  });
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

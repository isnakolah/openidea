import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { currentScene, setScene } from "../sample/scene";
import { coinRun, tableForTwo } from "../sample/table";
import { useProject } from "@/platform/project";
import * as choice from "../shared/quitChoice";
import { useFactory } from "../store";
import { askBeforeQuit, resumeAfterQuit, stopsOnQuit, useQuit } from "./leaving";

const factory = coinRun();
beforeEach(() => {
  localStorage.clear();
  setScene({ factory });
  useFactory.setState({ factory });
  vi.spyOn(choice, "setWhenQuitting").mockResolvedValue();
});
afterEach(() => {
  setScene(null);
  useProject.setState({ settings: null });
  vi.restoreAllMocks();
});

const paused = () => currentScene()!.factory!.paused;

it("asks only for a team that works on this computer", async () => {
  expect(stopsOnQuit(tableForTwo())).toBe(false);
  expect(stopsOnQuit({ ...factory, paused: true })).toBe(false);
  useFactory.setState({ factory: tableForTwo() });
  expect(await askBeforeQuit()).toBe(true);
});

it("changes nothing when the person stays", async () => {
  const asked = askBeforeQuit();
  useQuit.getState().answer!("stay");
  expect(await asked).toBe(false);
  expect(paused()).toBe(false);
});

it("pauses to quit, and goes on when the project is open again", async () => {
  const asked = askBeforeQuit();
  useQuit.getState().answer!("pause");
  expect(await asked).toBe(true);
  expect(paused()).toBe(true);

  const stop = resumeAfterQuit();
  await new Promise((r) => setTimeout(r));
  expect(paused()).toBe(false);
  stop();
});

it("leaves a factory the person paused alone", async () => {
  setScene({ factory: { ...factory, paused: true } });
  useFactory.setState({ factory: currentScene()!.factory });
  resumeAfterQuit()();
  expect(paused()).toBe(true);
});

it("hands the factory to the background without pausing it", async () => {
  const keep = vi.spyOn(sampleClient, "keepRunning");
  const asked = askBeforeQuit();
  useQuit.getState().answer!("keep");
  expect(await asked).toBe(true);
  expect(keep).toHaveBeenCalledOnce();
  expect(paused()).toBe(false);
  keep.mockRestore();
});

it("says why it can't go on in the background and asks again", async () => {
  const keep = vi.spyOn(sampleClient, "keepRunning").mockRejectedValue(new Error("Nothing was started."));
  const asked = askBeforeQuit();
  useQuit.getState().answer!("keep");
  await vi.waitFor(() => expect(useQuit.getState()).toMatchObject({ error: "Nothing was started.", busy: false }));
  useQuit.getState().answer!("stay");
  expect(await asked).toBe(false);
  expect(paused()).toBe(false);
  keep.mockRestore();
});

it("does not ask about a project another tool runs", () => {
  expect(stopsOnQuit({ ...factory, external: "inspect" })).toBe(false);
});

it("remembers the answer, and then does it without asking", async () => {
  const asked = askBeforeQuit();
  useQuit.getState().answer!("pause");
  await asked;
  expect(choice.setWhenQuitting).toHaveBeenCalledWith("pause");

  setScene({ factory });
  useFactory.setState({ factory });
  useProject.setState({ settings: { factory: { whenQuitting: "pause" } } as never });
  expect(await askBeforeQuit()).toBe(true);
  expect(paused()).toBe(true);
});

it("asks after all when the remembered answer can't be carried out", async () => {
  useProject.setState({ settings: { factory: { whenQuitting: "keepRunning" } } as never });
  vi.spyOn(sampleClient, "keepRunning").mockRejectedValue(new Error("Nothing was started."));
  const asked = askBeforeQuit();
  await vi.waitFor(() => expect(useQuit.getState()).toMatchObject({ error: "Nothing was started.", busy: false }));
  useQuit.getState().answer!("stay");
  expect(await asked).toBe(false);
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot } from "@/platform/ipc";
import { tableForTwo } from "../sample/table";
import { GoingHome } from "./GoingHome";
import { needYou, workNow } from "./model";

const base = tableForTwo();
const here: FactorySnapshot = { ...base, host: { ...base.host, connected: true, kind: "thisComputer" } };
const show = (over: Partial<FactorySnapshot> = {}) => {
  cleanup();
  render(<GoingHome factory={{ ...here, ...over }} />);
  return screen.queryByRole("button");
};
afterEach(cleanup);

it("says how much goes on without the person, how much waits, and that this computer must stay awake", () => {
  const { total } = workNow(here);
  const { count } = needYou(here);
  expect(total).toBeGreaterThan(1);
  const line = show()!;
  expect(line.getAttribute("aria-label")).toBe(
    `If you leave: ${total} tasks go on · ${count === 1 ? "1 needs you" : `${count} need you`}. Keep this computer awake.`,
  );
  expect(line.dataset.tooltip).toContain("The team works only while this computer is awake.");
});

it("asks nothing of this computer when a server does the work, or when nobody works", () => {
  expect(show({ host: { ...here.host, kind: "server" } })!.getAttribute("aria-label")).not.toMatch(/awake/);
  const members = here.members.map((m) => ({ ...m, state: "idle" as const, task: null }));
  expect(show({ members })!.getAttribute("aria-label")).toMatch(/^If you leave: nothing goes on · \d+ needs? you$/);
});

it("is not there while the factory is paused or out of reach, or has nothing to say", () => {
  expect(show({ paused: true })).toBeNull();
  expect(show({ host: { ...here.host, connected: false } })).toBeNull();
  expect(show({ cards: [], members: [], decisions: [] })).toBeNull();
});

it("leads to what happens when the person quits", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  fireEvent.click(show()!);
  expect(run).toHaveBeenCalledWith("file.settings", "factory");
  run.mockRestore();
});

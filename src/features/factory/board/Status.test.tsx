import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { FactoryActivity } from "./Status";

afterEach(() => {
  cleanup();
  useFactory.setState({ factory: null });
});

const sample = tableForTwo();
const show = (factory: typeof sample) => {
  useFactory.setState({ factory });
  render(<FactoryActivity />);
  return screen.getByRole("button").textContent;
};

it("counts the tasks somebody is on, not the cards of a column", () => {
  const working = sample.members.filter((m) => m.state === "working" && m.role !== "lead" && m.task !== null);
  expect(working.length).toBeGreaterThan(0);
  const tasks = new Set(working.map((m) => m.task)).size;
  expect(show(sample)).toBe(tasks === 1 ? "1 task" : `${tasks} tasks`);
});

it("says the team is idle when nobody works, whatever stands in Building and Testing", () => {
  const idle = sample.members.map((m) => ({ ...m, state: "idle" as const, task: null }));
  const inColumns = sample.cards.filter((c) => c.state === "building" || c.state === "testing").length;
  expect(inColumns).toBeGreaterThan(0);
  expect(show({ ...sample, members: idle })).toBe("Team idle");
});

it("leaves the tickets it only follows out of the tooltip's counts", () => {
  const followed = sample.cards.map((c) =>
    c.state === "building" ? { ...c, mirror: { key: "CRT-1" } as NonNullable<typeof c.mirror> } : c,
  );
  useFactory.setState({ factory: { ...sample, cards: followed } });
  render(<FactoryActivity />);
  expect(screen.getByRole("button").getAttribute("data-tooltip") ?? screen.getByRole("button").title).toContain(
    "0 building",
  );
});

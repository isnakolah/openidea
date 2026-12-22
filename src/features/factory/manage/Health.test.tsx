import { act as reactAct, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, Health } from "@/platform/ipc";
import { applyHealth, health, healthFactory, noHealth } from "../sample/health";
import { at } from "../sample/people";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { HealthView } from "./Health";
import { compared, edgesOf, frequency, healthDot, measured, RANGES, tilesOf, useHealthRange } from "./healthNumbers";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn(), health: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));

const NOW = at("15:06");
const DAY = 24 * 3_600_000;

/** The host: every change makes a new revision, and Health follows it. */
let factory: FactorySnapshot;
let shown: Health;

async function open(over: Partial<FactorySnapshot> = {}) {
  factory = { ...factory, ...over };
  useFactory.setState({ factory, details: new Map() });
  await reactAct(async () => void render(<HealthView />));
}
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const press = (name: string, within_: HTMLElement = document.body) =>
  reactAct(async () => fireEvent.click(within(within_).getByRole("button", { name })));
const part = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  setNow(NOW);
  for (const f of [...Object.values(client), notify]) f.mockReset();
  factory = healthFactory(3);
  shown = health();
  client.snapshot.mockImplementation(async () => factory);
  client.health.mockImplementation(async () => shown);
  client.act.mockImplementation(async (action: FactoryAction) => {
    const applied = applyHealth(shown, action)!;
    shown = applied.health;
    factory = { ...factory, revision: factory.revision + 1 };
    return { revision: factory.revision, task: null, message: null, made: applied.made, next: null, repeated: false };
  });
  useHealthRange.setState({ range: "thisWeek" });
});

describe("the numbers", () => {
  it.each(RANGES)("cuts %s into seven parts of whole days", (range) => {
    const edges = edgesOf(range, at("15:06"));
    expect(edges).toHaveLength(8);
    expect(edges.every((e) => new Date(e).getHours() === 0)).toBe(true);
    expect(edges.every((e, i) => i === 0 || e > edges[i - 1]!)).toBe(true);
  });

  it("ends this week with today and last week before it", () => {
    const [now, last] = [edgesOf("thisWeek", NOW), edgesOf("lastWeek", NOW)];
    expect([now[0], now[7]]).toEqual([at("00:00", -6), at("00:00", 1)]);
    expect(last[7]).toBe(now[0]);
  });

  it("says the total and marks the highest day", () => {
    const [done, back, restarts, wait, asked] = tilesOf(health(), edgesOf("thisWeek", NOW));
    expect([done!.value, done!.note]).toEqual(["14 tasks", "8 went through first time"]);
    expect([back!.value, back!.note]).toEqual(["6 of 14", "4 for the same reason"]);
    expect([restarts!.value, restarts!.note]).toEqual(["2", "in one task"]);
    expect([wait!.value, wait!.note]).toEqual(["38 min", "on average, 1 h 1 min at worst"]);
    expect([asked!.value, asked!.note]).toEqual(["11 times", "5 for the same permission"]);
    expect(done!.bars.map((b) => b.state)).toEqual(["some", "peak", "some", "some", "some", "none", "some"]);
    expect(wait!.bars[2]).toMatchObject({ height: 18, state: "peak" });
  });

  it("does not take an empty week for a good one", () => {
    const edges = edgesOf("thisWeek", NOW);
    const tiles = tilesOf(noHealth(edges), edges);
    expect(tiles.map((t) => t.note)).toEqual([
      "Nothing was finished",
      "Nothing came back",
      "Nobody had to start again",
      "Nothing had to wait",
      "Nothing needed you",
    ]);
    expect(tiles.flatMap((t) => t.bars).every((b) => b.state === "none")).toBe(true);
  });

  it("compares parts of tasks, and times against the longer one", () => {
    expect(compared({ hits: 4, of: 9, ms: null }, { hits: 0, of: 3, ms: null })).toEqual([44, 0]);
    expect(compared({ hits: 9, of: 9, ms: 38 * 60_000 }, { hits: 3, of: 3, ms: 19 * 60_000 })).toEqual([100, 50]);
    expect(measured({ hits: 0, of: 0, ms: null })).toBe("–");
    expect(frequency({ averageMs: null, times: 4 })).toBe("4 times in two weeks");
  });

  it("has a dot while suggestions wait", () => {
    expect(healthDot(healthFactory(1))).toBe("The Lead has suggestions");
    expect(healthDot(healthFactory(0))).toBeNull();
  });
});

describe("Health", () => {
  it("adds the check, says so with an Undo, and takes it back", async () => {
    await open();
    const row = screen.getByRole("article", { name: "Sent back for the same reason" });
    expect(within(row).getByText("OrderServiceShould.Refuses_at_closing_time")).toBeTruthy();
    expect(within(row).getByText("check: tested at each edge of a range")).toBeTruthy();
    await press("Add the Check", row);
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "edge", answer: "accept" }]);
    expect(screen.queryByRole("article", { name: "Sent back for the same reason" })).toBeNull();
    const rule = within(part("In effect, and what it changed")).getAllByRole("article")[0]!;
    expect(rule.textContent).toContain("Tested at each edge");
    expect(rule.textContent).toContain("4 of 9");

    const said = notify.mock.calls[0]![0];
    expect(said).toMatchObject({ title: "New tasks get this check from now on", actions: [{ label: "Undo" }] });
    await reactAct(async () => said.actions[0].run());
    expect(acted()[1]).toEqual({ type: "undoChange", change: "agreed-edge" });
    expect(screen.getByRole("article", { name: "Sent back for the same reason" })).toBeTruthy();
  });

  it("puts off and brings back, and the focus stays in the view", async () => {
    await open();
    const waits = () => screen.getByRole("article", { name: "Finished work waits for a Tester" });
    const no = within(waits()).getByRole("button", { name: "Not Now" });
    no.focus();
    await reactAct(async () => fireEvent.click(no));
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "waiting", answer: "putOff" }]);
    expect(part("Put off").contains(waits())).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "The Lead suggests" }));
    await press("Bring Back");
    expect(screen.queryByRole("region", { name: "Put off" })).toBeNull();
    expect(part("The Lead suggests").contains(waits())).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps asking for a permission, which can be undone as well", async () => {
    await open();
    await press("Keep Asking");
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "permission", answer: "refuse" }]);
    await reactAct(async () => notify.mock.calls[0]![0].actions[0].run());
    expect(acted()[1]).toMatchObject({ suggestion: "permission", answer: "bringBack" });
  });

  it("shows the tasks a suggestion comes from", async () => {
    await open();
    const row = screen.getByRole("article", { name: "Asks you for the same permission" });
    const show = within(row).getByRole("button", { name: "Show the Tasks" });
    expect(show.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(show);
    expect(show.getAttribute("aria-expanded")).toBe("true");
    expect(within(row).getByRole("button", { name: "#49 Waiting list for full evenings" })).toBeTruthy();
  });

  it("takes each thing in effect back the way it was made", async () => {
    await open();
    shown = {
      ...shown,
      rules: [
        ...shown.rules.slice(0, 1),
        { ...shown.rules[1]!, id: "l7", source: "lesson", by: "Lead", title: "Photos load slowly on a phone" },
      ],
    };
    await reactAct(async () => useFactory.setState({ factory: { ...factory, revision: factory.revision + 1 } }));
    await press("Remove", screen.getByRole("article", { name: "Run the linter before handing over" }));
    await press("Remove", screen.getByRole("article", { name: "Photos load slowly on a phone" }));
    await press("Stop Doing That");
    expect(acted()).toEqual([
      { type: "answerProposal", proposal: "lint", approve: false },
      { type: "forgetLesson", lesson: "l7" },
      { type: "forgetLesson", lesson: "lesson-db" },
    ]);
  });

  it("reads another time from the menu", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^This week/ }));
    await reactAct(async () => fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Last Two Weeks" })));
    const edges = client.health.mock.calls.at(-1)![0] as number[];
    expect(Math.round((edges[7]! - edges[0]!) / DAY)).toBe(14);
    expect(screen.getByRole("button", { name: /^Last two weeks/ })).toBeTruthy();
  });

  it("offers no answer where the factory can't take one", async () => {
    await open({ host: { ...factory.host, connected: false } });
    for (const name of ["Add the Check", "Allow It", "Not Now", "Remove", "Stop Doing That"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Show the Tasks" })).toHaveLength(3);
  });

  it("says when there is nothing to suggest, and why it can't be read", async () => {
    shown = noHealth(edgesOf("thisWeek", NOW));
    await open();
    expect(screen.getByText(/^Nothing to suggest right now/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Fixed by itself" })).toBeNull();
    client.health.mockRejectedValue(new Error("The record can't be read"));
    await reactAct(async () => useFactory.setState({ factory: { ...factory, revision: 999 } }));
    expect(screen.getByRole("alert").textContent).toBe("The record can't be read");
  });
});

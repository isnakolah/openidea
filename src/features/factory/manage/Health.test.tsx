import { act as reactAct, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { FactoryAction, FactorySnapshot, Health } from "@/platform/ipc";
import { NO_FILTER } from "../board/model";
import { setView, viewOf } from "../board/view";
import { orders, workScenes } from "../sample/board";
import { applyHealth, health, healthOf, healthScenes, noHealth } from "../sample/health";
import { at } from "../sample/people";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { HealthView } from "./Health";
import { compared, edgesOf, healthDot, measured, RANGES, tilesOf, useHealthRange } from "./healthNumbers";
import {
  causeOf,
  frequency,
  noteOf,
  proposalOf,
  removedOf,
  repairWords,
  repeated,
  ruleTitle,
  titleOf,
} from "./healthWords";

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
  factory = orders();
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
    expect([restarts!.value, restarts!.note]).toEqual(["2", "both in one task"]);
    expect([wait!.value, wait!.note]).toEqual(["38 min", "on average, 61 at worst"]);
    expect(wait!.bars.slice(4, 6).map((b) => b.tip)).toEqual(["Sun 20 Dec: 56 min", "Mon 21 Dec: no waiting"]);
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
  });

  it("says long waits in hours, rounded so that the line fits", () => {
    const h = health();
    const [, , , wait] = tilesOf(
      { ...h, total: { ...h.total, waitMs: 130 * 60_000, longestWaitMs: 312 * 60_000 } },
      edgesOf("thisWeek", NOW),
    );
    expect([wait!.value, wait!.note]).toEqual(["2 h 10 min", "on average, 5 h at worst"]);
  });

  it("has a dot while suggestions wait", () => {
    expect(healthDot(orders({ healthWaiting: 1 }))).toBe("The Lead has suggestions");
    expect(healthDot(orders({ healthWaiting: 0 }))).toBeNull();
  });
});

it("counts the same suggestions in every sample scene as its page lists", () => {
  for (const [name, make] of Object.entries({ ...workScenes, ...healthScenes })) {
    const scene = make();
    expect(healthOf(scene)?.suggestions.length ?? 0, name).toBe(scene.factory?.healthWaiting ?? 0);
  }
});

describe("Health", () => {
  it("adds the check, says so with an Undo, and takes it back", async () => {
    await open();
    const row = screen.getByRole("article", { name: "Sent back for the same reason" });
    expect(within(row).getByText("OrderServiceShould.Refuses_at_closing_time")).toBeTruthy();
    expect(within(row).getByText("check: tested at each edge of a range it changes")).toBeTruthy();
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

  it("keeps asking for a permission", async () => {
    await open();
    await press("Keep Asking");
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "permission", answer: "putOff" }]);
    expect(part("Put off").textContent).toContain("Asks you for the same permission");
  });

  it("stops suggesting something for a month, which can be undone", async () => {
    await open();
    await press("More Answers", screen.getByRole("article", { name: "Asks you for the same permission" }));
    await reactAct(async () => fireEvent.click(screen.getByRole("menuitem", { name: /^Don't Suggest It/ })));
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "permission", answer: "refuse" }]);
    await reactAct(async () => notify.mock.calls[0]![0].actions[0].run());
    expect(acted()[1]).toMatchObject({ suggestion: "permission", answer: "bringBack" });
  });

  it("shows the tasks a suggestion comes from on the board", async () => {
    await open();
    setView(factory.projectId, { view: "health", filter: { ...NO_FILTER, needsYou: true } });
    await press("Show the Tasks", screen.getByRole("article", { name: "Asks you for the same permission" }));
    expect(viewOf(factory.projectId)).toMatchObject({
      view: "board",
      filter: { ...NO_FILTER, tasks: [43, 45, 49] },
    });
  });

  it("puts back what was removed, and the focus stays in the view", async () => {
    await open();
    const lint = () => screen.queryByRole("article", { name: "Run the linter before handing over" });
    const remove = within(lint()!).getByRole("button", { name: "Remove" });
    remove.focus();
    await reactAct(async () => fireEvent.click(remove));
    expect(lint()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "In effect, and what it changed" }));
    const said = notify.mock.calls[0]![0];
    expect(said).toMatchObject({ title: "Removed", body: "It no longer applies to new tasks." });
    expect(said.actions).toMatchObject([{ label: "Undo" }]);
    await reactAct(async () => said.actions[0].run());
    expect(acted()[1]).toEqual({ type: "putBack", rule: "lint" });
    expect(lint()).toBeTruthy();
  });

  it("puts back what it was told to stop doing; the last row leaves the focus on the page", async () => {
    shown = { ...shown, repairs: shown.repairs.filter((r) => r.lesson) };
    await open();
    const stop = screen.getByRole("button", { name: "Stop Doing That" });
    stop.focus();
    await reactAct(async () => fireEvent.click(stop));
    expect(screen.queryByRole("region", { name: "Fixed by itself" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Health", level: 1 }));
    await reactAct(async () => notify.mock.calls[0]![0].actions[0].run());
    expect(acted()[1]).toEqual({ type: "putBack", rule: "lesson-db" });
    expect(screen.getByRole("button", { name: "Stop Doing That" })).toBeTruthy();
  });

  it("says nothing was removed when it was not", async () => {
    await open();
    client.act.mockRejectedValue(new Error("busy"));
    await press("Remove", screen.getByRole("article", { name: "Run the linter before handing over" }));
    expect(notify.mock.calls.map(([n]) => n.title)).not.toContain("Removed");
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

describe("its words", () => {
  const [edge, permission, waiting] = health().suggestions;
  const HAN = /\p{Script=Han}/u;

  it("words a waiting role by how many there are", () => {
    const about = { type: "waiting", role: "tester", count: 1, days: 1, most: 3 } as const;
    expect(causeOf({ about, tasks: [1, 2, 3] })).toBe(
      "There is one Tester, and on one day three tasks reached testing at once.",
    );
    expect(proposalOf(about)).toBe("Add a second Tester.");
    expect(causeOf(waiting!)).toBe("There are two Testers, and on three days four tasks reached testing at once.");
    expect(titleOf({ ...about, role: "architect" })).toBe("Work waits for an Architect");
  });

  it("says when something repeated", () => {
    expect(repeated([at("09:00", -1), at("10:00", -1), at("11:00", -1)])).toBe("3 times on Monday");
    expect(repeated([at("09:00", -1), at("10:00")])).toBe("twice this week");
    expect(repeated([at("09:00", -20), at("10:00")])).toBe("twice");
    expect(frequency(edge!)).toBe("4 times this week");
    expect(frequency(permission!)).toBe("5 times in two weeks");
    expect(frequency(waiting!)).toBe("38 min on average");
  });

  it("is whole in Chinese", async () => {
    await setLocale("zh");
    try {
      const own = /Tested at each edge of a range it changes|flows\/(\*\*)?|`/g;
      const { suggestions, repairs, rules } = health();
      const words = [
        ...suggestions.flatMap((s) => [titleOf(s.about), proposalOf(s.about), frequency(s), noteOf(s)]),
        ...suggestions.slice(1).map(causeOf),
        ...repairs
          .filter((r) => !r.lesson)
          .flatMap((r) => [repairWords(r).title, repairWords(r).text, repairWords(r).note]),
        ...repairs.map((r) => repeated(r.atMs)),
        ...rules.map(removedOf),
        ruleTitle({ ...rules[0]!, about: edge!.about }),
      ];
      for (const w of words) {
        expect(w).toMatch(HAN);
        expect(w.replace(own, "")).not.toMatch(/[A-Za-z]{2,}/);
      }
    } finally {
      await setLocale("en");
    }
  });
});

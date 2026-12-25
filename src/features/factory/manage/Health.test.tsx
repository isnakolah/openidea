import { act as reactAct, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import type {
  FactoryAction,
  FactorySnapshot,
  Health,
  HealthEvidence,
  HealthNumbers,
  HealthRepair,
  HealthRule,
  HealthSuggestion,
  Retro,
  RetroProposal,
  RuleProposal,
} from "@/platform/ipc";
import { bindingsFor } from "@/platform/keymap";
import { NO_FILTER } from "../board/model";
import { setView, viewOf } from "../board/view";
import { orders } from "../sample/board";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { healthTip, HealthView, registerHealth } from "./Health";
import { HEALTH_BOX, useHealthPage } from "./health/state";
import { compared, datesOf, edgesBetween, edgesOf, measured, RANGES, tilesOf, useHealthRange } from "./healthNumbers";
import {
  agreedTo,
  causeOf,
  changeOf,
  frequency,
  noteOf,
  proposalOf,
  removedOf,
  repairWords,
  repeated,
  titleOf,
  wordsOf,
} from "./healthWords";
import { RetroSection } from "./Retro";
import { useSection } from "./state";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn(), health: vi.fn(), retros: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));
// The other half of the page has tests of its own.
vi.mock("./health/Proposals", () => ({
  Proposals: ({ proposals }: { proposals: readonly RuleProposal[] }) =>
    proposals.map((p) => <li key={p.id}>{p.name}</li>),
}));
vi.mock("./health/Rules", () => ({
  Rules: ({ rules }: { rules: readonly HealthRule[] }) => (
    <section aria-label="In effect">
      {rules.map((r) => (
        <p key={r.id}>{r.id}</p>
      ))}
    </section>
  ),
}));
vi.mock("./health/LookingBack", () => ({ LookingBack: () => <h2>Looking back</h2> }));
vi.mock("./health/TalkBox", async () => {
  const { HEALTH_BOX: id } = await import("./health/state");
  return { TalkBox: () => <textarea id={id} aria-label="Message the Lead about Health" /> };
});

const MINUTE = 60_000;
/** A time on the 23rd of December, a Wednesday, or days before it. */
const at = (hour: number, minute = 0, days = 0) => new Date(2026, 11, 23 + days, hour, minute).getTime();
const NOW = at(15, 6);

const numbers = (over: Partial<HealthNumbers> = {}): HealthNumbers => ({
  done: 0,
  firstTime: 0,
  judged: 0,
  sentBack: 0,
  sameReason: 0,
  restarts: 0,
  restarted: 0,
  waits: 0,
  waitMs: 0,
  longestWaitMs: 0,
  asked: 0,
  sameAccess: 0,
  ...over,
});
const line = (task: number, text: string, atMs: number, failed = true): HealthEvidence => ({
  text,
  task,
  atMs,
  failed,
  ms: null,
});
const waits = (days: number, minutes: number): HealthEvidence => ({
  text: "",
  task: null,
  atMs: at(12, 0, days),
  failed: false,
  ms: minutes * MINUTE,
});

const edge: HealthSuggestion = {
  id: "edge",
  about: {
    type: "sameFailure",
    check: "Test every range at its edges: just before, exactly on, and just after",
    said: "The Builder tests the middle of a range and misses its edge",
    paths: [],
    known: false,
  },
  fix: "check",
  times: 4,
  sinceMs: at(9, 0, -5),
  averageMs: null,
  tasks: [44, 49, 52, 45],
  evidence: [
    line(52, "An order at 22:00 exactly was accepted", at(14, 36)),
    line(44, "The Pay button left the table plan", at(16, 40, -1)),
    line(49, "The last free table was promised twice", at(11, 5, -1)),
    line(45, "An empty basket showed no total", at(14, 20, -4)),
  ],
  counted: { hits: 4, of: 12, ms: null },
  told: null,
  putOffMs: null,
};
const permission: HealthSuggestion = {
  ...edge,
  id: "permission",
  about: { type: "asked", role: "builder", action: "Edit", target: "flows/**" },
  fix: "access",
  times: 5,
  sinceMs: at(9, 44, -9),
  tasks: [43, 45, 49],
  evidence: [line(43, "Edit `flows/table-plan.http`", at(10, 20), false)],
  counted: { hits: 5, of: 5, ms: null },
};
const waiting: HealthSuggestion = {
  ...edge,
  id: "waiting",
  about: { type: "waiting", role: "tester", count: 2, days: 3, most: 4 },
  fix: "member",
  times: 9,
  averageMs: 38 * MINUTE,
  tasks: [45, 44, 50],
  evidence: [waits(-2, 61), waits(-1, 9), waits(0, 56)],
  counted: { hits: 3, of: 9, ms: 38 * MINUTE },
};
const leftOut: HealthSuggestion = {
  ...edge,
  id: "ignore",
  about: { type: "leftOut", pattern: "test-results/", times: 6 },
  fix: "ignore",
  times: 6,
  tasks: [52, 44, 49],
  evidence: [line(52, "Left out `refused-order.png` and 1 more", at(14, 36), false)],
  counted: { hits: 3, of: 6, ms: null },
};
const learned: HealthRepair = {
  id: "db",
  kind: "learned",
  role: null,
  atMs: [at(9, 12, -2), at(10, 3, -2), at(11, 20, -2)],
  tasks: [45, 50],
  detail: "start orders-test-db",
  lesson: {
    id: "lesson-db",
    text: "The Tester could not run the flows. The test database was not running. It is started before every run now.",
    given: 11,
    cameBack: 0,
  },
};
const silent: HealthRepair = {
  id: "silent",
  kind: "silent",
  role: "builder",
  atMs: [at(12, 38, -2), at(10, 2)],
  tasks: [49],
  detail: "Step 4 of 6: Run the tests",
  lesson: null,
};
const rule = (id: string): HealthRule => ({
  id,
  source: "change",
  about: null,
  title: id,
  by: "You",
  atMs: NOW,
  tasks: [],
  before: { hits: 0, of: 0, ms: null },
  since: { hits: 0, of: 0, ms: null },
});

const DAYS = [1, 1, 0, 0, 2, 2, 1];
const health = (over: Partial<Health> = {}): Health => ({
  total: numbers({
    done: 7,
    firstTime: 5,
    judged: 14,
    sentBack: 6,
    sameReason: 4,
    restarts: 2,
    restarted: 1,
    waits: 9,
    waitMs: 38 * MINUTE,
    longestWaitMs: 61 * MINUTE,
    asked: 11,
    sameAccess: 5,
  }),
  parts: DAYS.map((done) => numbers({ done })),
  suggestions: [edge, permission, waiting],
  repairs: [learned, silent],
  rules: [],
  putOff: [],
  keptIn: ".openidea/factory/learned.md",
  kept: true,
  ...over,
});

const retro = (over: Partial<Retro>): Retro => ({
  id: "retro-1",
  title: "The first ten tasks",
  fromMs: at(8, 0, -6),
  toMs: at(17, 0, -1),
  askedBy: "Factory",
  done: 2,
  time: [],
  returns: [],
  foundLate: [],
  models: [],
  proposals: [],
  earlier: [],
  costs: [9041, 9033, 9050].map((task) => ({ task, title: "", usd: 1, estimate: false, done: task !== 9050 })),
  limitsHit: [],
  access: [],
  ...over,
});

let factory: FactorySnapshot;
let shown: Health;

/** What the engine does with an answer, as far as this page sees it. */
function answered(action: FactoryAction): string | null {
  const ALL = [edge, permission, waiting, leftOut];
  const inOrder = (ids: string[]) => ALL.filter((s) => ids.includes(s.id));
  const { suggestions, putOff, rules, repairs } = shown;
  const ids = suggestions.map((s) => s.id);
  if (action.type === "answerSuggestion") {
    const { suggestion: id, answer } = action;
    const found = ALL.find((s) => s.id === id)!;
    const rest = {
      suggestions: suggestions.filter((s) => s.id !== id),
      putOff: putOff.filter((s) => s.id !== id),
    };
    if (answer === "bringBack") shown = { ...shown, ...rest, suggestions: inOrder([...ids, id]) };
    else if (answer === "putOff") shown = { ...shown, ...rest, putOff: [...rest.putOff, found] };
    else if (answer === "refuse") shown = { ...shown, ...rest };
    else {
      shown = { ...shown, ...rest, rules: [rule(`agreed-${id}`), ...rules] };
      return `agreed-${id}`;
    }
  } else if (action.type === "undoChange") {
    shown = {
      ...shown,
      rules: rules.filter((r) => r.id !== action.change),
      suggestions: inOrder([...ids, action.change.replace("agreed-", "")]),
    };
  } else if (action.type === "forgetLesson")
    shown = { ...shown, repairs: repairs.filter((r) => r.lesson?.id !== action.lesson) };
  else if (action.type === "putBack") shown = { ...shown, repairs: [learned, ...repairs] };
  return null;
}

let project = 0;
async function open(over: Partial<FactorySnapshot> = {}) {
  factory = { ...factory, ...over };
  useFactory.setState({ factory, details: new Map() });
  await reactAct(async () => void render(<HealthView />));
}
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const press = (name: string | RegExp, inside: HTMLElement = document.body) =>
  reactAct(async () => fireEvent.click(within(inside).getByRole("button", { name })));
const choose = (name: string | RegExp) => reactAct(async () => fireEvent.click(screen.getByRole("menuitem", { name })));
const part = (name: string) => screen.getByRole("region", { name });
const heading = (name: string) => screen.getByRole("button", { name });
const row = (name: string) => heading(name).closest("li")!;
const said = () => notify.mock.calls.at(-1)![0] as { title: string; actions?: { label: string; run: () => void }[] };
const undo = () => reactAct(async () => said().actions![0]!.run());

beforeEach(() => {
  setNow(NOW);
  for (const f of [...Object.values(client), notify]) f.mockReset();
  // What was read of another project is not shown.
  factory = { ...orders(), projectId: `health-${++project}` };
  shown = health();
  client.snapshot.mockImplementation(async () => factory);
  client.health.mockImplementation(async () => shown);
  client.retros.mockResolvedValue([]);
  client.act.mockImplementation(async (action: FactoryAction) => {
    const made = answered(action);
    factory = { ...factory, revision: factory.revision + 1 };
    return { revision: factory.revision, task: null, message: null, made, next: null, repeated: false };
  });
  useHealthRange.setState({ range: "sevenDays", lookBack: null });
  useHealthPage.setState({ open: null, about: null, draft: "" });
  useSection.setState({ part: null, of: null });
});

describe("the numbers", () => {
  const rising = (edges: number[]) => edges.every((e, i) => i === 0 || e > edges[i - 1]!);

  it.each(RANGES)("cuts %s into parts that follow each other", (range) => {
    const edges = edgesOf(range, NOW);
    expect(edges.length).toBeGreaterThanOrEqual(2);
    expect(edges.length).toBeLessThanOrEqual(32);
    expect(rising(edges)).toBe(true);
  });

  it("ends the last seven days with today, and last week before them", () => {
    const [week, last, today] = [edgesOf("sevenDays", NOW), edgesOf("lastWeek", NOW), edgesOf("today", NOW)];
    expect([week[0], week[7]]).toEqual([at(0, 0, -6), at(0, 0, 1)]);
    expect(last[7]).toBe(week[0]);
    expect([today[0], today.at(-1)]).toEqual([at(0), at(0, 0, 1)]);
    expect([datesOf(week), datesOf(today)]).toEqual(["17 to 23 December", "23 December"]);
  });

  it("cuts a look-back at times, also a very short one", () => {
    expect(rising(edgesBetween(NOW, NOW))).toBe(true);
    const edges = edgesBetween(at(8, 0, -6), at(17, 0, -1));
    expect(edges[0]).toBe(at(8, 0, -6));
    expect(edges.at(-1)).toBeGreaterThan(at(17, 0, -1));
    expect(datesOf(edges)).toBe("17 to 22 December");
  });

  it("says only what is known, and marks the highest day", () => {
    const tiles = tilesOf(health(), edgesOf("sevenDays", NOW));
    expect(tiles.map((t) => [t.name, t.value, t.note])).toEqual([
      ["Done", "7 tasks", "5 at first try"],
      ["Sent back", "6 of 14", "4 for the same reason"],
      ["Restarts", "2", "both in one task"],
      ["Wait for a Tester", "38 min", "61 at worst"],
      ["Asked you", "11 times", "5 for the same permission"],
    ]);
    const { bars } = tiles[0]!;
    expect(bars.map((b) => b.state)).toEqual(["some", "some", "none", "none", "peak", "some", "some"]);
    expect(Math.max(...bars.map((b) => b.height))).toBe(18);
    expect([bars[0]!.tip, bars[6]!.tip]).toEqual(["Thu 17 Dec: 1", "Today: 1"]);
  });

  it("does not take an empty week for a good one", () => {
    const empty = { total: numbers(), parts: DAYS.map(() => numbers()) };
    const tiles = tilesOf(empty, edgesOf("sevenDays", NOW));
    expect(tiles.map((t) => t.note)).toEqual([
      "Nothing was finished",
      "Nothing came back",
      "Nobody had to start again",
      "Nothing had to wait",
      "Nothing needed you",
    ]);
    expect(tiles.flatMap((t) => t.bars).every((b) => b.state === "none")).toBe(true);
  });

  it("says long waits in hours, rounded so that the line fits", () => {
    const h = health();
    const total = { ...h.total, waitMs: 130 * MINUTE, longestWaitMs: 312 * MINUTE };
    const wait = tilesOf({ ...h, total }, edgesOf("sevenDays", NOW))[3]!;
    expect([wait.value, wait.note]).toEqual(["2 h 10 min", "5 h at worst"]);
  });

  it("compares parts of tasks, and times against the longer one", () => {
    expect(compared({ hits: 4, of: 9, ms: null }, { hits: 0, of: 3, ms: null })).toEqual([44, 0]);
    expect(compared({ hits: 9, of: 9, ms: 38 * MINUTE }, { hits: 3, of: 3, ms: 19 * MINUTE })).toEqual([100, 50]);
    expect(measured({ hits: 0, of: 0, ms: null })).toBe("–");
  });
});

describe("the rows", () => {
  it("are folded to the exact words, and one opens at a time", async () => {
    await open();
    const first = heading("Sent back for the same reason");
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(row("Sent back for the same reason").textContent).toContain("Test every range at its edges");
    expect(screen.queryByText(/misses its edge/)).toBeNull();

    await press("Sent back for the same reason");
    expect(first.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/misses its edge/)).toBeTruthy();
    expect(screen.getByText("Adds a check to every new task")).toBeTruthy();
    // The yes stands once: under the reasons.
    expect(screen.getAllByRole("button", { name: "Add the Check" })).toHaveLength(1);

    await press("Asks you for the same permission");
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(heading("Asks you for the same permission").getAttribute("aria-expanded")).toBe("true");
  });

  it("open from anywhere on them, but not from what stands on them", async () => {
    await open();
    const { id } = edge;
    await reactAct(async () => fireEvent.click(screen.getByText(/^Test every range at its edges/)));
    expect(useHealthPage.getState().open).toBe(id);
    await press("More: Sent back for the same reason");
    expect(useHealthPage.getState().open).toBe(id);
  });

  it("show three lines of the record, and all of them when asked", async () => {
    await open();
    await press("Sent back for the same reason");
    const record = screen.getByRole("group", { name: "From the record" });
    expect(record.textContent).toContain("From the record: 4 of 12 tasks");
    expect(within(record).getAllByRole("listitem")).toHaveLength(3);
    await press("Show All 4", record);
    expect(within(record).getAllByRole("listitem")).toHaveLength(4);
    await press("Show Less", record);
    expect(within(record).getAllByRole("listitem")).toHaveLength(3);
  });

  it("show the days where it is about time, the long ones in full", async () => {
    await open();
    await press("Finished work waits for a Tester");
    const days = within(screen.getByRole("group", { name: "From the record" })).getAllByRole("listitem");
    expect(days.map((d) => d.textContent)).toEqual(["Mon61 min", "Tue9 min", "Today56 min"]);
    expect(days.map((d) => d.dataset.long)).toEqual(["true", undefined, "true"]);
  });
});

describe("an answer", () => {
  it("adds the check, says so, and Undo takes it back", async () => {
    await open();
    await press("Add the Check");
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "edge", answer: "accept" }]);
    expect(screen.queryByRole("button", { name: "Sent back for the same reason" })).toBeNull();
    expect(part("In effect").textContent).toContain("agreed-edge");
    expect(said()).toMatchObject({ title: "The check is in every new task.", actions: [{ label: "Undo" }] });
    await undo();
    expect(acted()[1]).toEqual({ type: "undoChange", change: "agreed-edge" });
    expect(heading("Sent back for the same reason").getAttribute("aria-expanded")).toBe("false");
  });

  it("says what each kind of yes did", () => {
    const words = [edge, permission, waiting, leftOut].map(agreedTo);
    expect(words).toEqual([
      "The check is in every new task.",
      "Builders edit files under flows/ without asking.",
      "Three Testers from now on.",
      "test-results/ goes into .gitignore with the next task.",
    ]);
  });

  it("puts off to the end of the list, and brings back", async () => {
    await open();
    await press("Finished work waits for a Tester");
    await press("Not Now", row("Finished work waits for a Tester"));
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "waiting", answer: "putOff" }]);
    expect(said().title).toBe("Put off. It stays at the end of the list.");
    const later = row("Finished work waits for a Tester");
    expect(later.textContent).toContain("Put off. Three Testers can work at once.");
    expect(later.nextElementSibling).toBeNull();
    expect(part("The Lead suggests").contains(later)).toBe(true);
    await press("Bring Back");
    expect(acted()[1]).toEqual({ type: "answerSuggestion", suggestion: "waiting", answer: "bringBack" });
    expect(screen.queryByRole("button", { name: "Bring Back" })).toBeNull();
  });

  it("takes back what was put off with Undo", async () => {
    await open();
    await press("Asks you for the same permission");
    await press("Keep Asking");
    await undo();
    expect(acted().map((a) => a.type === "answerSuggestion" && a.answer)).toEqual(["putOff", "bringBack"]);
  });

  it("stops suggesting something for a month, which can be undone", async () => {
    await open();
    await press("More: Asks you for the same permission");
    await choose(/^Don't Suggest It/);
    expect(acted()).toEqual([{ type: "answerSuggestion", suggestion: "permission", answer: "refuse" }]);
    expect(said().title).toBe("This is not suggested again for a month.");
    await undo();
    expect(acted()[1]).toMatchObject({ suggestion: "permission", answer: "bringBack" });
  });

  it("ignores what is always left out", async () => {
    shown = health({ suggestions: [leftOut] });
    await open();
    const ignored = row("Left out of every commit");
    expect(ignored.textContent).toContain("6 times");
    expect(ignored.textContent).toContain("Add test-results/ to .gitignore, as its own commit with the next task.");
    await press("Left out of every commit");
    expect(screen.getByText("Adds one line to .gitignore")).toBeTruthy();
    expect(screen.getByText("From the record: 3 tasks, 6 commits")).toBeTruthy();
    await press("Add to .gitignore");
    expect(said().title).toBe("test-results/ goes into .gitignore with the next task.");
  });

  it("says nothing was done when the factory did not take it", async () => {
    await open();
    client.act.mockRejectedValue(new Error("busy"));
    await press("Add the Check");
    expect(notify.mock.calls.map(([n]) => n.title)).toEqual(["The factory did not take the change"]);
    expect(heading("Sent back for the same reason")).toBeTruthy();
  });

  it("keeps the row where it is when an Undo is refused", async () => {
    await open();
    await press("Add the Check");
    const back = said();
    client.act.mockRejectedValue(new Error("The rule was reworded since"));
    await reactAct(async () => back.actions![0]!.run());
    expect(said()).toMatchObject({ level: "error", body: "The rule was reworded since" });
    expect(part("In effect").textContent).toContain("agreed-edge");
  });

  it("is sent once, however often the button is pressed", async () => {
    await open();
    const yes = screen.getByRole("button", { name: "Add the Check" });
    await reactAct(async () => {
      fireEvent.click(yes);
      fireEvent.click(yes);
    });
    expect(acted()).toHaveLength(1);
  });

  it("is not offered where the factory can't take one", async () => {
    await open({ host: { ...factory.host, connected: false } });
    for (const name of ["Add the Check", "Allow It", "Stop Doing That", /^Ask the Lead/])
      expect(screen.queryByRole("button", { name })).toBeNull();
    await press("More: Sent back for the same reason");
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Show the Tasks"]);
  });
});

describe("the focus", () => {
  it("goes to the next row after a yes", async () => {
    await open();
    const yes = screen.getByRole("button", { name: "Add the Check" });
    yes.focus();
    await reactAct(async () => fireEvent.click(yes));
    expect(document.activeElement).toBe(heading("Asks you for the same permission"));
  });

  it("goes to the heading after the last one", async () => {
    shown = health({ suggestions: [edge] });
    await open();
    screen.getByRole("button", { name: "Add the Check" }).focus();
    await press("Add the Check");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "The Lead suggests" }));
  });

  it("goes to the page when the list goes with its last row", async () => {
    shown = health({ repairs: [learned] });
    await open();
    screen.getByRole("button", { name: "Stop Doing That" }).focus();
    await press("Stop Doing That");
    expect(screen.queryByRole("region", { name: "Fixed by itself" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Health", level: 1 }));
  });

  it("goes to the box when the Lead is asked, with the key too", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await open();
      await press("Ask the Lead About It: Sent back for the same reason");
      await reactAct(async () => vi.runOnlyPendingTimers());
      expect(useHealthPage.getState().about).toEqual({ id: "edge", name: "Sent back for the same reason" });
      expect(document.activeElement?.id).toBe(HEALTH_BOX);
      const [binding = ""] = bindingsFor("factory.message");
      const key = { key: "l", code: "KeyL", metaKey: binding === "Meta+L", ctrlKey: binding === "Ctrl+L" };
      fireEvent.keyDown(heading("Asks you for the same permission"), key);
      expect(useHealthPage.getState().about?.id).toBe("permission");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("fixed by itself", () => {
  it("offers to stop only what can be undone", async () => {
    await open();
    const stops = within(part("Fixed by itself")).getAllByRole("button", { name: "Stop Doing That" });
    expect(stops).toHaveLength(1);
    await reactAct(async () => fireEvent.click(stops[0]!));
    expect(acted()).toEqual([{ type: "forgetLesson", lesson: "lesson-db" }]);
    expect(said().title).toBe("Stopped: The Tester could not run the flows. Nobody is told this any more.");
    await undo();
    expect(acted()[1]).toEqual({ type: "putBack", rule: "lesson-db" });
    expect(screen.getByRole("button", { name: "Stop Doing That" })).toBeTruthy();
  });

  it("opens to why, what was run and what came of it", async () => {
    await open();
    const db = row("The Tester could not run the flows");
    expect(db.textContent).toContain("It is started before every run now.");
    expect(db.textContent).toContain("3 times on Monday");
    await press("The Tester could not run the flows");
    expect(db.textContent).toContain("The test database was not running.");
    expect(within(db).getByText("start orders-test-db").tagName).toBe("CODE");
    expect(db.textContent).toContain("told in 11 tasks, none came back");
  });

  it("keeps a lesson of two sentences whole", () => {
    const text = "Photos load slowly. They are made smaller first now.";
    const words = repairWords({ ...learned, lesson: { ...learned.lesson!, text } });
    expect(words).toMatchObject({ title: "Photos load slowly", text: "They are made smaller first now.", cause: "" });
  });
});

describe("the page", () => {
  it("shows the tasks a suggestion comes from on the board", async () => {
    await open();
    setView(factory.projectId, { view: "health", filter: { ...NO_FILTER, needsYou: true } });
    await press("More: Asks you for the same permission");
    await choose("Show the Tasks");
    expect(viewOf(factory.projectId)).toMatchObject({ view: "board", filter: { ...NO_FILTER, tasks: [43, 45, 49] } });
  });

  it("reads another time from the menu", async () => {
    client.retros.mockResolvedValue([retro({})]);
    await open();
    const edges = () => client.health.mock.calls.at(-1)![0] as number[];
    await press("Last 7 days");
    const names = screen.getAllByRole("menuitemcheckbox").map((i) => i.textContent);
    expect(names).toEqual([
      "Last 7 days",
      "Today",
      "Tasks #9033 to #9041, yesterday",
      "Last week",
      "Last two weeks",
      "Last four weeks",
    ]);
    await reactAct(async () => fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Today" })));
    expect(edges()[0]).toBe(at(0));
    await press("Today");
    await reactAct(async () => fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^Tasks/ })));
    expect(edges()[0]).toBe(at(8, 0, -6));
    expect(screen.getByRole("button", { name: "Tasks #9033 to #9041" })).toBeTruthy();
  });

  it("says when there is nothing to suggest", async () => {
    shown = health({ suggestions: [], repairs: [] });
    await open();
    expect(
      screen.getByText("Nothing to suggest right now. The Lead writes here when something keeps happening."),
    ).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Fixed by itself" })).toBeNull();
  });

  it("has something to suggest when a proposal waits", async () => {
    const proposal = { id: "p1", name: "One question at a time" } as RuleProposal;
    shown = health({ suggestions: [], proposals: [proposal] });
    await open();
    expect(within(part("The Lead suggests")).getByText("One question at a time")).toBeTruthy();
    expect(screen.queryByText(/^Nothing to suggest/)).toBeNull();
  });

  it("keeps its place while it reads, and can try again", async () => {
    let fail: (e: Error) => void = () => {};
    client.health.mockImplementationOnce(() => new Promise((_, no) => (fail = no)));
    await open();
    expect(screen.getByRole("status", { name: "Reading the record…" })).toBeTruthy();
    await reactAct(async () => fail(new Error("The record can't be read.")));
    expect(screen.getByRole("alert").textContent).toContain("The record can't be read.");
    await press("Try Again");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(heading("Sent back for the same reason")).toBeTruthy();
  });

  it("keeps what was read when it can't be read again", async () => {
    await open();
    client.health.mockRejectedValue(new Error("The record can't be read."));
    await reactAct(async () => useFactory.setState({ factory: { ...factory, revision: 999 } }));
    expect(screen.getByRole("alert").textContent).toContain("The record can't be read.");
    expect(heading("Sent back for the same reason")).toBeTruthy();
  });

  it("goes to the row it was asked for, and forgets that", async () => {
    shown = health({ suggestions: [edge], putOff: [waiting] });
    await open();
    await reactAct(async () => useSection.setState({ part: "suggestions", of: "waiting" }));
    const later = heading("Finished work waits for a Tester");
    expect(later.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(later);
    expect(useSection.getState()).toMatchObject({ part: null, of: null });
  });
});

describe("its words", () => {
  const HAN = /\p{Script=Han}/u;

  it("word a waiting role by how many there are", () => {
    const about = { type: "waiting", role: "tester", count: 1, days: 1, most: 3 } as const;
    expect(causeOf({ about, tasks: [1, 2, 3] })).toBe(
      "There is one Tester, and on one day three tasks reached testing at once.",
    );
    expect(wordsOf({ about, told: null })).toBe("Two Testers can work at once. Now there is one.");
    expect(wordsOf(waiting)).toBe("Three Testers can work at once. Now there are two.");
    expect(proposalOf(about)).toBe("Add a second Tester.");
    expect(titleOf({ ...about, role: "architect" })).toBe("Work waits for an Architect");
  });

  it("say word for word what agents read", () => {
    expect(wordsOf({ ...edge, told: "Look at the clock first" })).toBe("Look at the clock first.");
    expect(wordsOf(permission)).toBe(
      "Builders may edit files under `flows/**` without asking. Every other folder outside the task still needs your answer.",
    );
    expect(changeOf(permission)).toBe("Changes a permission");
    expect(changeOf(waiting)).toBe("Changes the team");
  });

  it("say when something repeated", () => {
    expect(repeated([at(9, 0, -2), at(10, 0, -2), at(11, 0, -2)])).toBe("3 times on Monday");
    expect(repeated([at(9, 0, -1), at(10)])).toBe("twice this week");
    expect(repeated([at(9, 0, -20), at(10)])).toBe("twice");
    expect([edge, permission, waiting, leftOut].map(frequency)).toEqual([
      "4 times this week",
      "5 times in two weeks",
      "38 min on average",
      "6 times",
    ]);
  });

  it("are whole in Chinese", async () => {
    await setLocale("zh");
    try {
      const own =
        /Test every range at its edges: just before, exactly on, and just after|flows\/(\*\*)?|test-results\/|\.gitignore|`/g;
      const all = [edge, permission, waiting, leftOut];
      const words = [
        ...all.flatMap((s) => [
          titleOf(s.about),
          proposalOf(s.about),
          changeOf(s),
          agreedTo(s),
          frequency(s),
          noteOf(s),
        ]),
        ...all.slice(1).flatMap((s) => [causeOf(s), wordsOf(s)]),
        ...[repairWords(silent)].flatMap((r) => [r.title, r.text, r.note]),
        ...[learned, silent].map((r) => repeated(r.atMs)),
        ...all.map(({ about }) => removedOf({ ...rule("r"), about })),
        ...tilesOf(health(), edgesOf("sevenDays", NOW)).map((t) => t.note),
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

describe("the entry of Health in the list of sections", () => {
  it.each([
    [3, 7, "3 suggestions wait, 7 rules in effect"],
    [1, 1, "1 suggestion waits, 1 rule in effect"],
    [0, 7, "Nothing to suggest, 7 rules in effect"],
    [2, undefined, "2 suggestions wait"],
  ])("says what waits and how many rules hold: %s, %s", (healthWaiting, rulesInEffect, said) => {
    expect(healthTip({ healthWaiting, rulesInEffect })).toBe(said);
  });

  it("no longer follows the project once it is taken back", () => {
    const off = registerHealth();
    off();
    useHealthPage.setState({ draft: "Why so often?" });
    useFactory.setState({ factory: { ...factory, projectId: "elsewhere" } });
    expect(useHealthPage.getState().draft).toBe("Why so often?");
  });

  it("keeps words nobody sent with their project", () => {
    useFactory.setState({ factory });
    const off = registerHealth();
    useHealthPage.setState({ draft: "Why so often?" });
    useFactory.setState({ factory: { ...factory, projectId: "elsewhere" } });
    expect(useHealthPage.getState().draft).toBe("");
    useFactory.setState({ factory });
    expect(useHealthPage.getState().draft).toBe("Why so often?");
    off();
  });
});

describe("what a look-back proposes", () => {
  const proposal = (over: Partial<RetroProposal> = {}): RetroProposal => ({
    id: "propose-order",
    title: "Test the edges of a range first",
    why: "Three of ten tasks came back for one.",
    from: [44],
    approved: null,
    effect: null,
    ...over,
  });
  const title = proposal().title;

  it("is answered among the suggestions, and is gone from the Plan too", async () => {
    let list = [retro({ proposals: [proposal(), proposal({ id: "old", title: "Answered", approved: true })] })];
    client.retros.mockImplementation(async () => list);
    client.act.mockImplementation(async (a: FactoryAction) => {
      if (a.type === "answerProposal")
        list = list.map((r) => ({
          ...r,
          proposals: r.proposals.map((p) => (p.id === a.proposal ? { ...p, approved: a.approve } : p)),
        }));
      return { made: null };
    });
    shown = health({ suggestions: [] });
    await open();
    expect(within(part("The Lead suggests")).queryByText("Answered")).toBeNull();
    expect(screen.queryByText(/Nothing to suggest right now/)).toBeNull();
    const plan = await reactAct(async () => render(<RetroSection factory={factory} />));
    expect(within(plan.container).getAllByText("Approved")).toHaveLength(1);
    await press("Approve", row(title));
    expect(acted()).toEqual([{ type: "answerProposal", proposal: "propose-order", approve: true }]);
    expect(screen.queryByRole("button", { name: title })).toBeNull();
    expect(within(plan.container).getAllByText("Approved")).toHaveLength(2);
    expect(screen.getByText(/Nothing to suggest right now/)).toBeInTheDocument();
    expect(said().title).toBe("Approved. The Lead is told.");
    await undo();
    expect(acted()[1]).toEqual({ type: "answerProposal", proposal: "propose-order", approve: false });
    expect(within(plan.container).getAllByText("Approved")).toHaveLength(1);
  });

  it("can be declined, and stays when the factory refuses", async () => {
    client.retros.mockResolvedValue([retro({ proposals: [proposal()] })]);
    client.act.mockRejectedValueOnce(new Error("The factory is being restored"));
    await open();
    await press(title);
    await press("Decline", row(title));
    expect(row(title)).toBeInTheDocument();
    await press("Decline", row(title));
    expect(acted()[1]).toEqual({ type: "answerProposal", proposal: "propose-order", approve: false });
    expect(said().title).toBe("Declined. The Lead is told.");
    await undo();
    expect(acted()[2]).toEqual({ type: "reopenProposal", proposal: "propose-order" });
  });

  it("stays at the end when it was declined, and Undo has it wait again", async () => {
    let list = [retro({ proposals: [proposal({ approved: false })] })];
    client.retros.mockImplementation(async () => list);
    client.act.mockImplementation(async () => {
      list = [retro({ proposals: [proposal()] })];
      return { made: null };
    });
    await open();
    expect(row(title)).toHaveTextContent("Declined.");
    expect(within(row(title)).queryByRole("button", { name: "Approve" })).toBeNull();
    const back = within(row(title)).getByRole("button", { name: `Undo: ${title}` });
    expect(back).toHaveAttribute("data-tooltip", expect.stringContaining("Undo"));
    await reactAct(async () => void fireEvent.click(back));
    expect(acted()).toEqual([{ type: "reopenProposal", proposal: "propose-order" }]);
    expect(within(row(title)).getAllByRole("button", { name: "Approve" }).length).toBeGreaterThan(0);
  });
});

it("has the numbers as one tab stop, each with its days in words", async () => {
  await open();
  const tiles = [...document.querySelectorAll<HTMLElement>("[data-tile]")];
  expect(tiles.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1]);
  reactAct(() => tiles[0]!.focus());
  fireEvent.keyDown(tiles[0]!, { key: "ArrowRight" });
  expect(tiles[1]).toHaveFocus();
  expect(tiles[1]).toHaveAccessibleDescription(/^Sent back: 6 of 14/);
});

it("says each day of a wait to the keyboard, one tab stop for all", async () => {
  await open();
  await press("Finished work waits for a Tester");
  const days = [...row("Finished work waits for a Tester").querySelectorAll<HTMLElement>("li[data-row]")];
  expect(days.map((d) => d.tabIndex)).toEqual([0, -1, -1]);
  expect(days[0]).toHaveAccessibleDescription(/: 61 min$/);
});

import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { executeAction, registerActions } from "@/platform/actions";
import type { FactoryAction, FactorySnapshot, OwnWork, TaskCard, Usage, UsagePart, WaitingStart } from "@/platform/ipc";
import { orders } from "../sample/board";
import { inUse } from "../sample/limits";
import { at, busy, member } from "../sample/people";
import { draftedReview } from "../sample/review";
import { card, meter, tableForTwo } from "../sample/table";
import { setNow } from "../shared/format";
import { taskName } from "../shared/names";
import { useFactory } from "../store";
import { dropDrafts } from "./drafts";
import {
  draftOf,
  partsShown,
  placesOf,
  placesTaken,
  planRows,
  queueText,
  readLimits,
  reasonOf,
  ringText,
  spendNow,
  tightest,
} from "./limits";
import { ManageOverlays } from "./Overlays";
import { SpendStatus } from "./SpendStatus";
import { showLimits, useManage, useSection } from "./state";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn(), cleanupPreview: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const NOW = at("15:06");
const withLimits = (full = false): FactorySnapshot => orders(inUse(tableForTwo(), full));
const usageOf = (over: Partial<Usage> = {}): Usage => ({ ...withLimits().usage, ...over });
const using = (over: Partial<Usage>): FactorySnapshot => ({ ...withLimits(), usage: usageOf(over) });
/** Without a free place: one Builder and one Tester are at work in the sample. */
const crowded = (over: Partial<FactorySnapshot["limits"]>, full = false): FactorySnapshot => {
  const factory = withLimits(full);
  return { ...factory, limits: { ...factory.limits, ...over } };
};
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);

beforeEach(() => {
  dropDrafts();
  setNow(NOW);
  for (const f of Object.values(client)) f.mockReset();
  client.act.mockResolvedValue({ revision: 1, task: null, message: null, made: null, next: null, repeated: false });
  client.cleanupPreview.mockResolvedValue(null);
  useManage.setState(useManage.getInitialState(), true);
  useSection.setState(useSection.getInitialState(), true);
});

/** A start of the person's own: the Orders API in the project itself. */
const yours = (over: Partial<WaitingStart> = {}): WaitingStart => ({
  ...withLimits(true).usage.queue![0]!,
  kind: "server",
  task: null,
  id: "start-1",
  yours: true,
  config: "Orders API",
  place: "orders",
  ...over,
});

describe("the tightest limit", () => {
  it("is the one that is used the most", () => {
    expect(tightest(withLimits(), NOW)).toMatchObject({ id: "memoryGb", tone: "ok" });
    expect(ringText(withLimits(), NOW)).toBe("Limits: memory is the fullest, at 73%");
    const spent = using({ spendUsd: meter(54, 60) });
    expect(tightest(spent, NOW)).toMatchObject({ id: "spendUsd", percent: 90, tone: "near" });
  });

  it("is reached when every Builder or Tester that may work does", () => {
    expect(tightest(crowded({ builders: 2, testers: 2 }), NOW)).toMatchObject({ id: "memoryGb", tone: "ok" });
    expect(tightest(crowded({ builders: 1 }), NOW)).toMatchObject({ id: "builders", tone: "full" });
    expect(ringText(crowded({ builders: 1 }), NOW)).toBe("Limits: 1 of 1 Builders are at work");
    expect(ringText(crowded({ testers: 1 }), NOW)).toBe("Limits: 1 of 1 Testers are at work");
    expect(ringText(crowded({ testers: 1 }, true), NOW)).toBe(
      "Limits: memory is at its limit, 1 of 1 Testers are at work, 2 starts wait",
    );
  });

  it("counts a Builder's place as the factory does", () => {
    const { cards, ...rest } = withLimits();
    const builders = (hold: FactorySnapshot["cards"][number]["hold"]) =>
      placesOf({ ...rest, cards: cards.map((c) => (c.id === 49 ? { ...c, hold } : c)) })[0]!.used;
    // Who waits for memory keeps the place; who is stuck on something else gives it back.
    expect(builders(null)).toBe(1);
    expect(builders({ reason: "memory", text: "", sinceMs: NOW })).toBe(1);
    expect(builders({ reason: "blocked", text: "", sinceMs: NOW })).toBe(0);
  });

  it("counts the plan until its window ends", () => {
    const plans = [{ provider: "claude", window: "five_hour", usedPercent: 92, resetsMs: NOW + 60_000 }];
    expect(ringText(using({ plans }), NOW)).toBe("Limits: the plan is the fullest, at 92%");
    expect(tightest(using({ plans }), NOW + 60_000)).toMatchObject({ id: "memoryGb" });
  });

  it("claims no limit is reached before it is", () => {
    expect(ringText(using({ memoryGb: meter(3.99, 4) }), NOW)).toBe("Limits: memory is the fullest, at 99%");
    expect(ringText(withLimits(true), NOW)).toBe("Limits: memory is at its limit, 2 starts wait");
  });

  it("is none without a limit, also in a record of an earlier version", () => {
    const none = meter(3, null);
    const before = usageOf({ cpuCores: none, memoryGb: none, diskGb: none });
    for (const key of ["queue", "parts", "plans", "readMs"] as const) delete before[key];
    const factory = { ...withLimits(), usage: before };
    expect(tightest(factory, NOW)).toBeNull();
    expect(ringText(factory, NOW)).toBe("Limits: none is set");
  });
});

describe("who takes a place", () => {
  const builder = member("builder", 1, busy(102, "Writing the queue rules", "14:48"));
  const members = [builder, member("builder", 2), member("builder", 3), member("tester", 1)];
  const building = (id: number, over: Partial<TaskCard> = {}) => card(id, { state: "building", ...over });
  const built = building(102, { people: ["Builder-1"] });
  const hold = (reason: NonNullable<TaskCard["hold"]>["reason"]) => ({ reason, text: "", sinceMs: NOW });
  const taken = (...cards: TaskCard[]) => placesTaken({ cards, members }).builder;
  const own: OwnWork = {
    kind: "branch",
    label: "try/phone-orders",
    branch: "try/phone-orders",
    commit: null,
    commits: 2,
    uncommitted: 0,
    lastMs: NOW,
    session: null,
    agent: null,
    pullRequest: null,
    url: null,
    threads: 0,
    author: null,
    asksReview: false,
  };
  const yourOwn = Array.from({ length: 32 }, (_, i) => building(i + 1, { own }));

  it("is not the person's own work", () => {
    expect(taken(...yourOwn, built)).toEqual([102]);
  });

  it("is no card that nobody is on, that is set aside or that is a review", () => {
    expect(taken(building(103))).toEqual([]);
    expect(taken({ ...built, hold: hold("setAside") })).toEqual([]);
    expect(taken({ ...draftedReview().card, state: "building", people: ["Builder-1"] })).toEqual([]);
  });

  it("is a card that waits for its busy Builder, and one the Committer sorts until it asks", () => {
    expect(taken(built, building(103, { people: ["Builder-1"] }))).toEqual([102, 103]);
    const sorted = building(102, { people: ["Committer"] });
    expect(taken(sorted)).toEqual([102]);
    expect(taken({ ...sorted, hold: hold("decision") })).toEqual([]);
  });

  it("is no test that is blocked", () => {
    const team = [member("tester", 1, busy(45, "Loading it on a slow connection", "14:35"))];
    const tested = card(45, { state: "testing", people: ["Tester-1"] });
    expect(placesTaken({ cards: [tested], members: team }).tester).toEqual([45]);
    expect(placesTaken({ cards: [{ ...tested, hold: hold("blocked") }], members: team }).tester).toEqual([]);
  });

  it("adds the Builders at work elsewhere on the machine", () => {
    const machine = { builders: 1, testers: 0, buildersElsewhere: 2, testersElsewhere: 0 };
    const [builders] = placesOf({ ...withLimits(), cards: [...yourOwn, built], members, machine });
    expect(builders!.used).toBe(3);
  });
});

describe("what the popup shows", () => {
  it("puts an even pace beside the use of the plan", () => {
    const [hours, week] = planRows(usageOf(), NOW);
    expect(hours).toMatchObject({ name: "5 hours", percent: 38, resets: "16:10", tone: "ok" });
    expect(Math.round(hours!.pace!)).toBe(79);
    expect(week!.resets).toMatch(/^Mon 09:00$/);
  });

  it("adds up seven days, a day without a record as nothing", () => {
    const { days } = usageOf();
    const spend = spendNow(usageOf({ days: days.filter((d) => d.day !== "2026-12-18") }), NOW);
    expect(spend.days).toHaveLength(7);
    expect(spend.days[2]).toEqual({ day: "2026-12-18", usd: 0 });
    expect(spend.today).toBe(25.5);
    expect(spend.missing).toBe(3);
  });

  it("keeps the IDE first, the main checkout last and the smallest worktrees together", () => {
    const [ide, main, tree] = usageOf().parts as [UsagePart, UsagePart, UsagePart];
    const trees = [1, 3, 2].map((memoryGb) => ({ ...tree, name: `t${memoryGb}`, memoryGb }));
    const { shown, rest } = partsShown([ide, main, ...trees], 2);
    expect(shown.map((p) => p.name)).toEqual(["OpenIDEA", "t3", "t2", "orders"]);
    expect(rest.map((p) => p.name)).toEqual(["t1"]);
  });

  it("says in the factory's words why a start waits when no limit is reached yet", () => {
    const { usage } = withLimits(true);
    const first = { ...usage.queue![0]!, text: "Another worker needs about 2 GB of memory." };
    expect(reasonOf(first, usage)).toBe("Memory is at its limit.");
    expect(reasonOf(first, { ...usage, memoryGb: meter(3, 4) })).toBe(first.text);
    // Use that could not be measured says nothing about its limit.
    expect(reasonOf({ ...first, state: "unmeasured" }, usage)).toBe(first.text);
  });

  it("names a start of the person by its configuration and place, first in line", () => {
    const { cards, usage } = withLimits(true);
    expect(queueText([yours(), ...usage.queue!], cards)).toBe(
      "Orders API in orders first, #53 Staff view of the day, and the tests of #45",
    );
    expect(queueText([yours({ place: "#52" })], cards)).toBe("Orders API in #52");
    // A title that brings the ticket's key along does not say it again.
    const named = cards.map((c) => (c.id === 53 ? { ...c, ticket: "ORD-753", title: `ORD-753: ${c.title}` } : c));
    expect(queueText(usage.queue!, named)).toBe(queueText(usage.queue!, cards));
  });

  it("does not count a start that only waits for the first look at the machine", () => {
    const queue = [yours({ state: "looking" })];
    expect(ringText(using({ queue }), NOW)).toBe("Limits: memory is the fullest, at 73%");
    expect(ringText(using({ queue: [yours({ state: "unmeasured" })] }), NOW)).toMatch(/, 1 start waits$/);
  });
});

describe("a limit as it is typed", () => {
  const { limits, host } = withLimits();
  const read = (over: Partial<ReturnType<typeof draftOf>>, before = limits, on = host) =>
    readLimits({ ...draftOf(before), ...over }, before, NOW, on);

  it("is no more than the machine has", () => {
    expect(read({ cpuCores: "17", memoryGb: "64.5", diskGb: "1000" }).errors).toEqual({
      cpuCores: "atlas has 16 cores. Type 16 or less",
      memoryGb: "atlas has 64 GB of memory. Type 64 or less",
      diskGb: "The disk of atlas has 960 GB. Type 960 or less",
    });
    expect(read({ cpuCores: "16", memoryGb: "64", diskGb: "960" }).errors).toEqual({});
    // Rounded down: what it names can be typed.
    const small = { ...host, machine: { cores: null, memoryGb: 15.58, diskGb: null } };
    expect(read({ memoryGb: "16" }, limits, small).errors.memoryGb).toMatch(/Type 15\.5 or less/);
    expect(read({ memoryGb: "15.5" }, limits, small).errors).toEqual({});
  });

  it("is no nonsense where nobody knows the machine", () => {
    const { machine: _, ...unknown } = host;
    expect(read({ memoryGb: "99999999999", spendUsd: "99999999999" }, limits, unknown).errors).toEqual({
      memoryGb: "Type 1000000 or less, or leave it empty for no limit",
      spendUsd: "Type 1000000 or less, or leave it empty for no limit",
    });
  });

  it("stays as it was when only another one changes", () => {
    const before = { ...limits, memoryGb: 128 };
    expect(read({ diskGb: "50" }, before).limits).toEqual({ ...before, diskGb: 50 });
    expect(read({ memoryGb: "100" }, before).errors.memoryGb).toBeTruthy();
  });
});

describe("the ring and its popup", () => {
  const opened = vi.fn();
  const started = vi.fn();
  beforeAll(() =>
    registerActions([
      { id: "factory.starts.now", title: "Start Now", run: ({ arg }) => started(arg) },
      {
        id: "factory.limits.open",
        title: "Limits",
        run: ({ arg }) => showLimits((arg as { anchor?: unknown } | undefined)?.anchor),
      },
      { id: "factory.task.open", title: "Open Task", run: ({ arg }) => opened((arg as { task: number }).task) },
    ]),
  );
  const start = async (factory: FactorySnapshot) => {
    client.snapshot.mockResolvedValue(factory);
    useFactory.setState({ factory, details: new Map() });
    await reactAct(
      async () =>
        void render(
          <>
            <SpendStatus />
            <ManageOverlays />
          </>,
        ),
    );
  };
  const ring = () => screen.getByRole("button", { name: /^Limits: / });
  const popup = () => screen.getByRole("dialog", { name: "Limits" });
  const open = async () => {
    await reactAct(async () => fireEvent.click(ring()));
    return within(popup());
  };

  it("colours the ring by how near the limit is", async () => {
    await start(withLimits());
    const show = (usage: Usage) => reactAct(() => useFactory.setState({ factory: { ...withLimits(), usage } }));
    expect(ring().dataset.tone).toBe("ok");
    show(usageOf({ memoryGb: meter(3.4, 4) }));
    expect(ring().dataset.tone).toBe("near");
    show(withLimits(true).usage);
    expect(ring().dataset.tone).toBe("full");
    reactAct(() => useFactory.setState({ factory: crowded({ builders: 1 }) }));
    expect(ring().dataset.tone).toBe("full");
  });

  it("stands at the moment of a scene that starts after it, whatever the date is", async () => {
    const factory = using({ memoryGb: meter(2.9, 8) });
    // The week of the plan has ended by then.
    setNow(at("09:00", 8));
    await start(factory);
    expect(ring()).toHaveAccessibleName("Limits: the processor is the fullest, at 45%");
    setNow(NOW);
    reactAct(() => useFactory.setState({ factory: { ...factory } }));
    expect(ring()).toHaveAccessibleName("Limits: the plan is the fullest, at 61%");
  });

  it("opens over the ring and gives the focus back to it", async () => {
    await start(withLimits());
    const p = await open();
    expect(ring().getAttribute("aria-expanded")).toBe("true");
    expect(p.getByText("OpenIDEA")).toBeTruthy();
    expect(p.getByText("At least: 3 tasks did not report their cost.")).toBeTruthy();
    expect(p.queryByRole("status")).toBeNull();
    await reactAct(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(ring());
  });

  describe("at a link of a page", () => {
    const link = () => screen.getByRole("button", { name: "The link" });
    const press = () => reactAct(async () => void executeAction("factory.limits.open", { anchor: link() }));
    const startLinked = async () => {
      await start(withLimits());
      render(<button type="button">The link</button>);
      await press();
    };

    it("stands there, and gives the focus back to the link on Escape and on Close", async () => {
      await startLinked();
      expect(useManage.getState()).toMatchObject({ popup: "limits", anchor: link() });
      // The ring's own popup is held at the right edge of the window.
      expect(popup().style.right).toBe("");
      await reactAct(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(link());
      await press();
      await reactAct(async () => fireEvent.click(within(popup()).getByRole("button", { name: "Close" })));
      expect(document.activeElement).toBe(link());
    });

    it("closes when the same link is pressed again", async () => {
      await startLinked();
      await press();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(useManage.getState()).toMatchObject({ popup: null, anchor: null });
      expect(document.activeElement).toBe(link());
    });

    it("stands at the ring again without one", async () => {
      await startLinked();
      await press();
      const p = await open();
      expect(useManage.getState()).toMatchObject({ popup: "limits", anchor: null });
      expect(popup().style.right).toBe("8px");
      await reactAct(async () => fireEvent.click(p.getByRole("button", { name: "Close" })));
      expect(document.activeElement).toBe(ring());
    });
  });

  it("changes one limit in its place", async () => {
    await start(withLimits());
    const p = await open();
    fireEvent.click(p.getByRole("button", { name: /^Memory: 2\.9 of 4 GB/ }));
    const field = p.getByRole("textbox", { name: "Limit: Memory" });
    fireEvent.change(field, { target: { value: "2" } });
    expect(p.getByRole("status").textContent).toMatch(/^Memory: this is at or under/);
    fireEvent.change(field, { target: { value: "none" } });
    await reactAct(async () => fireEvent.keyDown(field, { key: "Enter" }));
    expect(p.getByRole("alert").textContent).toMatch(/Type a number/);
    expect(client.act).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "8" } });
    await reactAct(async () => fireEvent.keyDown(field, { key: "Enter" }));
    expect(acted()).toEqual([{ type: "setLimits", limits: { ...withLimits().limits, memoryGb: 8 } }]);
    await waitFor(() => expect(document.activeElement).toBe(p.getByRole("button", { name: /^Memory: / })));
  });

  it("leaves a limit alone on Escape, and only closes the field", async () => {
    await start(withLimits());
    const p = await open();
    fireEvent.click(p.getByRole("button", { name: /^Disk: / }));
    const field = p.getByRole("textbox", { name: "Limit: Disk" });
    fireEvent.change(field, { target: { value: "5" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(p.queryByRole("textbox")).toBeNull();
    expect(popup()).toBeTruthy();
    expect(client.act).not.toHaveBeenCalled();
  });

  it("says what waits at a limit and in which order", async () => {
    await start(withLimits(true));
    const p = await open();
    const [staff, tests] = [taskName(53), taskName(45)];
    expect(p.getByRole("status").textContent).toBe(
      `Memory is at its limit. 2 starts wait and go on by themselves: ${staff} Staff view of the day and the tests of ${tests}.`,
    );
    expect(p.queryByRole("button", { name: "Do Not Start" })).toBeNull();
  });

  it("lets a start of the person go past the limit, but not past the spend", async () => {
    const full = withLimits(true);
    const waits = (start: WaitingStart) => ({
      ...full,
      usage: { ...full.usage, queue: [start, ...full.usage.queue!] },
    });
    await start(waits(yours()));
    const p = await open();
    expect(p.getByRole("status").textContent).toContain(
      "3 starts wait and go on by themselves: Orders API in orders first",
    );
    expect(p.getByRole("button", { name: "Do Not Start" })).toBeTruthy();
    await reactAct(async () => fireEvent.click(p.getByRole("button", { name: "Start Now" })));
    expect(started).toHaveBeenCalledWith({ id: "start-1", name: "Orders API" });
    reactAct(() => useFactory.setState({ factory: waits(yours({ reason: "spend" })) }));
    expect(p.queryByRole("button", { name: "Start Now" })).toBeNull();
    expect(p.getByRole("button", { name: "Do Not Start" })).toBeTruthy();
  });

  it("tells the agents from what they build when the host does", async () => {
    const { parts } = usageOf();
    const [ide, ...rest] = parts!.map((part) =>
      part.place === "ide" ? part : { ...part, agentsCpu: 0.1, agentsMemoryGb: part.place === "main" ? 0 : 0.2 },
    );
    await start(using({ parts: [ide!, ...rest] }));
    const p = await open();
    const cells = (name: RegExp) =>
      within(p.getByRole("row", { name }))
        .getAllByRole("cell")
        .map((c) => c.textContent);
    expect(cells(/^OpenIDEA/)).toEqual(["0.3", "0.7 GB", "0.5 GB"]);
    expect(cells(/^Agents/)).toEqual(["0.3", "0.6 GB", ""]);
    expect(cells(/^ORD-733/)).toEqual(["0.7", "0.9 GB", "1.2 GB"]);
  });

  it("refuses more than the machine has and says why in the field", async () => {
    await start(withLimits());
    const p = await open();
    fireEvent.click(p.getByRole("button", { name: /^Processor: / }));
    const field = p.getByRole("textbox", { name: "Limit: Processor" });
    fireEvent.change(field, { target: { value: "99999999999" } });
    expect(p.getByRole("alert").textContent).toBe("atlas has 16 cores. Type 16 or less");
    expect(field.getAttribute("aria-describedby")).toBe(p.getByRole("alert").id);
    await reactAct(async () => fireEvent.keyDown(field, { key: "Enter" }));
    expect(client.act).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "16" } });
    await reactAct(async () => fireEvent.keyDown(field, { key: "Enter" }));
    expect(acted()).toEqual([{ type: "setLimits", limits: { ...withLimits().limits, cpuCores: 16 } }]);
  });

  it("shows the team's places only when none is free, and the raised limit after that", async () => {
    await start(crowded({ builders: 1 }));
    const p = await open();
    expect(p.queryByText("Testers")).toBeNull();
    expect(p.getByRole("button", { name: /^Builders: 1 of 1/ })).toBeTruthy();
    reactAct(() => useFactory.setState({ factory: crowded({ builders: 3 }) }));
    expect(p.getByRole("button", { name: /^Builders: 1 of 3/ })).toBeTruthy();
  });

  it("closes only the cleanup on Escape", async () => {
    await start(withLimits());
    const p = await open();
    const button = p.getByRole("button", { name: "Clean Up…" });
    await reactAct(async () => fireEvent.click(button));
    expect(screen.getByRole("dialog", { name: "Clean up finished work?" })).toBeTruthy();
    await reactAct(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(screen.queryByRole("dialog", { name: "Clean up finished work?" })).toBeNull();
    expect(popup()).toBeTruthy();
    expect(document.activeElement).toBe(button);
  });

  it("closes when a task is opened from it", async () => {
    await start(withLimits(true));
    const p = await open();
    fireEvent.click(p.getByRole("button", { name: taskName(45) }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(opened).toHaveBeenCalledWith(45);
  });

  it("names in full what a row has no room for", async () => {
    await start(withLimits());
    const p = await open();
    const said = (name: string) => p.getByText(name).closest("[data-tooltip]")?.getAttribute("data-tooltip");
    expect(said("OpenIDEA")).toBe("OpenIDEA\neditor, servers");
    expect(said("task-49")).toBe(`task-49\n${taskName(49)} Waiting list\nBuilder, building`);
    expect(said("main")).toBe("orders, the main checkout\nYou");
  });

  it("asks for the days when it opens the use by day and task", async () => {
    await start(withLimits());
    const p = await open();
    await reactAct(async () => fireEvent.click(p.getByRole("button", { name: "By Day and Task" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useSection.getState()).toMatchObject({ section: "limits", part: "days" });
  });

  it("opens the limits page with its fields", async () => {
    await start(withLimits());
    const p = await open();
    await reactAct(async () => fireEvent.click(p.getByRole("button", { name: "Change…" })));
    expect(useManage.getState()).toMatchObject({ popup: null, edit: null });
    expect(useSection.getState()).toMatchObject({ section: "limits", editing: "limits" });
  });
});

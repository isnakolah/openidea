import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, OwnWork, TaskCard, Usage, UsageRecord } from "@/platform/ipc";
import { registerAction } from "@/platform/actions";
import { provideNotificationService, type NotificationService } from "@/workbench/contributions";
import { orders } from "../sample/board";
import { ordersFactory } from "../sample/factory";
import { noHealth } from "../sample/health";
import { inUse } from "../sample/limits";
import { at } from "../sample/people";
import { draftedReview } from "../sample/review";
import { card, meter, tableForTwo } from "../sample/table";
import { setNow } from "../shared/format";
import { taskName } from "../shared/names";
import { useFactory } from "../store";
import { dropDrafts } from "./drafts";
import { FactoryView } from "./FactoryView";
import { limitsCount, limitsTip } from "./limitRows";
import { useManage, useSection } from "./state";
import { registerLimits } from "./Usage";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn(), cleanupPreview: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));
const ask = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/messages", async (original) => ({
  ...(await original<typeof import("@/workbench/messages")>()),
  ask,
}));

const NOW = at("15:06");
const notify = vi.fn<NotificationService["notify"]>();
const base = (full = false): FactorySnapshot => orders(inUse(tableForTwo(), full));
const using = (usage: Partial<Usage>, full = false): FactorySnapshot => {
  const factory = base(full);
  return { ...factory, usage: { ...factory.usage, ...usage } };
};
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);

beforeEach(() => {
  dropDrafts();
  setNow(NOW);
  notify.mockReset();
  ask.mockReset();
  for (const f of Object.values(client)) f.mockReset();
  client.act.mockResolvedValue({ revision: 1, task: null, message: null, made: null, next: null, repeated: false });
  client.cleanupPreview.mockResolvedValue(null);
  provideNotificationService({ notify });
  useManage.setState(useManage.getInitialState(), true);
  useSection.setState({ ...useSection.getInitialState(), section: "limits" }, true);
  registerLimits();
});

function hold(factory: FactorySnapshot) {
  client.snapshot.mockResolvedValue(factory);
  useFactory.setState({ factory, details: new Map() });
}
async function show(factory: FactorySnapshot) {
  hold(factory);
  await reactAct(async () => void render(<FactoryView />));
}

const table = (name: string) => within(screen.getByRole("table", { name }));
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((c) => c.textContent);
const limit = (id: string) => document.querySelector<HTMLElement>(`[data-limit="${id}"]`)!;
const edit = () => screen.getByRole("button", { name: "Edit" });
const save = () => screen.getByRole("button", { name: "Save" });
const field = (name: RegExp) => screen.getByRole("textbox", { name });
const click = (el: HTMLElement) => reactAct(async () => void fireEvent.click(el));
const press = (el: Element, key: string) => reactAct(async () => void fireEvent.keyDown(el, { key }));
const pick = async (name: RegExp, option: string) => {
  await click(screen.getByRole("button", { name }));
  await click(screen.getByRole("option", { name: option }));
};

describe("the limits table", () => {
  it("tells what the IDE takes, with its agents, from what the project takes", async () => {
    const parts = base().usage.parts!.map((p) =>
      p.place === "ide"
        ? { ...p, cpuCores: 0.2, memoryGb: 0.4 }
        : p.task === 49
          ? { ...p, agentsCpu: 0.1, agentsMemoryGb: 0.3 }
          : p,
    );
    await show(using({ parts }));
    expect(cells(limit("memoryGb"))).toEqual(["Memory", "", "2.9 GB", "0.7", "2.2", "0.6 GB", "3.3 GB", "4 GB"]);
    expect(cells(limit("cpuCores"))).toEqual([
      "Processor",
      "",
      "1.8 cores",
      "0.3",
      "1.5",
      "1 core",
      "3.4 cores",
      "4 cores",
    ]);
    expect(limit("memoryGb").dataset.tooltip).toBe(
      "Memory: 2.9 GB in use (the IDE 0.7 GB, orders 2.2 GB), 0.6 GB reserved, peak today 3.3 GB, limit 4 GB",
    );
    // The two sums under the table are the same numbers.
    const uses = table("What uses it").getAllByRole("row");
    expect(cells(uses[1]!)).toEqual(["OpenIDEAeditor, servers, agents", "0.3", "0.7 GB", "0.5 GB"]);
    expect(cells(uses[2]!)).toEqual(["ordersbuilds, tests, runs", "1.5", "2.2 GB", "3.3 GB"]);
    const tree = uses.find((r) => r.textContent!.includes("task-49"))!;
    expect(cells(tree).slice(1)).toEqual(["0.4", "0.4 GB", "0.9 GB"]);
  });

  it("leaves the two columns empty while an earlier host tells no parts", async () => {
    await show(using({ parts: undefined }));
    expect(cells(limit("memoryGb")).slice(2, 5)).toEqual(["2.9 GB", "", ""]);
    expect(screen.getByText("Not measured yet")).toBeTruthy();
  });

  it("has the plan and the spend in the same columns", async () => {
    await show(base());
    expect(cells(limit("claude:five_hour"))).toEqual(["Plan, 5 hours", "", "38%", "", "", "", "", "resets 16:10"]);
    expect(cells(limit("spendUsd"))).toEqual(["Spendsince 16 December", "", "$107.90", "", "", "", "", "No limit"]);
  });

  it("says in the row what waits for it", async () => {
    await show(base(true));
    expect(limit("memoryGb").textContent).toContain("2 starts wait");
    expect(limit("memoryGb").dataset.tone).toBe("full");
    // Which ones is under the table, as in the popup.
    expect(screen.getByRole("status").textContent).toBe(
      `Memory is at its limit. 2 starts wait and go on by themselves: ${taskName(53)} Staff view of the day and the tests of ${taskName(45)}.`,
    );
    expect(limit("diskGb").querySelector("[data-note]")).toBeNull();
    const { limits } = base();
    reactAct(() => hold({ ...base(), limits: { ...limits, builders: 1 } }));
    expect(limit("builders").textContent).toContain("#53 waits for one");
    reactAct(() => hold(using({ memoryGb: meter(4, 4) })));
    expect(limit("memoryGb").textContent).toContain("new starts wait");
  });

  it("names no work or review of the person's own as what waits for a place", async () => {
    const factory = base();
    const { review } = draftedReview().card;
    const own = { kind: "branch", label: "try/phone-orders" } as OwnWork;
    const first = (id: number, over: Partial<TaskCard>) => card(id, { next: true, order: -1, sinceMs: 1, ...over });
    const yours = (["planned", "testing"] as const).flatMap((state, i) => [
      first(90 + i, { state, own }),
      first(92 + i, { state, review }),
    ]);
    const limits = { ...factory.limits, builders: 1, testers: 1 };
    await show({ ...factory, cards: [...yours, ...factory.cards], limits });
    expect(limit("builders").textContent).toContain("#53 waits for one");
    expect(limit("testers").textContent).toContain("#44 waits for one");
  });

  it("lets the person start or give up their own from the page, which keeps the focus", async () => {
    const full = base(true);
    const own = { ...full.usage.queue![0]!, task: null, id: "s1", yours: true, config: "Orders API", place: "orders" };
    const started = vi.fn(async () => reactAct(() => hold(full)));
    const off = registerAction({ id: "factory.starts.now", title: "Start Now", run: started });
    try {
      await show(using({ queue: [own, ...full.usage.queue!] }, true));
      expect(screen.getByRole("status")).toHaveTextContent("3 starts wait");
      expect(screen.getByRole("button", { name: "Do Not Start" })).toBeInTheDocument();
      const start = screen.getByRole("button", { name: "Start Now" });
      reactAct(() => start.focus());
      await click(start);
      expect(started).toHaveBeenCalledWith(expect.objectContaining({ arg: { id: "s1", name: "Orders API" } }));
      expect(screen.queryByRole("button", { name: "Start Now" })).toBeNull();
      await waitFor(() => expect(screen.getByRole("heading", { name: "Limits and use" })).toHaveFocus());
    } finally {
      off();
    }
  });

  it("names the model of each role under what the tasks cost, and leads to where they are chosen", async () => {
    const factory = ordersFactory(noHealth([]));
    await show(factory);
    const cost = screen.getByRole("region", { name: "Finished tasks" });
    expect(cost).toHaveTextContent("Builder: Opus 5.6");
    expect(cost).toHaveTextContent("Committer: Sonnet 5.6");
    await click(within(cost).getByRole("button", { name: "Choose the Models" }));
    expect(useSection.getState().section).toBe("team");
  });

  it("calls the processor by one name, also in the record", async () => {
    const text = "CPU passed 80 % of its limit: 3.9 of 4";
    await show(using({ record: [{ atMs: NOW, kind: "peak", text, task: null, bytes: null }] }));
    const record = screen.getByRole("region", { name: "Record" });
    expect(record).toHaveTextContent("Processor passed 80 % of its limit");
    expect(record).not.toHaveTextContent("CPU");
  });

  it("counts no start that is only looked at, and says under the table what no row can say", async () => {
    const [first] = base(true).usage.queue!;
    const text = "The memory use of this project could not be measured, so its limit can't be kept.";
    await show(using({ queue: [{ ...first!, state: "looking" }] }));
    expect(limit("memoryGb").querySelector("[data-note]")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    reactAct(() => hold(using({ queue: [{ ...first!, text, state: "unmeasured" }] })));
    expect(limit("memoryGb").querySelector("[data-note]")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain(text);
  });

  it("tells all numbers of a row in its description, whatever columns there are", async () => {
    await show(base(true));
    expect(limit("memoryGb")).toHaveAccessibleDescription(
      "Memory: 4 GB in use (the IDE 0.7 GB, orders 3.3 GB), peak today 4 GB, limit 4 GB\n2 starts wait",
    );
    expect(limit("claude:five_hour")).toHaveAccessibleDescription(/^38% used[^]*\sresets 16:10$/);
    expect(table("Use by day").getAllByRole("row")[1]).toHaveAccessibleDescription(/\$25\.50\s[^]*3\.8 GB of disk$/);
  });

  it("is one tab stop, with the arrow keys between its rows but not in its fields", async () => {
    await show(base());
    const rows = table("What is in use").getAllByRole("row").slice(1);
    const stops = () => rows.filter((r) => r.tabIndex === 0);
    expect(stops()).toEqual([rows[0]]);
    reactAct(() => rows[0]!.focus());
    await press(rows[0]!, "ArrowDown");
    expect(document.activeElement).toBe(rows[1]);
    expect(stops()).toEqual([rows[1]]);
    await press(rows[1]!, "End");
    expect(document.activeElement).toBe(rows.at(-1));
    await press(rows.at(-1)!, "ArrowDown");
    expect(document.activeElement).toBe(rows.at(-1));
    await press(rows.at(-1)!, "Home");
    expect(document.activeElement).toBe(rows[0]);

    await click(edit());
    await press(field(/^Limit of the processor/), "ArrowDown");
    expect(document.activeElement).toBe(field(/^Limit of the processor/));
  });

  it("counts a reached limit in the list of sections and puts it in words", () => {
    expect(limitsCount(base())).toBeNull();
    expect(limitsTip(base())).toBe("Memory at 73%, $25.50 spent today");
    expect(limitsCount(base(true))).toEqual({ n: 1, tone: "warning" });
    expect(limitsTip(base(true))).toBe("Memory is at its limit, 2 starts wait");
  });
});

describe("the limits as fields", () => {
  const { limits, team } = base();

  it("opens on the first field, saves what changed and gives the focus back", async () => {
    await show(base());
    await click(edit());
    expect(document.activeElement).toBe(field(/^Limit of the processor/));
    // Somebody else changed another limit meanwhile.
    reactAct(() => hold({ ...base(), limits: { ...limits, diskGb: 99 } }));
    fireEvent.change(field(/^Limit of memory/), { target: { value: "8" } });
    await press(field(/^Limit of memory/), "Enter");
    expect(acted()).toEqual([{ type: "setLimits", limits: { ...limits, diskGb: 99, memoryGb: 8 } }]);
    expect(screen.queryByRole("textbox")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(edit()));

    const [{ title, actions }] = notify.mock.calls[0]!;
    expect(title).toBe("The limits are changed.");
    await reactAct(async () => void actions![0]!.run());
    expect(acted()[1]).toEqual({ type: "setLimits", limits: { ...limits, diskGb: 99 } });
    expect(acted()).toHaveLength(2);
  });

  it("marks what is no limit, says why, and saves nothing until it is right", async () => {
    await show(base());
    await click(edit());
    const memory = field(/^Limit of memory/);
    fireEvent.change(memory, { target: { value: "lots" } });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Type a number, or leave it empty for no limit");
    expect(memory.getAttribute("aria-invalid")).toBe("true");
    expect(memory.getAttribute("aria-describedby")).toBe(alert.id);
    expect(memory.dataset.tooltip).toBe(alert.textContent);
    expect(save().getAttribute("aria-disabled")).toBe("true");
    await click(save());
    expect(document.activeElement).toBe(memory);
    expect(client.act).not.toHaveBeenCalled();
    fireEvent.change(memory, { target: { value: "2" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/^Memory: this is at or under/);
  });

  it("has what a quick task may take, in thousands", async () => {
    await show(base());
    const row = () => document.querySelector<HTMLElement>('[data-limit="quickTokens"]')!;
    expect(row()).toHaveTextContent("Quick task");
    expect(row()).toHaveTextContent("150k tokens");
    await click(edit());
    const cap = () => field(/^Tokens for a quick task/);
    expect(cap()).toHaveProperty("value", "150");
    for (const [typed, why] of [
      ["", "Type 10 or more: a quick task always has a limit"],
      ["1.5", "Type a whole number"],
      ["9", "Type 10 or more: a quick task always has a limit"],
    ] as const) {
      fireEvent.change(cap(), { target: { value: typed } });
      expect(screen.getByRole("alert").textContent).toBe(why);
    }
    fireEvent.change(cap(), { target: { value: "200" } });
    await press(cap(), "Enter");
    expect(acted()).toEqual([{ type: "setLimits", limits: { ...limits, quickTokens: 200_000 } }]);
  });

  it("leaves everything as it was on Escape", async () => {
    await show(base());
    await click(edit());
    fireEvent.change(field(/^Limit of the disk/), { target: { value: "5" } });
    ask.mockResolvedValueOnce({ button: "cancel", checked: false });
    await press(field(/^Limit of the disk/), "Escape");
    expect(field(/^Limit of the disk/)).toHaveProperty("value", "5");
    ask.mockResolvedValueOnce({ button: "discard", checked: false });
    await press(field(/^Limit of the disk/), "Escape");
    expect(client.act).not.toHaveBeenCalled();
    expect(useSection.getState()).toMatchObject({ section: "limits", editing: null });
    await waitFor(() => expect(document.activeElement).toBe(edit()));
    await click(edit());
    expect(field(/^Limit of the disk/)).toHaveProperty("value", "40");
  });

  it("changes the count of the team with the limit, and takes both back", async () => {
    const counted = team.map((r) => (r.role === "builder" ? { ...r, count: 5 } : r));
    await show(base());
    await click(edit());
    await pick(/^Builders at once: 3/, "5");
    await click(save());
    const changed = { ...limits, builders: 5 };
    expect(acted()).toEqual([
      { type: "setLimits", limits: changed },
      { type: "setTeam", team: counted },
    ]);
    reactAct(() => hold({ ...base(), limits: changed, team: counted }));
    await reactAct(async () => void notify.mock.calls[0]![0].actions![0]!.run());
    await waitFor(() => expect(acted()).toHaveLength(4));
    expect(acted().slice(2)).toEqual([
      { type: "setLimits", limits },
      { type: "setTeam", team },
    ]);
  });

  it("puts the limit back when the team refuses its count, and keeps the fields", async () => {
    const refuse = (action: FactoryAction) =>
      action.type === "setTeam" ? Promise.reject(new Error("The team is changing")) : Promise.resolve({ task: null });
    client.act.mockImplementation(refuse);
    await show(base());
    await click(edit());
    await pick(/^Testers at once: 2/, "4");
    await click(save());
    expect(acted().map((a) => a.type)).toEqual(["setLimits", "setTeam", "setLimits"]);
    expect(acted()[2]).toEqual({ type: "setLimits", limits });
    expect(screen.getByRole("button", { name: /^Testers at once: 4/ })).toBeTruthy();
    expect(screen.getByText("This was not saved. Your changes are still here.")).toBeTruthy();
  });

  it("offers no fields for a factory another tool runs", async () => {
    await show({ ...base(), external: "inspect" });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

describe("what is under the table", () => {
  const line = (time: string, over: Partial<UsageRecord>): UsageRecord => ({
    atMs: at(time),
    kind: "start",
    text: "",
    task: null,
    bytes: null,
    ...over,
  });

  it("lists today first, and lands there from the popup", async () => {
    await show(base());
    const rows = table("Use by day").getAllByRole("row").slice(1);
    expect(rows).toHaveLength(7);
    expect(cells(rows[0]!)).toEqual(["Today", "", "$25.50", "3.4", "3.3 GB", "3.8 GB"]);
    reactAct(() => useSection.setState({ part: "days" }));
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "By Day and Task" }));
    expect(useSection.getState().part).toBeNull();
  });

  it("tells the task of a worktree and what the bars show without a mouse", async () => {
    await show(base());
    const uses = table("What uses it").getAllByRole("row").slice(1);
    const tree = uses.find((r) => r.textContent!.includes("task-49"))!;
    expect(tree).toHaveAccessibleDescription(/Waiting list/);
    reactAct(() => uses[0]!.focus());
    await press(uses[0]!, "End");
    expect(document.activeElement).toBe(uses.at(-1));
    expect(uses.filter((r) => r.tabIndex === 0)).toHaveLength(1);

    const legend = within(screen.getByRole("list", { name: "What the bars show" })).getAllByRole("listitem");
    expect(legend).toHaveLength(4);
    expect(legend[2]).toHaveAccessibleDescription("Held for work that has started");
    reactAct(() => legend[0]!.focus());
    await press(legend[0]!, "ArrowRight");
    expect(document.activeElement).toBe(legend[1]);
  });

  it("has every tooltip of the page on something the keyboard reaches", async () => {
    await show(base(true));
    const said = [...document.querySelectorAll<HTMLElement>("[data-tooltip-focus]")].map((el) => el.dataset.tooltip);
    const mouseOnly = [...document.querySelectorAll<HTMLElement>("section [data-tooltip], [role=table] [data-tooltip]")]
      .filter((el) => el.dataset.tooltipFocus === undefined && el.dataset.tooltip !== el.textContent)
      .filter((el) => !said.some((text) => text?.includes(el.dataset.tooltip!)));
    expect(mouseOnly.map((el) => el.dataset.tooltip)).toEqual([]);
  });

  it("puts what repeats under one line that opens", async () => {
    const record = [
      line("10:20", { text: "#49 started with about $9 kept for it" }),
      line("13:58", { kind: "limitReached", text: "Memory reached its limit: 4 of 4. Nothing new starts" }),
      line("11:40", { text: "#53 started with about $4 kept for it" }),
      line("14:10", { kind: "limitReached", text: "Memory reached its limit: 4.1 of 4. Nothing new starts" }),
      line("14:20", { kind: "limitReached", text: "Disk reached its limit: 40 of 40. Nothing new starts" }),
    ];
    await show(using({ record }));
    const list = within(screen.getByRole("region", { name: "Record" }));
    expect(list.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "14:20Disk reached its limit: 40 of 40. Nothing new starts",
      "14:10Memory reached its limit: 4.1 of 4. Nothing new starts2 times",
      "11:40Tasks started2 times",
    ]);
    const group = list.getByRole("button", { name: /Tasks started/ });
    expect(group.getAttribute("aria-expanded")).toBe("false");
    await click(group);
    expect(group.getAttribute("aria-expanded")).toBe("true");
    expect(list.getByText("10:20")).toBeTruthy();
    expect(list.getByRole("button", { name: "#53" })).toBeTruthy();
  });
});

import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import type { FactoryAction, FactorySnapshot, Usage, UsagePart } from "@/platform/ipc";
import { withLimits } from "../sample/limits";
import { at } from "../sample/people";
import { meter } from "../sample/table";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { partsShown, planRows, reasonOf, ringText, spendNow, tightest } from "./limits";
import { ManageOverlays } from "./Overlays";
import { SpendStatus } from "./SpendStatus";
import { showPopup, useManage } from "./state";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn(), cleanupPreview: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const NOW = at("10:10");
const usageOf = (over: Partial<Usage> = {}): Usage => ({ ...withLimits().usage, ...over });
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);

beforeEach(() => {
  setNow(NOW);
  for (const f of Object.values(client)) f.mockReset();
  client.act.mockResolvedValue({ revision: 1, task: null, message: null, made: null, next: null, repeated: false });
  client.cleanupPreview.mockResolvedValue(null);
  useManage.setState(useManage.getInitialState(), true);
});

describe("the tightest limit", () => {
  it("is the one that is used the most", () => {
    expect(tightest(usageOf(), NOW)).toMatchObject({ id: "memoryGb", tone: "ok" });
    expect(ringText(usageOf(), NOW)).toBe("Limits: memory is the fullest, at 73%");
    expect(tightest(usageOf({ spendUsd: meter(54, 60) }), NOW)).toEqual({ id: "spendUsd", percent: 90, tone: "near" });
  });

  it("counts the plan until its window ends", () => {
    const plans = [{ provider: "claude", window: "five_hour", usedPercent: 92, resetsMs: NOW + 60_000 }];
    expect(ringText(usageOf({ plans }), NOW)).toBe("Limits: the plan is the fullest, at 92%");
    expect(tightest(usageOf({ plans }), NOW + 60_000)).toMatchObject({ id: "memoryGb" });
  });

  it("claims no limit is reached before it is", () => {
    expect(ringText(usageOf({ memoryGb: meter(3.99, 4) }), NOW)).toBe("Limits: memory is the fullest, at 99%");
    expect(ringText(withLimits(true).usage, NOW)).toBe("Limits: memory is at its limit, 2 starts wait");
  });

  it("is none without a limit, also in a record of an earlier version", () => {
    const none = meter(3, null);
    const before = usageOf({ cpuCores: none, memoryGb: none, diskGb: none });
    for (const key of ["queue", "parts", "plans", "readMs"] as const) delete before[key];
    expect(tightest(before, NOW)).toBeNull();
    expect(ringText(before, NOW)).toBe("Limits: none is set");
  });
});

describe("what the popup shows", () => {
  it("puts an even pace beside the use of the plan", () => {
    const [hours, week] = planRows(usageOf(), NOW);
    expect(hours).toMatchObject({ name: "5 hours", percent: 38, resets: "12:34", tone: "ok" });
    expect(Math.round(hours!.pace!)).toBe(52);
    expect(week!.resets).toMatch(/^Sat 08:15$/);
  });

  it("adds up seven days, a day without a record as nothing", () => {
    const { days } = usageOf();
    const spend = spendNow(usageOf({ days: days.filter((d) => d.day !== "2026-12-18") }), NOW);
    expect(spend.days).toHaveLength(7);
    expect(spend.days[2]).toEqual({ day: "2026-12-18", usd: 0 });
    expect(spend.today).toBe(25.5);
    expect(spend.week).toBeCloseTo(101.7);
    expect(spend.missing).toBe(3);
  });

  it("keeps the IDE first, the main checkout last and the smallest worktrees together", () => {
    const [ide, main, tree] = usageOf().parts as [UsagePart, UsagePart, UsagePart];
    const trees = [1, 3, 2].map((memoryGb) => ({ ...tree, name: `t${memoryGb}`, memoryGb }));
    const { shown, rest } = partsShown([ide, main, ...trees], 2);
    expect(shown.map((p) => p.name)).toEqual(["OpenIDEA", "t3", "t2", "table-for-two"]);
    expect(rest.map((p) => p.name)).toEqual(["t1"]);
  });

  it("says in the factory's words why a start waits when no limit is reached yet", () => {
    const { usage } = withLimits(true);
    const first = { ...usage.queue![0]!, text: "Another worker needs about 2 GB of memory." };
    expect(reasonOf(first, usage)).toBe("Memory is at its limit.");
    expect(reasonOf(first, { ...usage, memoryGb: meter(3, 4) })).toBe(first.text);
  });
});

describe("the ring and its popup", () => {
  beforeAll(() => registerActions([{ id: "factory.limits.open", title: "Limits", run: () => showPopup("limits") }]));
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
  });

  it("opens over the ring and gives the focus back to it", async () => {
    await start(withLimits());
    const p = await open();
    expect(ring().getAttribute("aria-expanded")).toBe("true");
    expect(p.getByText("OpenIDEA")).toBeTruthy();
    expect(p.getByText("At least: 3 tasks did not report their cost.")).toBeTruthy();
    expect(p.queryByText(/starts? waits?/)).toBeNull();
    await reactAct(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(ring());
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
    fireEvent.click(p.getByRole("button", { name: /^Builders: / }));
    const field = p.getByRole("textbox", { name: "Limit: Builders" });
    fireEvent.change(field, { target: { value: "5" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(p.queryByRole("textbox")).toBeNull();
    expect(popup()).toBeTruthy();
    expect(client.act).not.toHaveBeenCalled();
  });

  it("says what waits at a limit and in which order", async () => {
    await start(withLimits(true));
    const p = await open();
    expect(p.getByRole("status").textContent).toBe(
      "Memory is at its limit. 2 starts wait and go on by themselves: the tests of #45 and #47 Email confirmation.",
    );
  });

  it("hands over to the dialog of all limits", async () => {
    await start(withLimits());
    const p = await open();
    await reactAct(async () => fireEvent.click(p.getByRole("button", { name: "Change…" })));
    expect(useManage.getState()).toMatchObject({ popup: null, edit: { what: "limits" } });
    expect(screen.getByLabelText("Review date")).toBeTruthy();
  });
});

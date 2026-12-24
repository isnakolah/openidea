import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, Health, HealthRule } from "@/platform/ipc";
import { orders } from "../sample/board";
import { inUse } from "../sample/limits";
import { at } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { settleUnsaved } from "./closing";
import { draftsOf, dropDrafts } from "./drafts";
import { FactoryView } from "./FactoryView";
import { startWording } from "./health/ruleRows";
import { registerHealth } from "./Health";
import { hasUnsaved } from "./saving";
import { leaveEdit, useManage, useSection } from "./state";
import { registerTeam } from "./TeamPage";
import { registerLimits } from "./Usage";

const client = vi.hoisted(() => ({
  snapshot: vi.fn(),
  act: vi.fn(),
  health: vi.fn(),
  retros: vi.fn(),
  task: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
  maybeEditorService: () => undefined,
}));
const ask = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/messages", async (original) => ({
  ...(await original<typeof import("@/workbench/messages")>()),
  ask,
}));

const NOW = at("15:06");
const WORDS = "Start every report with what changes for the guest.";
const RULE = {
  id: "guest",
  source: "proposal",
  about: null,
  title: "",
  name: "Start with the guest",
  group: "report",
  text: WORDS,
  by: "You",
  atMs: NOW,
  tasks: [],
  before: { hits: 0, of: 0, ms: null },
  since: { hits: 0, of: 0, ms: null },
} as unknown as HealthRule;

let host: FactorySnapshot;
let rules: HealthRule[];
let refuses: FactoryAction["type"] | null;

const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => reactAct(async () => void fireEvent.click(button(name)));
const field = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name });
const type = (name: string | RegExp, value: string) =>
  reactAct(async () => void fireEvent.change(field(name), { target: { value } }));
const entry = (id: string) => document.querySelector<HTMLElement>(`[data-section="${id}"]`)!;
const go = (id: string) => reactAct(async () => void fireEvent.click(entry(id)));
const marked = () =>
  [...document.querySelectorAll<HTMLElement>("[data-section]")]
    .filter((b) => within(b).queryByRole("img", { name: "Unsaved changes" }))
    .map((b) => b.dataset.section);
/** Somebody else changes something. */
const meanwhile = (over: Partial<FactorySnapshot>) =>
  reactAct(async () => {
    host = { ...host, ...over, revision: host.revision + 1 };
    useFactory.setState({ factory: host });
  });
const show = () => reactAct(async () => void render(<FactoryView />));

const MEMORY = /^Limit of memory/;
const DISK = /^Limit of the disk/;
const WORDING = "Wording of the rule";

beforeEach(() => {
  leaveEdit();
  setNow(NOW);
  for (const f of [...Object.values(client), notify, ask]) f.mockReset();
  refuses = null;
  rules = [RULE];
  host = orders(inUse(tableForTwo(), false));
  client.snapshot.mockImplementation(async () => host);
  client.retros.mockResolvedValue([]);
  client.health.mockImplementation(
    async () =>
      ({
        total: {},
        parts: [],
        suggestions: [],
        putOff: [],
        repairs: [],
        proposals: [],
        rules,
        keptIn: "learned.md",
        kept: true,
      }) as unknown as Health,
  );
  client.act.mockImplementation(async (a: FactoryAction) => {
    if (a.type === refuses) throw new Error("The factory is being restored");
    if (a.type === "setTeam") host = { ...host, team: a.team };
    if (a.type === "setDelegation") host = { ...host, delegation: a.delegation };
    if (a.type === "setLimits") host = { ...host, limits: a.limits };
    if (a.type === "rewordRule") rules = rules.map((r) => ({ ...r, text: a.text }));
    host = { ...host, revision: host.revision + 1 };
    return { revision: host.revision, task: null, message: null, made: null, next: null, repeated: false };
  });
  useFactory.setState({ factory: host, details: new Map() });
  dropDrafts();
  useManage.setState({ ...useManage.getInitialState(), overlays: true }, true);
  useSection.setState({ ...useSection.getInitialState(), section: "limits" }, true);
  registerLimits();
  registerTeam();
  registerHealth();
});

describe("leaving a section", () => {
  it("keeps the limits that were typed, marks the entry, and shows them again with Save and Discard", async () => {
    await show();
    await press("Edit");
    expect(button("Cancel")).toBeInTheDocument();
    await type(MEMORY, "8");
    await go("team");
    expect(marked()).toEqual(["limits"]);
    expect(entry("limits").dataset.tooltip).toContain("Unsaved changes");
    reactAct(() => entry("limits").focus());
    await go("limits");
    expect(field(MEMORY)).toHaveValue("8");
    // Who walks through the list stays in it.
    expect(entry("limits")).toHaveFocus();
    expect(button("Discard")).toBeInTheDocument();
    await press("Save");
    const { limits } = orders(inUse(tableForTwo(), false));
    expect(acted()).toEqual([{ type: "setLimits", limits: { ...limits, memoryGb: 8 } }]);
    expect(marked()).toEqual([]);
    expect(button("Edit")).toBeInTheDocument();
  });

  it("closes fields nobody touched", async () => {
    await show();
    await press("Edit");
    await go("team");
    expect(marked()).toEqual([]);
    await go("limits");
    expect(button("Edit")).toBeInTheDocument();
  });

  it("keeps the team and what the Lead may decide", async () => {
    useSection.setState({ section: "team" });
    await show();
    await press("Edit");
    await type("Goal", "Orders by phone");
    await go("limits");
    expect(marked()).toEqual(["team"]);
    await go("team");
    expect(field("Goal")).toHaveValue("Orders by phone");
    await press("Discard");
    expect(marked()).toEqual([]);
    expect(host.delegation.goal).not.toBe("Orders by phone");
    // Even that is not without a word.
    const notice = notify.mock.lastCall![0] as { title: string; actions: { run: () => void }[] };
    expect(notice.title).toBe("Your changes are discarded.");
    await reactAct(async () => notice.actions[0]!.run());
    expect(field("Goal")).toHaveValue("Orders by phone");
  });

  it("keeps the words of a rule under Health", async () => {
    useSection.setState({ section: "health" });
    await show();
    await reactAct(async () => startWording("guest", WORDS));
    expect(field(WORDING)).toHaveFocus();
    await type(WORDING, "Begin with the guest.");
    await go("limits");
    expect(marked()).toEqual(["health"]);
    await go("health");
    expect(field(WORDING)).toHaveValue("Begin with the guest.");
    expect(button("Discard")).toBeInTheDocument();
    await press("Save");
    expect(acted()).toEqual([{ type: "rewordRule", rule: "guest", text: "Begin with the guest." }]);
    expect(marked()).toEqual([]);
  });

  it("keeps two sections at once, each project its own", async () => {
    await show();
    await press("Edit");
    await type(MEMORY, "8");
    await go("team");
    await press("Edit");
    await type("Goal", "Orders by phone");
    await go("access");
    expect(marked()).toEqual(["limits", "team"]);
    const first = host;
    await reactAct(async () => useFactory.setState({ factory: { ...host, projectId: "elsewhere" } }));
    expect(marked()).toEqual([]);
    await reactAct(async () => useFactory.setState({ factory: first }));
    expect(marked()).toEqual(["limits", "team"]);
  });
});

describe("a draft whose base changed underneath", () => {
  it("follows what it did not touch and asks about what both changed", async () => {
    await show();
    await press("Edit");
    await type(MEMORY, "8");
    await meanwhile({ limits: { ...host.limits, memoryGb: 6, diskGb: 99 } });
    expect(field(DISK)).toHaveValue("99");
    expect(field(MEMORY)).toHaveValue("8");
    const asked = screen.getByRole("group", { name: "Changed meanwhile" });
    expect(asked).toHaveTextContent("Memory is now 6.");
    expect(asked).not.toHaveTextContent("Disk");
    await press("Save");
    expect(acted()).toEqual([]);
    expect(button("Keep Mine")).toHaveFocus();
    await press("Keep Mine");
    await waitFor(() => expect(button("Save")).toHaveFocus());
    await press("Save");
    expect(host.limits).toMatchObject({ memoryGb: 8, diskGb: 99 });
  });

  it("takes the new values where that is wanted", async () => {
    await show();
    await press("Edit");
    await type(MEMORY, "8");
    await meanwhile({ limits: { ...host.limits, memoryGb: 6 } });
    await press("Take the New Values");
    expect(field(MEMORY)).toHaveValue("6");
    expect(marked()).toEqual([]);
  });

  it("does the same for the team", async () => {
    useSection.setState({ section: "team" });
    await show();
    await press("Edit");
    await type("Goal", "Orders by phone");
    await meanwhile({
      delegation: { ...host.delegation, goal: "Orders by post", leadMayAddTasks: !host.delegation.leadMayAddTasks },
      // The rows move: the Lead added a specialist.
      team: [{ ...host.team[0]!, role: "specialist" }, ...host.team],
    });
    const { leadMayAddTasks } = host.delegation;
    expect(screen.getByRole("group", { name: "Changed meanwhile" })).toHaveTextContent("Goal is now Orders by post.");
    await press("Save");
    expect(acted()).toEqual([]);
    await press("Keep Mine");
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual(["setDelegation"]);
    expect(host.delegation).toMatchObject({ goal: "Orders by phone", leadMayAddTasks });
    const notice = notify.mock.lastCall![0] as { actions: { run: () => void }[] };
    await reactAct(async () => notice.actions[0]!.run());
    expect(host.delegation).toMatchObject({ goal: "Orders by post", leadMayAddTasks });
  });

  it("does not write over other words of a rule", async () => {
    useSection.setState({ section: "health" });
    await show();
    await reactAct(async () => startWording("guest", WORDS));
    await type(WORDING, "Begin with the guest.");
    rules = [{ ...RULE, text: "Name the guest first." }];
    await meanwhile({});
    expect(screen.getByRole("group", { name: "Changed meanwhile" })).toHaveTextContent("Name the guest first.");
    await reactAct(async () => void fireEvent.keyDown(field(WORDING), { key: "Enter", metaKey: true }));
    expect(acted()).toEqual([]);
    await press("Take the New Values");
    expect(field(WORDING)).toHaveValue("Name the guest first.");
  });

  it("still shows the words when the rule is gone", async () => {
    useSection.setState({ section: "health" });
    await show();
    await reactAct(async () => startWording("guest", WORDS));
    await type(WORDING, "Begin with the guest.");
    rules = [];
    await meanwhile({});
    const lost = screen.getByRole("group", { name: "Wording of a removed rule" });
    expect(lost).toHaveTextContent("Begin with the guest.");
    await press("Discard");
    expect(hasUnsaved()).toBe(false);
  });
});

describe("closing the tab or the project", () => {
  const typed = async () => {
    await show();
    await press("Edit");
    await type(MEMORY, "8");
  };
  const settle = async (answer: string) => {
    ask.mockResolvedValue({ button: answer, checked: false });
    let closes = false;
    await reactAct(async () => void (closes = await settleUnsaved()));
    return closes;
  };

  it("asks nothing without a draft", async () => {
    expect(await settle("cancel")).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks once with the focus on Cancel, which keeps everything", async () => {
    await typed();
    expect(await settle("cancel")).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    const { buttons, focusCancel, body } = ask.mock.calls[0]![0];
    expect(focusCancel).toBe(true);
    expect(buttons.map((b: { id: string; primary?: boolean }) => [b.id, b.primary])).toEqual([
      ["discard", undefined],
      ["save", undefined],
    ]);
    expect(body).toBe("Not saved yet: Limits and use.");
    expect(field(MEMORY)).toHaveValue("8");
  });

  it("saves, or discards, and closes", async () => {
    await typed();
    expect(await settle("save")).toBe(true);
    expect(host.limits.memoryGb).toBe(8);
    await press("Edit");
    await type(MEMORY, "9");
    expect(await settle("discard")).toBe(true);
    expect(draftsOf().limits).toBeNull();
    expect(host.limits.memoryGb).toBe(8);
  });

  it("stays open at the section that can't be saved", async () => {
    await typed();
    await go("team");
    refuses = "setLimits";
    expect(await settle("save")).toBe(false);
    expect(useSection.getState().section).toBe("limits");
    expect(field(MEMORY)).toHaveValue("8");
    expect(screen.getByText("This was not saved. Your changes are still here.")).toBeInTheDocument();
  });
});

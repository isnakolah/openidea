import { act as reactAct, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import {
  IpcError,
  type FactoryAction,
  type FactoryBranches,
  type FactorySnapshot,
  type RoleSetup,
} from "@/platform/ipc";
import { at } from "../sample/people";
import { BRANCHES, byPullRequest, gameKind, KINDS, leadChange, tableForTwo, webKind } from "../sample/table";
import { offer, OLDER_ONLY } from "../sample/models";
import { setNow } from "../shared/format";
import { useModels } from "../shared/models";
import { useFactory } from "../store";
import { dropDrafts } from "./drafts";
import { idIn } from "./ModelField";
import { useManage, useSection } from "./state";
import { choicesFor, fixedCount, modelName, modelsFor, tasksOf } from "./team";
import { applied, changes, draftFrom, isBroken, leavesProject, patternsIn, readDraft, termsOf } from "./teamDraft";
import { placesOf, placesTaken } from "./limits";
import { ordersFactory } from "../sample/factory";
import { noHealth } from "../sample/health";
import { TeamPage } from "./TeamPage";

const client = vi.hoisted(() => ({
  snapshot: vi.fn(),
  task: vi.fn(),
  act: vi.fn(),
  health: vi.fn(),
  models: vi.fn(),
  kinds: vi.fn(),
  branches: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));
const ask = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/messages", async (original) => ({
  ...(await original<typeof import("@/workbench/messages")>()),
  ask,
}));

const NOW = at("10:10");
const done = { revision: 1, task: null, message: null, made: null, next: null, repeated: false };

const role = (name: RoleSetup["role"], over: Partial<RoleSetup> = {}): RoleSetup => ({
  role: name,
  count: 1,
  provider: "claude",
  model: "claude-sonnet-5-6",
  effort: "high",
  fallback: [],
  when: "When there is work",
  responsibility: "",
  tools: [],
  ...over,
});

function orders(over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const base = tableForTwo();
  return {
    ...base,
    team: [
      role("lead", { model: "claude-opus-5-6" }),
      role("builder", { count: 3, model: "claude-opus-5-6", fallback: ["claude-sonnet-5-6"] }),
      role("committer", { fallback: ["claude-haiku-5-5"] }),
      role("tester", { count: 2, effort: "xhigh", fallback: ["claude-haiku-5-5"] }),
      role("reviewer", { provider: "other", model: "north-2-large", when: "When asked" }),
    ],
    delegation: {
      ...base.delegation,
      goal: "Usable checkout and menu",
      mayChange: ["src/orders/**", "tests/**"],
      protected: ["src/payments/rules/**"],
      commit: {
        never: [".openidea/**", ".env*"],
        largerThanKb: 1024,
        group: "concern",
        message: "history",
        lastLine: "nothing",
      },
      ownFiles: "keptOut",
    },
    ...over,
  };
}

/** The factory as its host has it: it takes every step but the one that is refused. */
let host: FactorySnapshot;
let refuses: FactoryAction["type"] | null;

const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => reactAct(async () => fireEvent.click(button(name)));
const field = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
async function choose(menu: string, option: string) {
  await press(menu);
  await reactAct(async () => fireEvent.click(screen.getByRole("option", { name: option })));
}
const rowOf = (name: string) =>
  within(screen.getByRole("table", { name: "Team" }))
    .getAllByRole("row")
    .find((r) => r.querySelector("b")?.textContent === name)!;
const lastNotice = () => notify.mock.lastCall![0] as { title: string; actions?: { label: string; run: () => void }[] };

async function show(factory = orders()) {
  host = factory;
  useFactory.setState({ factory, details: new Map() });
  await reactAct(async () => void render(<TeamPage />));
}

beforeEach(() => {
  dropDrafts();
  setNow(NOW);
  for (const f of [...Object.values(client), notify, ask]) f.mockReset();
  refuses = null;
  client.snapshot.mockImplementation(async () => host);
  client.health.mockResolvedValue({ rules: [] });
  client.models.mockResolvedValue([]);
  client.kinds.mockResolvedValue(KINDS);
  client.branches.mockResolvedValue(BRANCHES);
  useModels.setState(useModels.getInitialState(), true);
  client.act.mockImplementation(async (action: FactoryAction) => {
    if (action.type === refuses) throw new Error("The factory is being restored");
    if (action.type === "setTeam") host = { ...host, team: action.team };
    if (action.type === "setDelegation") host = { ...host, delegation: action.delegation };
    if (action.type === "setLimits") host = { ...host, limits: action.limits };
    if (action.type === "setBranch") host = { ...host, delegation: { ...host.delegation, branch: action.branch } };
    if (action.type === "setKind")
      host = {
        ...host,
        kind: KINDS.find((k) => k.id === action.kind)!,
        kindFrom: { type: "person" },
        openPlayTests: 0,
      };
    return done;
  });
  useManage.setState({ ...useManage.getInitialState(), overlays: true }, true);
  useSection.setState({ ...useSection.getInitialState(), section: "team" }, true);
});

describe("the page", () => {
  it("shows each role with its model by name and what it works on", async () => {
    await show();
    expect(rowOf("Lead")).toHaveTextContent("Opus 5.6");
    expect(rowOf("Lead")).toHaveTextContent("The whole board");
    expect(rowOf("Committer")).toHaveTextContent("Every hand-over");
    expect(within(rowOf("Builder")).getByRole("button", { name: "#44" })).toBeInTheDocument();
    expect(rowOf("Tester")).toHaveTextContent("Extra high");
    expect(rowOf("Reviewer")).toHaveTextContent("north-2-large");
  });

  it("shows what the Committer keeps to only where there is one", async () => {
    const base = tableForTwo();
    const delegation = { ...base.delegation, commit: undefined };
    await show({ ...base, delegation, team: [role("lead"), role("builder"), role("tester")] });
    expect(screen.queryByRole("heading", { name: "What the Committer keeps to" })).toBeNull();
  });

  it("takes back what the Lead decided", async () => {
    const plan = { ...tableForTwo().plan, changes: [leadChange("c1", at("09:20"), "Moved #53 behind #52", "Later.")] };
    await show(orders({ plan }));
    client.act.mockImplementation(async () => {
      host = { ...host, plan: { ...plan, changes: plan.changes.map((c) => ({ ...c, undone: true })) } };
      return done;
    });
    const lately = within(screen.getByRole("list", { name: "What it decided lately" }));
    const undo = lately.getByRole("button", { name: /^Undo: Moved / });
    expect(undo).toHaveAttribute("data-tooltip", "Undo");
    expect(undo).toHaveTextContent("");
    expect(screen.queryByText(/Say so here/)).toBeNull();
    await reactAct(async () => fireEvent.click(undo));
    expect(acted()).toEqual([{ type: "undoChange", change: "c1" }]);
    expect(lately.getByText("Undone")).toBeInTheDocument();
    // The keyboard stays on the line whose button is gone.
    expect(document.activeElement).toHaveTextContent("Undone");
  });

  it("says which task a decision is about, once, and who made it", async () => {
    const { cards } = tableForTwo();
    const { id } = cards[0]!;
    const changes = [
      leadChange("c1", at("09:20"), `Set #${id} aside`, "Later.", { task: id }),
      leadChange("c2", at("09:10"), `Moved #${id} behind the others`, "", { task: id }),
      leadChange("c3", at("09:00"), `Linked ORD-733 to the branch \`late\` (its name has the key)`, "", { task: id }),
    ];
    await show(orders({ cards, plan: { ...tableForTwo().plan, changes } }));
    const [aside, moved, linked] = within(screen.getByRole("list", { name: "What it decided lately" }))
      .getAllByRole("listitem")
      .map((li) => within(li));
    const its = () => new RegExp(`^#${id}$`);
    expect(aside!.getAllByRole("button", { name: its() })).toHaveLength(1);
    expect(aside!.getByText("Set aside")).toBeInTheDocument();
    expect(moved!.getAllByText(new RegExp(`#${id}`))).toHaveLength(1);
    expect(linked!.getByRole("img", { name: "Done by the Factory" })).toBeInTheDocument();
    expect(aside!.getByRole("img", { name: "Decided by the Lead" })).toBeInTheDocument();
  });
});

describe("the workflow", () => {
  const with_ = (over: Partial<FactorySnapshot["delegation"]>) => {
    const base = orders();
    return orders({
      delegation: { ...base.delegation, branch: "main", autoLand: false, landing: { type: "merge" }, ...over },
    });
  };
  const quick = () => with_({ steps: { checks: false, commits: false, test: false } });
  const part = () => within(screen.getByRole("region", { name: "Workflow" }));
  const names = () => [...document.querySelectorAll("[data-step] b")].map((b) => b.textContent);
  const off = () => [...document.querySelectorAll("[data-off] b")].map((b) => b.textContent);
  const ALL = ["You ask", "Checks first", "Build", "Clean commits", "Test", "You look", "Whole suite", "Lands"];

  it("tells the steps of a quick task, and what that means below", async () => {
    await show(quick());
    expect(names()).toEqual(ALL);
    expect(off()).toEqual(["Checks first", "Clean commits", "Test"]);
    expect(part().queryByRole("checkbox")).toBeNull();
    expect(part().getByText("Quick")).toBeInTheDocument();
    expect(part().getByText("In main")).toBeInTheDocument();
    expect(part().getByText("1 agent for a task")).toBeInTheDocument();
    expect(rowOf("Committer")).toHaveTextContent("Full tasks");
    expect(screen.getByText("Work that is ready to land")).toBeInTheDocument();
    expect(screen.queryByText("Opening a pull request")).toBeNull();
  });

  it("has all the steps in a factory of the version before", async () => {
    await show(with_({ steps: undefined, autoLand: true }));
    expect(names()).toEqual(ALL);
    expect(off()).toEqual(["You look"]);
    expect(part().getByText("With Checks")).toBeInTheDocument();
    expect(screen.getByText("Put finished work on main once it works")).toBeInTheDocument();
  });

  it("puts a tick in the place of a face, and the menu in the place of the note of Lands", async () => {
    await show(quick());
    const cell = (id: string) => document.querySelector<HTMLElement>(`[data-step="${id}"]`)!;
    const faces = () =>
      [...document.querySelectorAll("[data-step]")].filter((li) => li.querySelector("[data-role], svg"));
    expect(faces()).toHaveLength(8);
    await press("Edit");
    expect(names()).toEqual(ALL);
    expect(off()).toEqual(["Checks first", "Clean commits", "Test"]);
    expect(part().getAllByRole("checkbox")).toHaveLength(6);
    expect(within(cell("ask")).queryByRole("checkbox")).toBeNull();
    expect(cell("build").querySelector("[data-role]")).toBeNull();
    expect(cell("ask").querySelector("[data-role]")).not.toBeNull();
    expect(within(cell("lands")).getByRole("button", { name: "Where it lands" })).toHaveTextContent("In main");
    // The whole cell presses its tick.
    await reactAct(async () => fireEvent.click(within(cell("commits")).getByText("A Committer")));
    expect(part().getByRole("checkbox", { name: "Clean commits" })).toBeChecked();
    expect(part().getByRole("radio", { name: "Quick" })).not.toBeChecked();
  });

  it("is saved with the page, and Cancel leaves it", async () => {
    await show(quick());
    await press("Edit");
    await reactAct(async () => fireEvent.click(part().getByRole("radio", { name: "With Checks" })));
    expect(part().getByText("4 agents for a task")).toBeInTheDocument();
    await press("Cancel");
    expect(acted()).toEqual([]);
    expect(off()).toHaveLength(3);

    await press("Edit");
    await reactAct(async () => fireEvent.click(part().getByRole("checkbox", { name: "Clean commits" })));
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual(["setDelegation"]);
    expect(host.delegation.steps).toEqual({ checks: false, commits: true, test: false });
  });

  it("has every step fixed on by pull request, whatever is stored", async () => {
    const steps = { checks: false, commits: true, test: false };
    await show(with_({ steps, autoLand: true, landing: { type: "pullRequest", target: null } }));
    expect(names()).toEqual([...ALL.slice(0, -1), "Pull request"]);
    expect(off()).toEqual([]);
    expect(part().getByText("To main, reviewed by people")).toBeInTheDocument();
    expect(part().getByText("4 agents for a task")).toBeInTheDocument();
    const facts = () => [...document.querySelectorAll("dt")].map((dt) => dt.textContent);
    const before = facts();
    expect(before).toContain("Into branch");
    await press("Edit");
    expect(facts()).toEqual(before);
    expect(names()).toEqual([...ALL.slice(0, -1), "Pull request"]);
    expect(part().getByRole("radio", { name: "With Checks" })).toBeChecked();
    for (const name of ["Checks first", "Clean commits", "Test", "You look"]) {
      const tick = part().getByRole("checkbox", { name });
      expect(tick).toBeChecked();
      expect(tick).toBeDisabled();
      expect(tick.closest("li")).toHaveAttribute("data-tooltip", "A pull request needs every step.");
    }
    await choose("Where it lands", "In main");
    expect(part().getByRole("checkbox", { name: "Clean commits" })).toBeEnabled();
    await press("Save");
    expect(host.delegation).toMatchObject({
      steps: { checks: true, commits: true, test: true },
      landing: { type: "merge" },
      autoLand: false,
    });
  });

  it("types the branch of a pull request", async () => {
    await show(with_({ steps: undefined }));
    await press("Edit");
    await choose("Where it lands", "Pull request to main");
    type("Into branch", "develop");
    await press("Save");
    expect(host.delegation.landing).toEqual({ type: "pullRequest", target: "develop" });
  });
});

describe("editing", () => {
  it("puts fields in place, one count is fixed, and Esc leaves everything as it was", async () => {
    await show();
    await press("Edit");
    expect(button("Model of Lead")).toHaveFocus();
    expect(button("How many: Builder")).toHaveTextContent("3");
    for (const name of ["Lead", "Committer", "Reviewer"])
      expect(screen.queryByRole("button", { name: `How many: ${name}` })).toBeNull();
    await reactAct(async () => fireEvent.keyDown(field("Goal"), { key: "Escape" }));
    expect(screen.getByText("Usable checkout and menu")).toBeInTheDocument();
    expect(ask).not.toHaveBeenCalled();
    expect(button("Edit")).toHaveFocus();
    expect(acted()).toEqual([]);
  });

  it("asks before Esc throws away what was typed", async () => {
    await show();
    await press("Edit");
    type("Goal", "Something else");
    ask.mockResolvedValueOnce({ button: "cancel", checked: false });
    await reactAct(async () => fireEvent.keyDown(field("Goal"), { key: "Escape" }));
    expect(ask.mock.lastCall![0]).toMatchObject({ title: "Discard your changes?", focusCancel: true });
    expect(field("Goal")).toHaveValue("Something else");
    ask.mockResolvedValueOnce({ button: "discard", checked: false });
    await reactAct(async () => fireEvent.keyDown(field("Goal"), { key: "Escape" }));
    expect(screen.getByText("Usable checkout and menu")).toBeInTheDocument();
    expect(lastNotice().title).toBe("Your changes are discarded.");
  });

  it.each([
    "How many: Builder",
    "Model of Lead",
    "Effort of Tester",
    "Fallback models of Tester",
    "Larger than",
    "Where it lands",
    "Review date",
    "Set All To…",
  ])("Esc on the open menu of %s closes only the menu", async (name) => {
    await show();
    await press("Edit");
    type("Goal", "Something else");
    reactAct(() => button(name).focus());
    await press(name);
    const menu = () => screen.queryByRole("listbox") ?? screen.queryByRole("menu");
    expect(menu()).not.toBeNull();
    await reactAct(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(menu()).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    expect(field("Goal")).toHaveValue("Something else");
    expect(button(name)).toHaveFocus();
  });

  it("counts who is at work as the limits do, and names what waits apart", async () => {
    host = ordersFactory(noHealth([]));
    useFactory.setState({ factory: host, details: new Map() });
    await reactAct(async () => void render(<TeamPage />));
    const row = screen.getByRole("row", { name: /^Builder/ });
    const works = within(row).getAllByRole("cell").at(-1)!;
    const waits = works.querySelector("[data-waiting]")!;
    const names = (el: Element) => el.querySelectorAll("button, a, code").length;
    const [builders] = placesOf(host);
    expect(placesTaken(host).builder).toHaveLength(builders!.used);
    expect(names(works) - names(waits)).toBe(builders!.used);
    expect(builders!.used).toBeLessThanOrEqual(builders!.most);
    expect(waits).toHaveTextContent("waiting:");
  });

  it("does not save on Enter in the search of a menu", async () => {
    await show();
    await press("Edit");
    type("Goal", "Something else");
    await press("Model of Lead");
    const find = screen.getByPlaceholderText("Find or type a model");
    await reactAct(async () => fireEvent.keyDown(find, { key: "Enter", metaKey: true }));
    expect(acted()).toEqual([]);
    expect(field("Goal")).toHaveValue("Something else");
  });

  it("takes the focus to its first field, also when the tab around it takes it afterwards", async () => {
    host = orders();
    useFactory.setState({ factory: host, details: new Map() });
    await reactAct(
      async () =>
        void render(
          <div data-editor-focus="" tabIndex={-1}>
            <TeamPage />
          </div>,
        ),
    );
    await press("Edit");
    expect(button("Model of Lead")).toHaveFocus();
    reactAct(() => document.querySelector<HTMLElement>("[data-editor-focus]")!.focus());
    expect(button("Model of Lead")).toHaveFocus();
  });

  it("says in both states what a change means for work that runs, apart from the buttons", async () => {
    await show();
    const said = () => screen.getByText("Work that runs finishes on the model it started with");
    const buttons = () => button("Check Which Models Your Account Has").parentElement!;
    expect(buttons()).not.toContainElement(said());
    await press("Edit");
    expect(buttons()).toContainElement(button("Save"));
    expect(buttons()).not.toContainElement(said());
  });

  it("tells what its icons do on the focus of the keyboard too", async () => {
    await show();
    for (const name of ["Show Who Is at Work", "Check Which Models Your Account Has"])
      expect(button(name)).toHaveAttribute("data-tooltip-focus");
    await press("Edit");
    expect(button("Set All To…")).toHaveAttribute("data-tooltip-focus");
  });

  it("sends only what changed, over what the factory has by then, and takes it back", async () => {
    await show();
    await press("Edit");
    await choose("Effort of Builder", "Medium");
    // The Lead changes another role meanwhile.
    host = { ...host, team: host.team.map((r) => (r.role === "tester" ? { ...r, effort: "low" } : r)) };
    await reactAct(async () => useFactory.setState({ factory: host }));
    await reactAct(async () => fireEvent.keyDown(field("Goal"), { key: "Enter", metaKey: true }));
    expect(acted().map((a) => a.type)).toEqual(["setTeam"]);
    expect(host.team.map((r) => r.effort)).toEqual(["high", "medium", "high", "low", "high"]);
    expect(button("Edit")).toBeInTheDocument();
    expect(lastNotice().title).toBe("Saved. Work that runs finishes on the model it started with.");
    await reactAct(async () => lastNotice().actions![0]!.run());
    expect(host.team.map((r) => r.effort)).toEqual(["high", "high", "high", "low", "high"]);
  });

  it("offers the Committer no effort, and only models of Claude", async () => {
    await show();
    expect(rowOf("Committer")).toHaveTextContent("By the model");
    await press("Edit");
    expect(button("Effort of Builder")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Effort of Committer" })).toBeNull();
    expect(rowOf("Committer")).toHaveTextContent("By the model");
    expect(choicesFor(orders().team, { role: "committer", provider: "other" })).not.toContain("north-2-large");
  });

  it("keeps the focus on Save when the factory refuses, and Escape still leaves", async () => {
    refuses = "setTeam";
    await show();
    await press("Edit");
    await choose("Effort of Builder", "Medium");
    reactAct(() => button("Save").focus());
    await press("Save");
    expect(screen.getByRole("alert")).toHaveTextContent("The change of the team is not saved.");
    expect(button("Save")).toHaveFocus();
    expect(button("Save")).toBeEnabled();
    ask.mockResolvedValueOnce({ button: "discard", checked: false });
    await reactAct(async () => fireEvent.keyDown(button("Save"), { key: "Escape" }));
    expect(button("Edit")).toHaveFocus();
  });

  it("writes how many work at once where the engine reads it", async () => {
    await show();
    await press("Edit");
    await choose("How many: Builder", "2");
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual(["setTeam", "setLimits"]);
    expect(host.team[1]!.count).toBe(2);
    expect(host.limits.builders).toBe(2);
  });

  it("says what was saved when the rest is refused, and keeps the fields", async () => {
    refuses = "setDelegation";
    await show();
    await press("Edit");
    await choose("Effort of Builder", "Medium");
    type("Goal", "Orders by phone");
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual(["setTeam", "setDelegation"]);
    const said = screen.getByRole("alert");
    expect(said).toHaveTextContent("The team is saved.");
    expect(said).toHaveTextContent("The factory is being restored.");
    expect(field("Goal")).toHaveValue("Orders by phone");
    expect(notify).not.toHaveBeenCalled();

    refuses = null;
    client.act.mockClear();
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual(["setDelegation"]);
    await reactAct(async () => lastNotice().actions![0]!.run());
    expect(host.delegation.goal).toBe("Usable checkout and menu");
    expect(host.team[1]!.effort).toBe("high");
  });

  it("keeps a model and an effort its menus do not know", async () => {
    await show();
    await press("Edit");
    expect(button("Model of Reviewer")).toHaveTextContent("north-2-large");
    expect(button("Effort of Tester")).toHaveTextContent("Extra high");
    await choose("Effort of Reviewer", "Low");
    await press("Save");
    expect(host.team[4]).toMatchObject({ provider: "other", model: "north-2-large", effort: "low" });
    expect(host.team[3]).toMatchObject({ effort: "xhigh" });
  });

  it("names a pattern that leaves the project and goes back to its field", async () => {
    await show();
    await press("Edit");
    type("Never goes in", ".env*, ../secrets/**");
    await press("Save");
    expect(acted()).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent("../secrets/**");
    expect(field("Never goes in")).toHaveFocus();
    type("Never goes in", ".env*, *.pem");
    await press("Save");
    expect(host.delegation.commit).toMatchObject({ never: [".env*", "*.pem"], group: "concern" });
  });

  it("saves the rules of the Committer", async () => {
    await show();
    await press("Edit");
    await choose("Larger than", "5 MB");
    await choose("Last line", "Signed-off-by");
    await choose("The factory's own files", "In the history with each version");
    await press("Save");
    expect(host.delegation).toMatchObject({
      commit: { largerThanKb: 5120, lastLine: "signedOff", never: [".openidea/**", ".env*"] },
      ownFiles: "inHistory",
    });
  });
});

describe("the kind of software", () => {
  const FILE = "fixtures/godot-csharp/project.godot";
  const game = (over: Partial<FactorySnapshot> = {}) =>
    orders({ kind: gameKind, kindFrom: { type: "file", path: FILE }, openPlayTests: 2, ...over });
  const part = () => screen.getByRole("region", { name: "What you delegated to the Lead" });
  const refuseKind = (why: "merging" | "playTest" | "check", task: number) => {
    const takes = client.act.getMockImplementation()!;
    client.act.mockImplementation(async (action: FactoryAction) => {
      if (action.type !== "setKind") return takes(action);
      throw new IpcError({ kind: "unavailable", message: "No", data: { type: "kindRefused", why, task } });
    });
  };

  it("stands first in one line, with the file it was read from", async () => {
    await show(game());
    expect(part().querySelector("dt")).toHaveTextContent("Kind");
    expect(part().querySelector("dd")).toHaveTextContent(`Gameread as Game from ${FILE}`);
    expect(client.kinds).not.toHaveBeenCalled();
  });

  it("says when a person chose it, and nothing in a factory from before", async () => {
    await show(game({ kindFrom: { type: "person" } }));
    expect(part().querySelector("dd")).toHaveTextContent("you chose it");
    await reactAct(async () => useFactory.setState({ factory: game({ kindFrom: undefined }) }));
    expect(part().querySelector("dd")!.textContent).toBe("Game");
  });

  it("says what Save will do, and counts play tests only where some are open", async () => {
    await show(game());
    await press("Edit");
    expect(within(part()).queryByRole("status")).toBeNull();
    await choose("Kind", "Web app");
    expect(within(part()).getByRole("status")).toHaveTextContent(
      "When you save: members get the rules of a web app at their next turn. 2 play tests still open are asked for again. Finished work and its proofs stay.",
    );
    expect(acted()).toEqual([]);
    await reactAct(async () => useFactory.setState({ factory: game({ openPlayTests: 1 }) }));
    expect(within(part()).getByRole("status")).toHaveTextContent("1 play test still open is asked for again.");
    await reactAct(async () => useFactory.setState({ factory: game({ openPlayTests: undefined }) }));
    expect(within(part()).getByRole("status")).toHaveTextContent(
      "at their next turn. Finished work and its proofs stay.",
    );
    await choose("Kind", "Game");
    expect(within(part()).queryByRole("status")).toBeNull();
  });

  it("offers the kinds of the project by their own names", async () => {
    client.kinds.mockResolvedValue([...KINDS, { ...webKind, id: "firmware", title: "Firmware" }]);
    await show(game());
    await press("Edit");
    await choose("Kind", "Firmware");
    expect(within(part()).getByRole("status")).toHaveTextContent("members get the rules of “Firmware” at their next");
  });

  it("is saved after the rest, and Undo takes it back", async () => {
    await show(game());
    await press("Edit");
    await choose("Kind", "Service");
    type("Goal", "Orders by phone");
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual(["setDelegation", "setKind"]);
    expect(part().querySelector("dd")).toHaveTextContent("Serviceyou chose it");
    await reactAct(async () => lastNotice().actions![0]!.run());
    expect(acted().at(-1)).toEqual({ type: "setKind", kind: "game" });
    expect(host.delegation.goal).toBe("Usable checkout and menu");
  });

  it.each([
    ["merging", 43, "#43 is being merged right now."],
    ["playTest", 49, "A play test of #49 is running."],
    ["check", 49, "A check of #49 is running."],
  ] as const)("says why it is not saved (%s), saves the rest and keeps the choice", async (why, task, said) => {
    refuseKind(why, task);
    await show(game());
    await press("Edit");
    await choose("Kind", "Web app");
    await choose("Effort of Builder", "Medium");
    await press("Save");
    expect(screen.getByRole("alert")).toHaveTextContent(
      `The team is saved. The kind is not saved. ${said} Try again when it is done. Your changes are still here.`,
    );
    expect(host.team[1]!.effort).toBe("medium");
    expect(button("Kind")).toHaveTextContent("Web app");
    expect(notify).not.toHaveBeenCalled();
  });

  it("asks when somebody else corrected it meanwhile", async () => {
    await show(game());
    await press("Edit");
    await choose("Kind", "Web app");
    const service = KINDS.find((k) => k.id === "service")!;
    await reactAct(async () => useFactory.setState({ factory: game({ kind: service }) }));
    expect(screen.getByText(/: Kind is now Service\.$/)).toBeInTheDocument();
  });

  it("speaks Chinese", async () => {
    await setLocale("zh");
    try {
      await show(game());
      expect(screen.getByText("类型").closest("div")).toHaveTextContent(`游戏识别为游戏，依据 ${FILE}`);
    } finally {
      await setLocale("en");
    }
  });
});

describe("the branch it works from", () => {
  const part = () => screen.getByRole("region", { name: "What you delegated to the Lead" });
  const combo = () => within(part()).getByRole<HTMLInputElement>("combobox", { name: "Works from" });
  const name = (value: string) => fireEvent.change(combo(), { target: { value } });
  const said = () => within(part()).queryByRole("status")?.textContent ?? null;
  const row = () => within(part()).getByText("Works from").closest("div")!;
  const found = (over: Partial<FactoryBranches>) => client.branches.mockResolvedValue({ ...BRANCHES, ...over });

  it("stands in one line under the kind", async () => {
    await show();
    expect(part().querySelectorAll("dt")[1]).toHaveTextContent("Works from");
    expect(row()).toHaveTextContent("Works frommainwork starts there and lands there");
    expect(client.branches).not.toHaveBeenCalled();
  });

  it("offers the main branch, the one that is checked out, then the others, each once", async () => {
    found({ others: ["main", "release/2.4", "next"] });
    await show();
    await press("Edit");
    fireEvent.click(within(part()).getByRole("button", { name: "Show list" }));
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["mainthe main branch", "nextyou are on it", "release/2.4"]);
    await reactAct(async () => fireEvent.click(screen.getByRole("option", { name: /^next/ })));
    expect(combo().value).toBe("next");
    expect(screen.getByText("Put finished work on next once it works")).toBeInTheDocument();
  });

  const NEW = "New work starts from next and lands there.";
  it.each([
    [[], [], NEW],
    [[50], [], `${NEW} 1 task with nothing of its own starts over from it.`],
    [[], [43], `${NEW} 1 task under way finishes on main.`],
    [
      [50, 51],
      [43, 44],
      `${NEW} 2 tasks with nothing of their own start over from it. 2 tasks under way finish on main.`,
    ],
  ])("says what Save will do (%j, %j)", async (untouched, underWay, text) => {
    found({ untouched, underWay });
    await show();
    await press("Edit");
    expect(said()).toBeNull();
    name("next");
    expect(said()).toBe(text);
    name("main");
    expect(said()).toBeNull();
  });

  it("promises nothing for pull requests, which start where the workflow says", async () => {
    await show(orders({ delegation: byPullRequest(tableForTwo()) }));
    expect(row()).not.toHaveTextContent("lands there");
    await press("Edit");
    name("next");
    expect(said()).toBe("Work for a pull request still starts from the branch the project's workflow names.");
  });

  it("is saved last with Enter, and Undo takes it back", async () => {
    await show();
    await press("Edit");
    name(" next ");
    type("Goal", "Orders by phone");
    await reactAct(async () => void fireEvent.keyDown(combo(), { key: "Enter" }));
    expect(acted().map((a) => a.type)).toEqual(["setDelegation", "setBranch"]);
    expect(acted()[1]).toEqual({ type: "setBranch", branch: "next" });
    expect(row()).toHaveTextContent("Works fromnext");
    await reactAct(async () => lastNotice().actions![0]!.run());
    expect(acted().at(-1)).toEqual({ type: "setBranch", branch: "main" });
  });

  it.each([
    [new Error("The branch nowhere does not exist"), "The branch nowhere does not exist."],
    [
      new IpcError({ kind: "unavailable", message: "No", data: { type: "kindRefused", why: "merging", task: 43 } }),
      "#43 is being merged right now. Try again when it is done.",
    ],
  ])("says why it is not saved, saves the rest and keeps the name", async (error, why) => {
    const takes = client.act.getMockImplementation()!;
    client.act.mockImplementation(async (action: FactoryAction) => {
      if (action.type === "setBranch") throw error;
      return takes(action);
    });
    await show();
    await press("Edit");
    name("nowhere");
    await choose("Kind", "Service");
    await press("Save");
    expect(screen.getByRole("alert")).toHaveTextContent(
      `The kind is saved. The branch is not saved. ${why} Your changes are still here.`,
    );
    expect(host.kind.id).toBe("service");
    expect(combo().value).toBe("nowhere");
  });

  it("wants a name", async () => {
    await show();
    await press("Edit");
    name(" ");
    expect(within(part()).getByRole("alert")).toHaveTextContent("Name a branch");
    await press("Save");
    expect(acted()).toEqual([]);
  });

  it("asks when somebody else changed it meanwhile", async () => {
    await show();
    await press("Edit");
    name("next");
    const { delegation } = orders();
    const theirs = orders({ delegation: { ...delegation, branch: "release/2.4" } });
    await reactAct(async () => useFactory.setState({ factory: theirs }));
    expect(screen.getByText(/: Works from is now release\/2\.4\.$/)).toBeInTheDocument();
  });

  it("speaks Chinese", async () => {
    await setLocale("zh");
    try {
      await show();
      expect(screen.getByText("工作分支").closest("div")).toHaveTextContent("main工作从这里开始，也合并到这里");
      const takes = client.act.getMockImplementation()!;
      client.act.mockImplementation(async (action: FactoryAction) => {
        if (action.type === "setBranch") throw new Error("The branch nowhere does not exist");
        return takes(action);
      });
      await press("编辑");
      fireEvent.change(screen.getByRole("combobox", { name: "工作分支" }), { target: { value: "nowhere" } });
      await press("保存");
      expect(screen.getByRole("alert")).toHaveTextContent("分支 nowhere 不存在。 你的更改仍在这里。");
    } finally {
      await setLocale("en");
    }
  });
});

describe("what is read", () => {
  const base = termsOf(orders());
  const read = (over: Partial<ReturnType<typeof draftFrom>>) =>
    readDraft({ ...draftFrom(base), ...over }, base, NOW, orders().host);

  it("reads back what it was given", () => {
    expect(read({}).terms).toEqual(base);
  });

  it("splits patterns at commas and lines, but not inside braces", () => {
    expect(patternsIn("src/**, tests/*.{ts,tsx}\n docs/** ,, src/**")).toEqual([
      "src/**",
      "tests/*.{ts,tsx}",
      "docs/**",
    ]);
  });

  it.each([
    ["/etc/**", true],
    ["~/keys", true],
    ["C:\\keys", true],
    ["src/../../x", true],
    ["src/a..b/**", false],
    [".env*", false],
  ])("%s leaves the project: %s", (pattern, leaves) => {
    expect(leavesProject(pattern)).toBe(leaves);
  });

  it.each([
    ["[abc", true],
    ["src/{a,b", true],
    ["src/a}", true],
    ["[]", true],
    ["src/[!a", true],
    ["src/[ab]/**", false],
    ["*.{ts,tsx}", false],
    ["[]a]", false],
    ["\\[abc", false],
    ["a]b", false],
  ])("sees whether %s is a whole pattern", (pattern, broken) => {
    expect(isBroken(pattern)).toBe(broken);
  });

  it("names a pattern that is not closed, and one that leaves out every file", () => {
    const { lists } = draftFrom(base);
    const never = (text: string) => read({ lists: { ...lists, never: text } }).errors.never;
    expect(never("[abc, *.pem")).toBe("A bracket is not closed: [abc");
    expect(never("**, *.pem")).toBe("** is every file, so nothing could be committed");
    expect(never("tmp/**, *.pem")).toBeUndefined();
    // The team may change all of a small project.
    expect(read({ lists: { ...lists, mayChange: "**" } }).errors.mayChange).toBeUndefined();
    expect(read({ lists: { ...lists, mayChange: "src/{a,b" } }).errors.mayChange).toContain("src/{a,b");
  });

  it("refuses an empty goal, a protected folder to change and a day that is over", () => {
    expect(read({ goal: " " }).errors).toHaveProperty("goal");
    const { lists } = draftFrom(base);
    expect(read({ lists: { ...lists, mayChange: "src/payments/rules/**" } }).errors).toHaveProperty("mayChange");
    expect(read({ review: "2026-12-01" }).errors).toHaveProperty("review");
    expect(read({ review: "" }).terms!.limits.reviewMs).toBeNull();
  });

  it("leaves alone what somebody else changed", () => {
    const to = { ...base, delegation: { ...base.delegation, goal: "New" } };
    const now = { ...base, delegation: { ...base.delegation, autoLand: false } };
    expect(applied(changes(base, to), now).delegation).toMatchObject({ goal: "New", autoLand: false });
  });
});

describe("the models of the account", () => {
  const options = () => screen.getAllByRole("option").map((o) => o.textContent);

  it("come first in the menu; one that is not there stays and is marked", async () => {
    client.models.mockResolvedValue([offer(OLDER_ONLY)]);
    await show();
    expect(rowOf("Lead")).toHaveTextContent("Not available for your account");
    expect(rowOf("Reviewer")).not.toHaveTextContent("Not available for your account");
    await press("Edit");
    expect(button("Model of Lead")).toHaveAccessibleDescription("Not available for your account");
    await press("Model of Lead");
    const [none, first, ...rest] = options();
    expect([none, first]).toEqual(["Chosen by the Lead", "Opus 5.5"]);
    expect(rest.at(-1)).toBe("Other…");
    expect(rest.find((o) => o!.startsWith("Opus 5.6"))).toContain("Not available for your account");
    expect(host.team[0]!.model).toBe("claude-opus-5-6");
  });

  it("are the known ones while nobody could be asked, with one line that asks again", async () => {
    client.models.mockRejectedValue(new Error("offline"));
    await show();
    expect(screen.getAllByText("Couldn't check which models your account has.")).toHaveLength(1);
    expect(screen.queryByText("offline")).toBeNull();
    await press("Edit");
    await press("Model of Builder");
    expect(options()).toEqual(expect.arrayContaining(["Opus 5.5", "Fable 5.2"]));
    await reactAct(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    client.models.mockResolvedValue([offer(OLDER_ONLY)]);
    await press("Try Again");
    expect(client.models).toHaveBeenLastCalledWith(true);
    expect(screen.queryByText("Couldn't check which models your account has.")).toBeNull();
  });

  it("take any other by its id: Enter keeps it, Esc goes back to what was there", async () => {
    await show();
    await press("Edit");
    await choose("Model of Lead", "Other…");
    expect(field("Model of Lead")).toHaveFocus();
    type("Model of Lead", "claude opus");
    await reactAct(async () => fireEvent.keyDown(field("Model of Lead"), { key: "Enter" }));
    expect(field("Model of Lead")).toBeInvalid();
    await reactAct(async () => fireEvent.keyDown(field("Model of Lead"), { key: "Escape" }));
    expect(button("Model of Lead")).toHaveTextContent("Opus 5.6");
    expect(button("Model of Lead")).toHaveFocus();

    await choose("Model of Lead", "Other…");
    type("Model of Lead", "  house-model-1 ");
    await reactAct(async () => fireEvent.keyDown(field("Model of Lead"), { key: "Enter" }));
    expect(button("Model of Lead")).toHaveTextContent("house-model-1");
    expect(acted()).toEqual([]);
    await press("Save");
    expect(host.team[0]!.model).toBe("house-model-1");
  });

  it("are given to every role on Claude at once, and saved once", async () => {
    client.models.mockResolvedValue([offer(OLDER_ONLY)]);
    await show();
    await press("Edit");
    await press("Set All To…");
    await reactAct(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Opus 5.5" })));
    expect(acted()).toEqual([]);
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual(["setTeam"]);
    expect(host.team.map((r) => r.model)).toEqual([...Array(4).fill("claude-opus-5-5"), "north-2-large"]);
  });

  it("are ids without spaces, of 80 characters at most", () => {
    expect(idIn(" a-1 ")).toBe("a-1");
    expect(idIn("a".repeat(81))).toBeNull();
  });
});

describe("the roles", () => {
  it("names models and offers each once", () => {
    expect(modelName("claude-opus-5-6")).toBe("Opus 5.6");
    expect(modelName("claude-haiku-5-5-20260301")).toBe("Haiku 5.5");
    expect(modelName("north-2-large")).toBe("north-2-large");
    const models = modelsFor([role("lead", { model: "Opus 5.6" })], "claude");
    expect(models.map(modelName).sort()).toEqual(["Fable 5.2", "Haiku 5.5", "Opus 5.5", "Opus 5.6", "Sonnet 5.6"]);
    expect(models).toContain("Opus 5.6");
    expect(modelsFor(orders().team, "other")).toEqual(["north-2-large"]);
  });

  it("lets a team with more Reviewers change their number", () => {
    expect(fixedCount({ role: "reviewer", count: 1 })).toBe(true);
    expect(fixedCount({ role: "reviewer", count: 2 })).toBe(false);
    expect(fixedCount({ role: "committer", count: 1 })).toBe(true);
  });

  it("finds the task of a Committer on the card", () => {
    const { cards, members } = tableForTwo();
    const committer = { ...members[0]!, name: "Committer", role: "committer" as const, task: null };
    const sorted = cards.map((c) => (c.id === 44 ? { ...c, people: [...c.people, "Committer"] } : c));
    expect(tasksOf({ cards: sorted, members: [...members, committer] }, "committer")).toEqual([44]);
  });
});

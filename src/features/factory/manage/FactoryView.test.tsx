import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import type { FactorySnapshot } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { AgentsBarProvider } from "@/workbench/AgentsBar";
import { setView, viewOf } from "../board/view";
import { openWorkView, registerWorkView } from "../board/workViews";
import { workScenes } from "../sample/board";
import { offer, OLDER_ONLY } from "../sample/models";
import { useModels } from "../shared/models";
import { useFactory } from "../store";
import { dropDrafts } from "./drafts";
import { FactoryView, registerSection, SectionFoot } from "./FactoryView";
import { ManageTab } from "./ManageTab";
import { GridTable, PageHead } from "./parts";
import { titleOfSection } from "./sections";
import { registerTeam } from "./TeamPage";
import {
  editInDialog,
  editNow,
  keepSection,
  leaveEdit,
  MANAGE_TAB,
  openSection,
  SECTIONS,
  sectionOf,
  showSection,
  useManage,
  useSection,
} from "./state";

const editor = vi.hoisted(() => ({ openInput: vi.fn(async () => {}), closeInput: vi.fn(async () => true) }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  maybeEditorService: () => editor,
  pickAgent: () => {},
}));

const factory: FactorySnapshot = { ...workScenes.LightBoard!().factory!, unassigned: [] };
const other: FactorySnapshot = { ...factory, projectId: "another-project" };

const list = () => within(screen.getByRole("navigation", { name: "Factory sections" }));
const buttons = () => list().getAllByRole("button");
const shown = () => buttons().find((b) => b.getAttribute("aria-current") === "page")!.dataset.section;
const at = () => (document.activeElement as HTMLElement).dataset.section;
const button = (id: string) => buttons().find((b) => b.dataset.section === id)!;
const press = (key: string, more = {}) => fireEvent.keyDown(document.activeElement!, { key, ...more });

let off: (() => void)[] = [];
const wide = (width: number) => vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
beforeEach(() => {
  dropDrafts();
  localStorage.clear();
  wide(1000);
  editor.openInput.mockClear();
  editor.closeInput.mockClear();
  useFactory.setState({ factory });
  setView(factory.projectId, { view: "board", section: "health" });
  setView(other.projectId, { view: "board", section: "health" });
  useSection.setState(useSection.getInitialState(), true);
  useManage.setState(useManage.getInitialState(), true);
  for (const id of SECTIONS) registerSection(id, { render: () => <PageHead title={titleOfSection(id)} /> });
  off = [
    keepSection(),
    registerWorkView({ id: "health", named: () => showSection("health"), render: () => <FactoryView /> }),
  ];
});
afterEach(() => {
  cleanup();
  off.forEach((dispose) => dispose());
  vi.restoreAllMocks();
});

describe("the list of sections", () => {
  it("opens on Health and has one tab stop", () => {
    render(<FactoryView />);
    expect(buttons().map((b) => b.textContent)).toEqual([
      "Health",
      "Limits and use",
      "Team and delegation",
      "Repositories",
      "Access given",
      "Your edits",
      "Versions",
      "Skills",
      "Sources",
    ]);
    expect(screen.getByRole("heading", { level: 1, name: "Health" })).toBeVisible();
    expect(buttons().filter((b) => b.tabIndex === 0)).toEqual([button("health")]);
  });

  it("moves and opens with the arrows, Home and End, and stops at both ends", () => {
    render(<FactoryView />);
    button("health").focus();
    press("ArrowUp");
    expect(at()).toBe("health");
    for (const id of SECTIONS.slice(1)) {
      press("ArrowDown");
      expect([at(), shown()]).toEqual([id, id]);
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(titleOfSection(id));
    }
    press("ArrowDown");
    expect(at()).toBe("sources");
    press("Home");
    expect([at(), shown()]).toEqual(["health", "health"]);
    press("End");
    press("ArrowUp");
    expect([at(), shown()]).toEqual(["skills", "skills"]);
    press("ArrowUp", { metaKey: true });
    expect(shown()).toBe("skills");
    // The tab is not opened again, which would take the focus out of the list.
    expect(editor.openInput).not.toHaveBeenCalled();
  });

  it("shows a number and the words of a section", () => {
    registerSection("limits", {
      render: () => null,
      count: () => ({ n: 1, tone: "warning" }),
      tip: () => "Memory is at its limit, 2 starts wait",
    });
    registerSection("versions", { render: () => null, count: () => ({ n: 0, tone: "info" }) });
    const edit = { id: "one" } as unknown as FactorySnapshot["unassigned"][number];
    useFactory.setState({ factory: { ...factory, unassigned: [edit] } });
    render(<FactoryView />);
    expect(button("limits")).toHaveTextContent("Limits and use1");
    expect(button("limits")).toHaveAttribute("data-tooltip", "Memory is at its limit, 2 starts wait");
    expect(button("limits")).toHaveAttribute("aria-description", "Memory is at its limit, 2 starts wait");
    expect(button("versions")).toHaveTextContent(/^Versions$/);
    expect(button("versions")).toHaveAttribute("data-tooltip", "Versions");
    expect(button("versions")).not.toHaveAttribute("aria-description");
    expect(button("edits")).toHaveAttribute("aria-description", "1 edit of yours the team has not taken up yet");
  });

  it("names the icons of the rail in their tooltips", () => {
    wide(700);
    registerSection("limits", { render: () => null, tip: () => "Memory at 73%, $25.50 spent today" });
    render(<FactoryView />);
    expect(button("limits")).toHaveAttribute("data-tooltip", "Limits and use\nMemory at 73%, $25.50 spent today");
    expect(button("skills")).toHaveAttribute("data-tooltip", "Skills");
    expect(button("limits")).toHaveAccessibleName("Limits and use");
  });
});

describe("where it opens", () => {
  it("comes back to the section it was left at, in each project", () => {
    showSection("team");
    act(() => useFactory.setState({ factory: other }));
    expect(useSection.getState().section).toBe("health");
    showSection("skills");
    act(() => useFactory.setState({ factory }));
    expect(useSection.getState().section).toBe("team");
    expect(JSON.parse(localStorage.getItem(`openidea.factory.board.${other.projectId}`)!)).toMatchObject({
      section: "skills",
    });
  });

  it("lands on Health when it is asked for Health", async () => {
    showSection("sources");
    await openWorkView("health");
    expect(useSection.getState().section).toBe("health");
    expect(viewOf(factory.projectId)).toMatchObject({ view: "health", section: "health" });
  });

  it("opens a section with the part that was asked for", async () => {
    await openSection("versions", "workspace", 42);
    expect(useSection.getState()).toMatchObject({ section: "versions", part: "workspace", of: 42 });
    expect(viewOf(factory.projectId)).toMatchObject({ view: "health", section: "versions" });
    expect(editor.openInput).toHaveBeenCalledOnce();
  });

  it("knows every older name", () => {
    expect(sectionOf({ section: "usage" })).toBe("limits");
    expect(sectionOf({ section: "retro" })).toBe("health");
    expect(sectionOf("usage")).toBe("limits");
    for (const id of SECTIONS) expect(sectionOf({ section: id })).toBe(id);
    for (const unknown of [undefined, null, {}, { section: "nowhere" }, { section: "constructor" }, 7])
      expect(sectionOf(unknown)).toBe("health");
  });

  it.each([
    ["usage", "limits", null],
    ["retro", "health", "retro"],
    ["skills", "skills", null],
    [undefined, "health", null],
  ])("goes on from a kept tab of %s and closes it", async (kept, section, part) => {
    render(<ManageTab input={{ kind: MANAGE_TAB, key: MANAGE_TAB, data: { section: kept } }} />);
    await waitFor(() => expect(editor.closeInput).toHaveBeenCalledWith(MANAGE_TAB));
    expect(useSection.getState()).toMatchObject({ section, part });
    expect(viewOf(factory.projectId).view).toBe("health");
  });

  it("keeps the tab until the factory is read", async () => {
    useFactory.setState({ factory: undefined });
    render(<ManageTab input={{ kind: MANAGE_TAB, key: MANAGE_TAB, data: { section: "team" } }} />);
    expect(screen.getByText("Reading the factory…")).toBeVisible();
    expect(editor.closeInput).not.toHaveBeenCalled();
    act(() => useFactory.setState({ factory }));
    await waitFor(() => expect(editor.closeInput).toHaveBeenCalledOnce());
    expect(useSection.getState().section).toBe("team");
  });
});

describe("a kept tab in a project without a factory", () => {
  const { project } = useProject.getState();
  afterEach(() => useProject.setState({ project }));

  it.each([
    ["orders", "Make orders a Factory"],
    ["", "Make This Project a Factory"],
  ])("offers what the command is called (%s)", async (name, title) => {
    const run = vi.fn();
    off.push(registerAction({ id: "factory.setup.enable", title: "Make This Project a Factory", run }));
    useProject.setState({ project: name ? ({ name } as ReturnType<typeof useProject.getState>["project"]) : null });
    useFactory.setState({ factory: null });
    render(<ManageTab input={{ kind: MANAGE_TAB, key: MANAGE_TAB, data: { section: "team" } }} />);
    fireEvent.click(screen.getByRole("button", { name: title }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(editor.closeInput).not.toHaveBeenCalled();
  });
});

describe("editing what is in use", () => {
  it("opens the section with its fields; ones nobody touched close with the section", () => {
    useManage.setState({ overlays: true });
    editNow("delegation");
    expect(useSection.getState()).toMatchObject({ section: "team", editing: "team" });
    showSection("team");
    expect(useSection.getState().editing).toBe("team");
    showSection("health");
    expect(useSection.getState().editing).toBeNull();
    editNow("limits");
    expect(useSection.getState()).toMatchObject({ section: "limits", editing: "limits" });
    leaveEdit();
    expect(useSection.getState().editing).toBeNull();
    expect(useManage.getState().edit).toBeNull();
  });

  it("opens no fields where nothing can be changed", () => {
    useManage.setState({ overlays: true });
    useFactory.setState({ factory: { ...factory, external: "inspect" } });
    editNow("limits");
    expect(useSection.getState()).toMatchObject({ section: "limits", editing: null });
  });

  it("has a dialog in Settings", () => {
    editNow("team");
    expect(useManage.getState().edit?.what).toBe("team");
    useManage.setState({ overlays: true });
    editInDialog("limits");
    expect(useManage.getState().edit?.what).toBe("limits");
    expect(useSection.getState().editing).toBeNull();
  });
});

describe("the page", () => {
  it("puts the search of the history into the row of the views", () => {
    const row = document.body.appendChild(document.createElement("div"));
    render(
      <AgentsBarProvider value={row}>
        <FactoryView />
      </AgentsBarProvider>,
    );
    fireEvent.click(within(row).getByRole("button", { name: "Search the History" }));
    expect(useManage.getState().popup).toBe("memory");
    cleanup();
    row.remove();
  });

  it("keeps the foot of a section out of what scrolls", () => {
    registerSection("health", {
      render: () => (
        <>
          <p>Page</p>
          <SectionFoot>
            <p>Foot</p>
          </SectionFoot>
        </>
      ),
    });
    render(<FactoryView />);
    expect(screen.getByText("Page").parentElement).not.toContainElement(screen.getByText("Foot"));
    fireEvent.click(button("team"));
    expect(screen.queryByText("Foot")).toBeNull();
  });

  it("draws a table that is one for screen readers", () => {
    render(
      <GridTable
        label="Versions"
        columns="1fr 80px"
        head={[
          "Task",
          <span key="n" data-end="">
            Version
          </span>,
        ]}
      >
        <div role="row">
          <span role="cell">Book a table</span>
          <span role="cell" data-end="">
            6
          </span>
        </div>
      </GridTable>,
    );
    const table = within(screen.getByRole("table", { name: "Versions" }));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Task", "Version"]);
    expect(table.getAllByRole("cell").map((c) => c.textContent)).toEqual(["Book a table", "6"]);
  });
});

it("marks the team's entry when the account does not have a model of it", async () => {
  registerTeam();
  const team = factory.team.map((r) => ({ ...r, model: "claude-opus-5-5" }));
  team[0] = { ...team[0]!, model: "claude-opus-5-6" };
  useModels.setState({ offers: [offer(OLDER_ONLY)], asking: false, failed: false });
  useFactory.setState({ factory: { ...factory, team, modelTrouble: [] } });
  await act(async () => void render(<FactoryView />));
  // The page asks for itself; what is known counts until then.
  act(() => useModels.setState({ offers: [offer(OLDER_ONLY)], asking: false, failed: false }));
  expect(button("team")).toHaveTextContent("1");
  expect(button("team")).toHaveAccessibleDescription("Lead: Opus 5.6 is not available for your account.");
});

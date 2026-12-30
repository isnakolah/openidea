import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundTask, Setup, SetupFacts, SetupLook, StartUndo, TriedCommand } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { ContextMenuHost } from "@/ui";
import {
  provideEditorService,
  provideNotificationService,
  provideToolWindowService,
  type EditorService,
} from "@/workbench/contributions";
import { useManage } from "../../manage/state";
import { historyRead } from "../../sample/setup";
import { tableForTwo } from "../../sample/table";
import { useFactory } from "../../store";
import { SetupStatus } from "../SetupStatus";
import { useSetup, type SetupPhase } from "../store";
import { begin, hasBegun } from "./begun";
import { factGroups, leftFolders } from "./factList";
import { nameOfPath } from "./names";
import { MakeFactory } from "./MakeFactory";
import { SetupPage, StartedStrip } from "./SetupPage";
import pageStyles from "./page.module.css";

const client = vi.hoisted(() => ({
  setup: vi.fn(),
  setupStart: vi.fn(),
  setupEdit: vi.fn(),
  setupCancel: vi.fn(),
  setupForget: vi.fn(),
  setupLook: vi.fn(),
  setupFirstCommit: vi.fn(),
  setupRepository: vi.fn(),
  activate: vi.fn(),
  undoStartPreview: vi.fn(),
  undoStart: vi.fn(),
  snapshot: vi.fn(),
  kept: vi.fn(),
}));
vi.mock("../../client", () => ({ factoryClient: () => client }));
const executeAction = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction,
}));
const installCli = vi.hoisted(() => vi.fn());
const cancelRequest = vi.hoisted(() => vi.fn());
vi.mock("@/platform/ipc", async (original) => {
  const ipc = await original<typeof import("@/platform/ipc")>();
  return {
    ...ipc,
    call: (asked: Promise<unknown>) => asked,
    commands: { ...ipc.commands, agentCliInstall: installCli, cancelRequest },
  };
});

const look = (over: Partial<SetupLook> = {}): SetupLook => ({
  stacks: ["C#", "TypeScript"],
  branches: 5,
  trackers: ["Jira", "Azure DevOps"],
  trackersSignedIn: true,
  agent: "Claude Code",
  agentInstalled: true,
  agentInstall: null,
  git: "ready",
  firstCommitFiles: 0,
  leftOut: [],
  host: null,
  canOpenPullRequests: true,
  ...over,
});
const tried = (over: Partial<TriedCommand> = {}): TriedCommand => ({
  command: "dotnet test",
  from: "orders.sln",
  state: "notTried",
  ms: null,
  passed: null,
  total: null,
  failing: [],
  missing: null,
  note: null,
  ...over,
});
const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({
  build: tried({ command: "dotnet build" }),
  tests: tried(),
  runs: ["Orders API", "Web Shop"],
  follows: [
    { path: "CLAUDE.md", lines: 42, items: null, skill: false },
    { path: ".claude/skills/release", lines: null, items: null, skill: true },
  ],
  tickets: [{ tracker: "Jira", mine: 5, others: 26, pullRequests: 0, read: 31, total: 31 }],
  left: [{ path: "../orders-deposits", uncommitted: 3, here: false }],
  oldBranches: 0,
  git: "ready",
  commitsRead: 412,
  branch: { main: "main", here: "daily", ahead: 1204 },
  ...over,
});
const found = (id: string, title: string, over: Partial<FoundTask> = {}): FoundTask => ({
  ...historyRead().found[0]!,
  id,
  title,
  state: "toDo",
  whose: "team",
  column: "planned",
  accepted: true,
  evidence: [],
  ...over,
});
const setup = (over: Partial<Setup> = {}): Setup =>
  historyRead({
    idea: null,
    corrections: [],
    external: "none",
    error: null,
    facts: facts(),
    design: { by: "browser", capture: null },
    talk: [],
    found: [
      found("closed", "Refuse orders after closing", { key: "ORD-733", order: 0 }),
      found("mail", "Send a receipt", { order: 1 }),
      found("menu", "Menu photos", { whose: "you", column: "building" }),
    ],
    ...over,
  });
const asked = {
  id: "q",
  who: "Lead",
  text: "What should come first?",
  atMs: 1,
  options: [],
  question: "first",
  answered: false,
  pending: false,
};

const editor = { openTabs: () => [], openInput: vi.fn(async () => {}), closeInput: vi.fn(async () => true) };
const notify = vi.fn();
const fresh = useSetup.getInitialState();

beforeEach(() => {
  for (const f of [...Object.values(client), executeAction, installCli, cancelRequest, notify]) f.mockReset();
  localStorage.clear();
  client.setup.mockResolvedValue(null);
  client.snapshot.mockResolvedValue(null);
  client.setupLook.mockResolvedValue(look());
  editor.closeInput.mockClear();
  provideEditorService(editor as unknown as EditorService);
  provideNotificationService({ notify } as never);
  useProject.setState({ project: { root: "/work/orders", name: "orders" } as never });
  useFactory.setState({ factory: null });
  useSetup.setState(fresh, true);
});
afterEach(() => {
  cleanup();
  provideEditorService(undefined);
  useFactory.setState({ factory: undefined });
  useProject.setState({ project: null });
});

const show = async (now: Setup | null) => {
  client.setup.mockResolvedValue(now);
  useSetup.setState({ setup: now });
  render(<SetupPage />);
  await act(async () => {});
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => act(async () => fireEvent.click(button(name)));
const go = () =>
  // The one of the two that counts here.
  act(async () => fireEvent.keyDown(document.activeElement!, { key: "Enter", metaKey: true, ctrlKey: true }));
/** A row of a menu, with or without a check mark. */
const item = (name: RegExp) =>
  screen.queryByRole("menuitemcheckbox", { name }) ?? screen.getByRole("menuitem", { name });

describe("the start page", () => {
  it("says what is there and has its button under the keyboard; nothing is read yet", async () => {
    begin();
    await show(null);
    const list = await screen.findByRole("list", { name: "What is here" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([
      "C# and TypeScript, 5 branches with open work",
      "Jira and Azure DevOps, signed in",
      "Claude Code is installed",
    ]);
    await waitFor(() => expect(document.activeElement).toBe(button(/^Make It a Factory/)));
    expect(client.setupStart).not.toHaveBeenCalled();
  });

  it("goes away with Not Now", async () => {
    begin();
    await show(null);
    await press("Not Now");
    expect(hasBegun()).toBe(false);
    expect(editor.closeInput).toHaveBeenCalledWith("factory.board");
  });

  it("reads with the keyboard, and the focus goes on to Stop", async () => {
    begin();
    await show(null);
    await waitFor(() => expect(document.activeElement).toBe(button(/^Make It a Factory/)));
    client.setupStart.mockResolvedValue(setup({ reading: true, share: 0.1, progress: "Branches and worktrees" }));
    await go();
    expect(client.setupStart).toHaveBeenCalledExactlyOnceWith({ idea: null, kind: null, sources: null, host: null });
    expect(screen.getByRole("region", { name: "Reading orders" })).toBeTruthy();
    expect(document.activeElement).toBe(button("Stop"));
  });

  it("says nothing of an agent that was not found out in time", async () => {
    client.setupLook.mockResolvedValue(look({ agent: null, agentInstalled: false }));
    await show(null);
    await screen.findByText("Jira and Azure DevOps, signed in");
    expect(screen.queryByText(/installed/)).toBeNull();
    expect(button(/^Make It a Factory/)).toBeTruthy();
  });

  it("makes the repository with the chosen files, then reads", async () => {
    client.setupLook.mockResolvedValueOnce(
      look({ git: "noRepository", firstCommitFiles: 2, leftOut: ["bin", "obj", ".env"] }),
    );
    client.setupFirstCommit.mockResolvedValue([
      { path: "src", folder: true, wanted: true, why: null },
      { path: "orders.sln", folder: false, wanted: true, why: null },
      { path: "bin", folder: true, wanted: false, why: "Made by a build" },
      { path: "vendor", folder: true, wanted: false, why: "A repository of its own" },
    ]);
    client.setupRepository.mockResolvedValue(undefined);
    client.setupStart.mockResolvedValue(setup({ reading: true }));
    await show(null);
    expect(await screen.findByText(/The first commit takes 2 files, without bin, obj and \.env\./)).toBeTruthy();
    await press("Choose Files…");
    const dialog = screen.getByRole("dialog", { name: "First commit" });
    const box = (name: RegExp) => within(dialog).getByRole<HTMLInputElement>("checkbox", { name });
    expect([box(/^src/).checked, box(/^bin/).checked, box(/^vendor/).disabled]).toEqual([true, false, true]);
    // What is left out stands first, with why.
    const boxes = within(dialog).getAllByRole("checkbox");
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([false, false, true, true]);
    fireEvent.click(box(/^src/));
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Use These Files" })));
    await press(/^Create a Repository and Continue/);
    expect(client.setupRepository).toHaveBeenCalledExactlyOnceWith(["orders.sln"], "Initial commit");
    expect(client.setupStart).toHaveBeenCalledTimes(1);
  });

  it("installs the missing agent on the other computer, and says what that needs", async () => {
    const install = "npm install -g an-agent";
    client.setupLook.mockResolvedValue(look({ agentInstalled: false, agentInstall: install, host: "shop-server" }));
    installCli.mockResolvedValue({ status: "nodeRequired" });
    await show(null);
    expect(await screen.findByText("Claude Code is not installed on shop-server")).toBeTruthy();
    expect(screen.getByText("On shop-server over SSH")).toBeTruthy();
    await press(/^Install Claude Code and Continue/);
    expect(installCli).toHaveBeenCalledWith("claude", install, expect.anything());
    expect(screen.getByRole("alert").textContent).toBe("Install Node.js with npm on the project host, then try again.");
    expect(client.setupStart).not.toHaveBeenCalled();
  });

  describe("without a repository and without the agent", () => {
    const bare = { git: "noRepository", firstCommitFiles: 1 } as const;
    const missing = { agentInstalled: false, agentInstall: "npm install -g an-agent" };
    beforeEach(() => {
      client.setupFirstCommit.mockResolvedValue([{ path: "src", folder: true, wanted: true, why: null }]);
      client.setupRepository.mockResolvedValue(undefined);
      client.setupStart.mockResolvedValue(setup({ reading: true }));
    });

    it("makes the repository, installs the agent and reads in one go", async () => {
      client.setupLook
        .mockResolvedValueOnce(look({ ...bare, ...missing }))
        .mockResolvedValueOnce(look(missing))
        .mockResolvedValue(look());
      installCli.mockResolvedValue({ status: "installed" });
      await show(null);
      expect(await screen.findByText("Claude Code is not installed")).toBeTruthy();
      await press(/^Create a Repository and Continue/);
      expect(client.setupRepository).toHaveBeenCalledTimes(1);
      expect(installCli).toHaveBeenCalledExactlyOnceWith("claude", missing.agentInstall, expect.anything());
      expect(client.setupStart).toHaveBeenCalledTimes(1);
    });

    it("goes on from the installation when that failed; the repository is made once", async () => {
      client.setupLook.mockResolvedValueOnce(look({ ...bare, ...missing })).mockResolvedValue(look(missing));
      installCli.mockResolvedValue({ status: "nodeRequired" });
      await show(null);
      await press(/^Create a Repository and Continue/);
      expect(screen.getByRole("alert").textContent).toMatch(/^Install Node\.js/);
      expect(client.setupStart).not.toHaveBeenCalled();
      await press(/^Install Claude Code and Continue/);
      expect(installCli).toHaveBeenCalledTimes(2);
      expect(client.setupRepository).toHaveBeenCalledTimes(1);
    });

    it("does not install what the page did not say is missing", async () => {
      client.setupLook.mockResolvedValueOnce(look({ ...bare, agent: null })).mockResolvedValue(look(missing));
      await show(null);
      await press(/^Create a Repository and Continue/);
      expect(installCli).not.toHaveBeenCalled();
      expect(client.setupStart).not.toHaveBeenCalled();
      expect(button(/^Install Claude Code and Continue/)).toBeTruthy();
    });
  });

  it("asks which tracker to sign in to where the project names two", async () => {
    client.setupLook.mockResolvedValue(look({ trackersSignedIn: false }));
    render(<ContextMenuHost />);
    await show(null);
    await press("Sign In…");
    await act(async () => fireEvent.click(item(/^Azure DevOps/)));
    expect(executeAction).toHaveBeenCalledExactlyOnceWith("file.settings", "vcs.azureDevOps");
  });

  it("begins nothing where another tool runs the project", async () => {
    await show(setup({ external: "inspect" }));
    expect(screen.getByText(/Another tool already runs this project\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Make It a Factory/ })).toBeNull();
    expect(button("Not Now")).toBeTruthy();
  });

  it("says why it could not begin", async () => {
    await show(null);
    client.setupStart.mockRejectedValue(new Error("The disk is full"));
    await press(/^Make It a Factory/);
    expect(screen.getByRole("alert").textContent).toBe("The disk is full");
  });
});

describe("the head of the plan", () => {
  it("shows how far the reading is, stops it and goes on", async () => {
    await show(setup({ reading: true, share: 0.4, progress: "Jira tickets, 14 of 31" }));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("40");
    expect(screen.getByText("Jira tickets, 14 of 31")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More Actions" })).toBeNull();

    client.setupCancel.mockResolvedValue(undefined);
    await press("Stop");
    expect(screen.getByRole("heading", { name: "Stopped" })).toBeTruthy();
    expect(screen.getByText("What was read is kept.")).toBeTruthy();
    expect(document.activeElement).toBe(button(/^Go On/));

    client.setupStart.mockResolvedValue(setup({ reading: true, share: 0.4 }));
    await press(/^Go On/);
    expect(document.activeElement).toBe(button("Stop"));
  });

  it("waits with Go On for the stopped reading to end, and starts once", async () => {
    await show(setup({ stopped: true }));
    let answer = (_: Setup) => {};
    client.setupStart.mockReturnValue(new Promise<Setup>((done) => (answer = done)));
    await press(/^Go On/);
    expect(document.activeElement).toBe(button(/^Go On/));
    expect(button(/^Go On/)).toHaveAttribute("data-setup-go");
    expect(button(/^Go On/)).toHaveProperty("disabled", false);
    expect(button(/^Go On/).getAttribute("aria-disabled")).toBe("true");
    expect(button(/^Go On/).getAttribute("aria-busy")).toBe("true");
    await press(/^Go On/);
    expect(client.setupStart).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Waiting for the stopped reading to end")).toBeTruthy();
    await act(async () => answer(setup({ reading: true })));
    expect(document.activeElement).toBe(button("Stop"));
  });

  it("says when the stopped reading takes too long, and Go On works again", async () => {
    await show(setup({ stopped: true }));
    client.setupStart.mockRejectedValue(new Error("The reading is still being stopped. Try again in a moment"));
    await press(/^Go On/);
    expect(screen.getByRole("alert").textContent).toMatch(
      /^The reading is still being stopped\. Try again in a moment/,
    );
    expect(document.activeElement).toBe(button(/^Go On/));
    expect(button(/^Go On/).getAttribute("aria-disabled")).toBeNull();
    await press(/^Go On/);
    expect(client.setupStart).toHaveBeenCalledTimes(2);
  });

  it("drops the answer to Go On when another project is open by then", async () => {
    await show(setup({ stopped: true }));
    let answer = (_: Setup) => {};
    client.setupStart.mockReturnValue(new Promise<Setup>((done) => (answer = done)));
    await press(/^Go On/);
    client.setup.mockResolvedValue(null);
    await act(async () => {
      useProject.setState({ project: { root: "/work/menu", name: "menu" } as never });
      useSetup.setState(fresh, true);
      answer(setup({ reading: true }));
    });
    expect(useSetup.getState().setup?.reading).toBeUndefined();
  });

  it("offers a repository when the start is refused for the want of one", async () => {
    await show(setup());
    client.activate.mockRejectedValue(new Error("The project is not in Git yet. Create a repository first."));
    client.setupLook.mockResolvedValue(look({ git: "noRepository", firstCommitFiles: 2 }));
    await press(/^Start on 2 Tasks/);
    expect(button(/^Create a Repository and Continue/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why the reading failed and tries again", async () => {
    await show(setup({ stopped: true, error: "The disk is full" }));
    expect(screen.getByText("The disk is full")).toBeTruthy();
    client.setupStart.mockResolvedValue(setup({ reading: true }));
    await press(/^Try Again/);
    expect(client.setupStart).toHaveBeenCalledTimes(1);
  });

  it("starts the team on its cards, once", async () => {
    await show(setup({ revision: 7 }));
    expect(screen.getByRole("status").textContent).toMatch(
      /^Nothing is changed yet\. Starting adds one folder, \.openidea\/factory\. Each task works on a branch of its own/,
    );
    expect(document.activeElement).toBe(button(/^Start on 2 Tasks/));
    client.activate.mockResolvedValue(undefined);
    await go();
    expect(client.activate).toHaveBeenCalledExactlyOnceWith(7, false);
  });

  it("starts without a task beside the start on the plan, from the button and the menu", async () => {
    await show(setup({ revision: 7 }));
    const without = button("Start Without Tasks");
    expect(without).not.toHaveAttribute("data-setup-go");
    expect(without.getAttribute("data-tooltip")).toBe(
      "The factory starts. No task is started; you choose or create them on the board.",
    );
    client.activate.mockRejectedValue(new Error("The disk is full"));
    await press("Start Without Tasks");
    expect(client.activate).toHaveBeenLastCalledWith(7, true);
    await press("More Actions");
    await act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: /^Start Without Tasks/ })));
    expect(client.activate).toHaveBeenCalledTimes(2);
    expect(client.activate).toHaveBeenLastCalledWith(7, true);
  });

  it.each([
    ["only the person's cards", [found("menu", "Menu photos", { whose: "you", column: "building" })]],
    ["no card at all", []],
  ])("starts the factory where the plan has %s", async (_, cards) => {
    await show(setup({ revision: 7, found: cards }));
    expect(screen.getByRole("heading", { name: "Ready to start" })).toBeTruthy();
    expect(document.activeElement).toBe(button(/^Start the Factory/));
    expect(screen.queryByRole("button", { name: "Start Without Tasks" })).toBeNull();
    client.activate.mockResolvedValue(undefined);
    await go();
    expect(client.activate).toHaveBeenCalledExactlyOnceWith(7, true);
  });

  it("keeps the answer to the open question first, and starts beside it", async () => {
    await show(setup({ revision: 7, found: [], talk: [asked] }));
    expect(screen.getByRole("heading", { name: "One question left" })).toBeTruthy();
    const open = vi.fn();
    provideToolWindowService({ show: open } as never);
    expect(button(/^Answer the Lead/)).toHaveAttribute("data-setup-go");
    await go();
    expect(open).toHaveBeenCalled();
    expect(client.activate).not.toHaveBeenCalled();
    provideToolWindowService(undefined as never);
    client.activate.mockResolvedValue(undefined);
    await press("Start the Factory");
    expect(client.activate).toHaveBeenCalledExactlyOnceWith(7, true);
  });

  it("offers no start while the project is read", async () => {
    await show(setup({ reading: true, found: [] }));
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
  });

  it("says before the start what becomes of the person's branches", async () => {
    const { delegation } = setup();
    const ends = (landing: Setup["delegation"]["landing"]) => ({ ...delegation, branch: "main", landing });
    await show(setup({ delegation: ends({ type: "pullRequest", target: "main" }) }));
    const says = () => screen.getByRole("status").textContent;
    expect(says()).toMatch(/Each task works on a branch of its own; yours stay as they are\.$/);
    await act(async () => useSetup.setState({ setup: setup({ delegation: ends({ type: "merge" }) }) }));
    expect(says()).toMatch(/Finished work goes into main; your other branches stay as they are\.$/);
  });

  it("names the workflow file where the start notes the Jira site in it", async () => {
    const files = [".openidea/factory/plan.md", ".openidea/workflow.toml"].map((path) => ({
      path,
      text: "",
      exists: false,
    }));
    await show(setup({ files }));
    const adds = "Starting adds .openidea/factory and your Jira site in .openidea/workflow.toml.";
    expect(screen.getByRole("status").textContent).toContain(`Nothing is changed yet. ${adds}`);
    await act(async () => useSetup.setState({ repositoryMade: true }));
    expect(screen.getByRole("status").textContent).toContain(`The repository is made. ${adds}`);
  });

  describe("in a project that is not in Git", () => {
    const bare: Partial<SetupLook> = { git: "noRepository", firstCommitFiles: 2, leftOut: ["bin"] };
    const file = (path: string) => ({ path, folder: false, wanted: true, why: null });
    beforeEach(() => {
      client.setupFirstCommit.mockResolvedValue([file("orders.sln"), file("README.md")]);
    });

    it("offers a repository in place of Start, then reads again", async () => {
      client.setupLook.mockResolvedValueOnce(look(bare)).mockResolvedValue(look());
      client.setupRepository.mockResolvedValue(undefined);
      client.setupStart.mockResolvedValue(setup({ reading: true }));
      await show(setup({ facts: facts({ git: "noRepository" }) }));
      expect(screen.getByRole("heading", { name: "Not in Git" })).toBeTruthy();
      expect(screen.getByText(/which need a repository\. The first commit takes 2 files, without bin\./)).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
      expect(document.activeElement).toBe(button(/^Create a Repository and Continue/));
      await go();
      expect(client.setupRepository).toHaveBeenCalledExactlyOnceWith(["orders.sln", "README.md"], "Initial commit");
      expect(client.setupStart).toHaveBeenCalledTimes(1);
      expect(client.activate).not.toHaveBeenCalled();
      expect(screen.getByRole("heading", { name: "Reading orders" })).toBeTruthy();
    });

    it("knows it from what was read when the look fails, and says why nothing was made", async () => {
      client.setupLook.mockRejectedValue(new Error("Busy"));
      client.setupRepository.mockRejectedValue(new Error("The disk is full"));
      await show(setup({ facts: facts({ git: "noCommit" }) }));
      expect(screen.getByRole("heading", { name: "Nothing is committed yet" })).toBeTruthy();
      expect(screen.getByText("The team works in copies, which start from a commit.")).toBeTruthy();
      await press(/^Make the First Commit and Continue/);
      expect(screen.getByRole("alert").textContent).toBe("The disk is full");
      expect(client.setupStart).not.toHaveBeenCalled();
      expect(button(/^Make the First Commit and Continue/)).toBeTruthy();
    });

    it("can be started once it was put into Git elsewhere", async () => {
      client.setupLook.mockResolvedValueOnce(look(bare)).mockResolvedValue(look());
      await show(setup({ facts: facts({ git: "noRepository" }) }));
      expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
      await act(async () => void window.dispatchEvent(new Event("focus")));
      expect(button(/^Start on 2 Tasks/)).toBeTruthy();
    });

    it("commits the files the person chose", async () => {
      client.setupLook.mockResolvedValue(look(bare));
      await show(setup());
      await press("Choose Files…");
      const dialog = screen.getByRole("dialog", { name: "First commit" });
      fireEvent.click(within(dialog).getByRole("checkbox", { name: /^README/ }));
      await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Use These Files" })));
      expect(screen.getByText(/The first commit takes 1 file\./)).toBeTruthy();
    });
  });

  it("forgets what was found only after it was confirmed", async () => {
    await show(setup());
    client.setupForget.mockResolvedValue(undefined);
    await press("More Actions");
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: /^Forget What Was Found/ })));
    expect(client.setupForget).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Forget What Was Found" })),
    );
    expect(client.setupForget).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Forgotten. Nothing was changed." }));
    expect(button(/^Make It a Factory/)).toBeTruthy();
  });
});

describe("the facts", () => {
  const says = (over: Partial<Setup>, of: SetupLook | null = look()) =>
    Object.fromEntries(factGroups(setup(over), of).flatMap((g) => g.map((f) => [f.id, f.say])));

  it("says each in one line", () => {
    const { delegation, limits } = setup();
    expect(
      says({
        delegation: {
          ...delegation,
          branch: "main",
          landing: { type: "pullRequest", target: "main" },
          protected: ["src/Orders.Payments/**", "deploy/**", "src/Orders.Api/Auth/**"],
        },
        limits: { ...limits, builders: 3, testers: 1, spendUsd: 40 },
        host: { ...setup().host, kind: "thisComputer" },
        facts: facts({ tests: tried({ state: "passed", passed: 311, total: 311, ms: 72_000 }) }),
      }),
    ).toEqual({
      build: "Build: dotnet build, not tried yet",
      tests: "Tests: dotnet test, 311 pass",
      run: "Run: Orders API, Web Shop",
      branch: "Branch: main, you are on daily, 1,204 commits ahead",
      workflow: "Workflow: With checks, by pull request to main",
      only: "Only you: Payments, deploy, 1 more",
      limits: "Limits: 3 Builders, 1 Tester, $40",
      follow: "Follows: CLAUDE.md, 1 skill",
      tickets: "Tickets: Jira, 5 of 31 for you",
      left: "Left alone: 2 folders of yours",
      design: "Design: In .openidea/design. Built is filled by the browser",
    });
  });

  it("tells what is not read yet from what is not there", () => {
    const none = facts({ build: tried({ command: null }), runs: [], follows: [], tickets: [], left: [] });
    expect(says({ facts: none, reading: true, share: 0.05, sources: [] })).toMatchObject({
      build: "Build: not read yet",
      tickets: "Tickets: not read yet",
      left: "Left alone: not read yet",
    });
    expect(says({ facts: none, sources: [] })).toMatchObject({
      build: "Build: None found",
      tickets: "Tickets: No tracker is connected",
      left: "Left alone: This folder",
    });
  });

  it("compares the person's tickets with all only where all were counted", () => {
    const github = { tracker: "GitHub", mine: 4, others: 0, pullRequests: 1, read: 6, total: null };
    expect(says({ facts: facts({ tickets: [github] }) }).tickets).toBe("Tickets: GitHub, 4 for you");
    const left = setup().sources.map((s) => ({ ...s, state: "skipped" as const, detail: "You left it out" }));
    const sources = left.filter((s) => s.id === "github");
    expect(says({ facts: facts({ tickets: [] }), sources }).tickets).toBe("Tickets: GitHub, You left it out");
  });

  it("says what is wrong", () => {
    const missing = { name: ".NET 9", said: "This computer has no .NET SDK.", install: null };
    const failing = tried({ state: "failed", passed: 309, total: 311 });
    expect(
      says({
        facts: facts({ build: tried({ command: "dotnet build", state: "canNotRun", missing }), tests: failing }),
      }),
    ).toMatchObject({ build: "Build: dotnet build, .NET 9 is missing", tests: "Tests: dotnet test, 2 of 311 fail" });
  });

  it("names the server the limits hold on", () => {
    const { host, limits } = setup();
    const on = { host: { ...host, kind: "server", name: "shop-server" } as const };
    const of = { ...limits, builders: 1, testers: 1, spendUsd: 15 };
    expect(says({ ...on, limits: of }).limits).toBe("Limits: 1 Builder, 1 Tester, $15, on the server shop-server");
  });

  it("names a protected place as people do", () => {
    expect(["src/Orders.Payments/**", "deploy/**", "app.config"].map(nameOfPath)).toEqual([
      "Payments",
      "deploy",
      "app.config",
    ]);
  });

  it("counts the folders it lists, whether or not the host names the project's own", () => {
    const folder = (path: string, here = false) => ({ path, uncommitted: 2, here });
    const others = [folder("orders-deposits"), folder("orders-queue")];
    for (const left of [others, [folder("orders", true), ...others]]) {
      const now = setup({ facts: facts({ left }) });
      expect(leftFolders(now, "orders").map((f) => f.path)).toEqual(["orders", "orders-deposits", "orders-queue"]);
      expect(says({ facts: facts({ left }) }).left).toBe("Left alone: 3 folders of yours");
    }
  });

  it("keeps the count apart from the names, which may be cut", async () => {
    const follows = [
      { path: "CLAUDE.md", lines: 42, items: null, skill: false },
      { path: ".claude/skills/pr", lines: null, items: null, skill: true },
    ];
    await show(setup({ facts: facts({ runs: ["Orders API", "Web Shop", "Both"], follows }) }));
    const rest = (id: string) => document.querySelector(`[data-fact="${id}"] .${pageStyles.rest}`)?.textContent;
    expect([rest("run"), rest("follow"), rest("build")]).toEqual(["1 more", "1 skill", undefined]);
  });

  it("goes between the cells with the arrows, and from the last one to the cards", async () => {
    await show(setup());
    const cells = [...document.querySelectorAll<HTMLElement>("[data-fact]")];
    cells.forEach((cell, i) => {
      const [left, top] = [Math.floor(i / 3) * 300, (i % 3) * 26];
      cell.getBoundingClientRect = () => ({ left, top }) as DOMRect;
    });
    const arrow = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    cells[0]!.focus();
    arrow("ArrowDown");
    expect(document.activeElement).toBe(cells[1]);
    arrow("ArrowRight");
    expect(document.activeElement).toBe(cells[4]);
    arrow("ArrowDown");
    arrow("ArrowDown");
    expect(document.activeElement?.closest("[data-card]")).toBeTruthy();
  });

  describe("the workflow", () => {
    const steps = (checks: boolean, commits = checks, test = checks) => ({ checks, commits, test });
    const merging = (over: Partial<Setup["delegation"]> = {}, more: Partial<Setup> = {}) =>
      setup({
        ...more,
        delegation: {
          ...setup().delegation,
          branch: "main",
          autoLand: false,
          landing: { type: "merge" },
          steps: steps(false),
          ...over,
        },
      });
    const byPull = () =>
      merging({ autoLand: true, landing: { type: "pullRequest", target: "main" }, steps: steps(true) });
    const dialog = () => within(screen.getByRole("dialog", { name: "Workflow" }));
    const radio = (name: string) => dialog().getByRole("radio", { name });
    const tick = (name: string) => dialog().getByRole<HTMLInputElement>("checkbox", { name });
    const click = (el: HTMLElement) => act(async () => fireEvent.click(el));
    const sent = () => client.setupEdit.mock.calls.map(([, edit]) => edit.delegation);
    /** The host takes every edit. */
    const taking = (now: Setup) => {
      let held = now;
      client.setupEdit.mockImplementation(async (_: number, edit: { delegation: Setup["delegation"] }) => {
        held = { ...held, revision: held.revision + 1, delegation: edit.delegation };
        return held;
      });
    };

    it("is said in two short parts", () => {
      expect(says(merging()).workflow).toBe("Workflow: Quick, you look, into main");
      expect(says(byPull()).workflow).toBe("Workflow: With checks, by pull request to main");
    });

    it("opens on what is chosen, and Escape goes back to the fact", async () => {
      await show(merging());
      await press(/^Workflow/);
      expect(radio("Quick")).toHaveFocus();
      expect(dialog().getByText("1 agent for a task")).toBeInTheDocument();
      expect(tick("Build")).toBeDisabled();
      expect(tick("You look")).toBeDisabled();
      expect(tick("Checks first")).toBeEnabled();
      await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
      expect(screen.queryByRole("dialog", { name: "Workflow" })).toBeNull();
    });

    it("keeps the keyboard when the tab it stands in takes it late", async () => {
      const now = byPull();
      client.setup.mockResolvedValue(now);
      useSetup.setState({ setup: now });
      render(
        <div data-editor-focus="" tabIndex={-1}>
          <SetupPage />
        </div>,
      );
      await act(async () => {});
      await act(async () => useSetup.setState({ open: { fact: "workflow" } }));
      expect(radio("With Checks")).toHaveFocus();
      act(() => document.querySelector<HTMLElement>("[data-editor-focus]")!.focus());
      expect(radio("With Checks")).toHaveFocus();
    });

    it("sets every step with the way, and saves at once", async () => {
      const now = merging();
      await show(now);
      taking(now);
      await press(/^Workflow/);
      await click(radio("With Checks"));
      expect(sent()).toEqual([expect.objectContaining({ steps: steps(true), landing: { type: "merge" } })]);
      expect(dialog().getByText("4 agents for a task")).toBeInTheDocument();
      expect(tick("Test")).toBeChecked();
    });

    it("starts the next tick from the one that is on its way", async () => {
      const now = merging();
      await show(now);
      taking(now);
      await press(/^Workflow/);
      await act(async () => {
        fireEvent.click(tick("Checks first"));
      });
      await click(tick("Clean commits"));
      expect(sent().at(-1)).toMatchObject({ steps: { checks: true, commits: true, test: false } });
    });

    it("puts the tick back when the host refuses", async () => {
      await show(merging());
      client.setupEdit.mockRejectedValue(new Error("The setup was changed meanwhile"));
      await press(/^Workflow/);
      await click(tick("Clean commits"));
      expect(tick("Clean commits")).not.toBeChecked();
    });

    it("has no quick task where each needs a ticket", async () => {
      await show(byPull());
      await press(/^Workflow/);
      expect(radio("Quick")).toBeDisabled();
      expect(radio("With Checks")).toHaveFocus();
      for (const name of ["Checks first", "Clean commits", "Test", "You look"]) {
        expect(tick(name)).toBeChecked();
        expect(tick(name)).toBeDisabled();
      }
    });

    it.each([
      ["while tasks are quick", false, true],
      ["where none can be opened", true, false],
    ])("offers no pull request %s", async (_, withChecks, canOpenPullRequests) => {
      client.setupLook.mockResolvedValue(look({ canOpenPullRequests }));
      await show(merging({ steps: steps(withChecks) }));
      await press(/^Workflow/);
      await click(dialog().getByRole("button", { name: "Where it lands" }));
      const pull = screen.getByRole("option", { name: /^Pull request to main/ });
      // A Select marks what is inside the row of its list.
      expect(pull.querySelector("[aria-disabled=true]")).not.toBeNull();
      await click(pull);
      expect(client.setupEdit).not.toHaveBeenCalled();
    });
  });

  it("works from the branch that is chosen, and reads and tries it there", async () => {
    const { delegation } = setup();
    const now = setup({ delegation: { ...delegation, branch: "main", autoLand: true, landing: { type: "merge" } } });
    const next = { ...now, revision: now.revision + 1, delegation: { ...now.delegation, branch: "daily" } };
    await show(now);
    client.setupEdit.mockResolvedValue(next);
    client.setupStart.mockResolvedValue(next);
    await press(/^Branch/);
    expect(item(/^main/).getAttribute("aria-checked")).toBe("true");
    await act(async () => fireEvent.click(item(/^daily/)));
    expect(client.setupEdit).toHaveBeenCalledWith(now.revision, { type: "setBranch", branch: "daily" });
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledOnce());
    expect(says(next)).toMatchObject({
      branch: "Branch: daily, you work here; main is 1,204 commits behind",
      workflow: "Workflow: With checks, into daily by itself",
    });
  });

  it("offers a tracker the project does not name, and reads it only when it is added", async () => {
    const detail = "Jira is signed in here, and this project does not name its tickets";
    const sources = [{ ...setup().sources[0]!, id: "jira", title: "Jira", state: "skipped" as const, detail }];
    await show(setup({ sources }));
    expect(screen.getByText(`${detail}.`)).toBeInTheDocument();
    await press("Add It");
    expect(executeAction).toHaveBeenCalledWith("factory.setup.source.bringBack", { source: "jira" });
    cleanup();
    await show(setup({ sources: [{ ...sources[0]!, detail: "You left it out" }] }));
    expect(screen.queryByRole("button", { name: "Add It" })).toBeNull();
  });

  it("sets how much runs at once, or opens each limit", async () => {
    await show(setup());
    client.setupEdit.mockResolvedValue(setup());
    await press(/^Limits/);
    await act(async () => fireEvent.click(item(/^5 Builders, 3 Testers, \$80/)));
    expect(client.setupEdit.mock.calls[0]![1]).toMatchObject({
      type: "setLimits",
      limits: { builders: 5, testers: 3, spendUsd: 80 },
    });
    await press(/^Limits/);
    await act(async () => fireEvent.click(item(/^Set Each Limit/)));
    expect(executeAction).toHaveBeenCalledWith("factory.manage.edit", expect.objectContaining({ what: "limits" }));
  });
});

describe("the fact about designs", () => {
  const design = (over: Partial<Setup["design"]>) => setup({ design: { by: "browser", capture: null, ...over } });
  const says = (of: Setup) =>
    factGroups(of, look())
      .flat()
      .find((f) => f.id === "design")!.value;

  it("says what fills Built", () => {
    expect(says(design({ by: "pictures" }))).toBe("In .openidea/design. Built is filled by the Tester’s pictures");
    expect(says(design({ by: "command", capture: "pnpm design:capture" }))).toBe(
      "In .openidea/design. Built is filled by pnpm design:capture",
    );
  });

  it("opens the design book from the top of its menu", async () => {
    await show(design({}));
    await press(/^Design/);
    const [first] = within(screen.getByRole("menu")).getAllByRole("menuitem");
    expect(first).toHaveTextContent("Open the Design Book");
    await act(async () => fireEvent.click(first!));
    expect(executeAction).toHaveBeenCalledExactlyOnceWith("factory.design.open");
    expect(client.setupEdit).not.toHaveBeenCalled();
  });

  it("is changed in a menu; a command only where the project has one", async () => {
    const now = design({});
    await show(now);
    client.setupEdit.mockResolvedValue({ ...design({ by: "pictures" }), revision: now.revision + 1 });
    await press(/^Design/);
    expect(item(/^A Command of the Project/).getAttribute("aria-disabled")).toBe("true");
    await act(async () => fireEvent.click(item(/^The Tester’s Pictures/)));
    expect(client.setupEdit).toHaveBeenCalledWith(now.revision, { type: "setDesign", by: "pictures", capture: null });
  });

  it("can go back to the command it had", async () => {
    const now = design({ by: "command", capture: "pnpm design:capture" });
    await show(now);
    client.setupEdit.mockResolvedValue({ ...design({ by: "browser" }), revision: now.revision + 1 });
    await press(/^Design/);
    await act(async () => fireEvent.click(item(/^The Browser Draws/)));
    await press(/^Design/);
    await act(async () => fireEvent.click(item(/^pnpm design:capture/)));
    expect(client.setupEdit).toHaveBeenLastCalledWith(now.revision + 1, {
      type: "setDesign",
      by: "command",
      capture: "pnpm design:capture",
    });
  });
});

describe("after the start", () => {
  const started = (over = {}) => ({
    ...tableForTwo(),
    cards: tableForTwo().cards.filter((c) => c.state !== "done"),
    startedMs: Date.now(),
    startCanBeUndone: true,
    ...over,
  });
  const preview: StartUndo = {
    possible: true,
    whyNot: null,
    removes: [{ kind: "folder", text: "The folder .openidea/factory", meta: null }],
    stays: [{ kind: "record", text: "What was found", meta: null }],
    keptFiles: [".openidea/factory/notes.md"],
  };
  const strip = async (over = {}) => {
    useFactory.setState({ factory: started(over) });
    useSetup.setState({ setup: setup({ acceptedMs: 5 }) });
    render(<StartedStrip />);
    await act(async () => {});
  };

  it("leaves the keyboard to the board", async () => {
    await strip();
    expect(document.activeElement).toBe(document.body);
  });

  it("shows what was found, to be read only", async () => {
    await strip();
    expect(screen.getByText("Started just now. Your files and branches are as they were.")).toBeTruthy();
    const what = button("What Was Found");
    expect(what.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(what);
    const list = screen.getByRole("list", { name: "What was found" });
    expect(within(list).queryAllByRole("button")).toEqual([]);
    expect(within(list).getByRole("listitem", { name: "Build: dotnet build, not tried yet" })).toBeTruthy();
  });

  it("is there until something is finished, or until it was put away", async () => {
    await strip({ cards: [{ ...tableForTwo().cards[0]!, state: "done", version: 1, mirror: null }] });
    expect(screen.queryByText(/^Started just now/)).toBeNull();
    cleanup();
    await strip();
    fireEvent.click(button("Dismiss"));
    expect(screen.queryByText(/^Started just now/)).toBeNull();
  });

  it("says what goes and what stays, and takes the start back", async () => {
    client.undoStartPreview.mockResolvedValue(preview);
    client.undoStart.mockResolvedValue(undefined);
    client.setup.mockResolvedValue(setup());
    await strip();
    await press("Undo the Start…");
    const dialog = screen.getByRole("dialog", { name: "Undo the start?" });
    await within(dialog).findByText(".openidea/factory/notes.md");
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Undo the Start" })));
    expect(client.undoStart).toHaveBeenCalledTimes(1);
    expect(useSetup.getState().setup?.acceptedMs ?? null).toBeNull();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "The factory is gone. orders is as it was." }),
    );
  });

  it("has the way back off with the reason once it is too late", async () => {
    const whyNot = "The start can't be undone any more: Version 1 was made.";
    client.undoStartPreview.mockResolvedValue({ ...preview, possible: false, whyNot, removes: [], stays: [] });
    await strip({ startCanBeUndone: false });
    const undo = button("Undo the Start…");
    expect(undo.getAttribute("aria-disabled")).toBe("true");
    await waitFor(() => expect(undo.getAttribute("data-tooltip")).toBe(whyNot));
    fireEvent.click(undo);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a factory that an earlier version started", () => {
  // Its record has neither field.
  const { startedMs: _at, startCanBeUndone: _can, ...table } = tableForTwo();
  const older = { ...table, cards: table.cards.filter((c) => c.state !== "done") };

  it("has no strip, without a setup and with one that version kept", async () => {
    useFactory.setState({ factory: older as never });
    for (const now of [null, setup({ acceptedMs: 5, facts: undefined })]) {
      useSetup.setState({ setup: now });
      const { container } = render(<StartedStrip />);
      // oxlint-disable-next-line no-await-in-loop -- each setup renders on its own
      await act(async () => {});
      expect(container.childElementCount).toBe(0);
      cleanup();
    }
    expect(client.undoStartPreview).not.toHaveBeenCalled();
  });

  it("has nothing of the setup in the status bar", () => {
    useFactory.setState({ factory: older as never });
    for (const now of [null, setup()]) {
      useSetup.setState({ setup: now });
      const { container } = render(<SetupStatus />);
      expect(container.childElementCount).toBe(0);
      cleanup();
    }
  });
});

it("closes Settings before the start page opens behind them", async () => {
  client.kept.mockResolvedValue(false);
  useManage.setState({ overlays: true });
  render(<MakeFactory />);
  await press("Make It a Factory");
  expect(executeAction.mock.calls).toEqual([["settings.close"], ["factory.setup.enable"]]);
  cleanup();
  // A Settings window of its own hands the command over first.
  executeAction.mockClear();
  useManage.setState({ overlays: false });
  render(<MakeFactory />);
  await press("Make It a Factory");
  expect(executeAction.mock.calls).toEqual([["factory.setup.enable"], ["settings.close"]]);
});

it("says in the status bar where the project is on its way", () => {
  const phases: [SetupPhase, Partial<Setup>, string | null][] = [
    ["reading", { reading: true }, "Reading orders"],
    ["stopped", { stopped: true }, "Reading stopped"],
    ["ready", {}, "Plan ready, not started"],
    ["question", { found: [], talk: [asked] }, "Nothing planned yet"],
    ["started", { acceptedMs: 5 }, null],
  ];
  for (const [phase, over, words] of phases) {
    useSetup.setState({ setup: setup(over) });
    render(<SetupStatus />);
    expect(screen.queryByRole("button")?.textContent ?? null, phase).toBe(words);
    cleanup();
  }
});

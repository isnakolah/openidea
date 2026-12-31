import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { registerActions } from "@/platform/actions";
import { getContext } from "@/platform/context";
import { ContextMenuHost, hideContextMenu } from "@/ui";
import { ask } from "@/workbench/messages";
import {
  registerAgentSide,
  registerAgentSource,
  useAgentPlace,
  type AgentRow,
  type AgentSource,
  type EditorInput,
} from "@/workbench/contributions";
import type { AgentTask, ExternalSession } from "@/bindings";
import {
  archiveTask,
  deleteTask,
  ensureExternalSessions,
  forkExternalSessions,
  importExternalSessions,
  unarchiveTask,
  useAgents,
} from "../store";
import { taskActions } from "../taskActions";
import { AgentsHeaderActions } from "./AgentsHeaderActions";
import { AgentsWindow } from "./AgentsWindow";
import { activateOwnSource } from "./ownSource";
import { NOW, seedAgents, session } from "./testAgents";

const DAY = 86_400_000;
const editor = vi.hoisted(() => ({
  active: null as unknown,
  listeners: new Set<() => void>(),
}));

vi.mock("@/workbench/contributions/shellServices", async (original) => {
  const services = {
    activeInput: () => editor.active,
    onActiveInputChange: (listener: () => void) => {
      editor.listeners.add(listener);
      return () => editor.listeners.delete(listener);
    },
    openInput: async () => {},
    closeInput: async () => {},
    openTabs: () => [],
    activePath: () => null,
  };
  return {
    ...(await original<typeof import("@/workbench/contributions/shellServices")>()),
    editorService: () => services,
    maybeEditorService: () => services,
    toolWindowService: () => ({ show: () => {}, isVisible: () => true }),
  };
});
vi.mock("../store", async (original) => ({
  ...(await original<typeof import("../store")>()),
  archiveTask: vi.fn(async () => {}),
  unarchiveTask: vi.fn(async () => {}),
  deleteTask: vi.fn(async () => {}),
  ensureExternalSessions: vi.fn(async () => {}),
  refreshExternalSessions: vi.fn(async () => {}),
  importExternalSessions: vi.fn(async () => {}),
  forkExternalSessions: vi.fn(async () => {}),
}));
vi.mock("../SessionEditor", () => ({
  SessionEditor: ({ input }: { input: EditorInput }) => (
    <textarea aria-label={`Message ${(input.data as { task: string }).task}`} />
  ),
}));
vi.mock("../HomeEditor", async () => {
  const { RecipientChoice } = await import("./RecipientChoice");
  return {
    HomeEditor: () => (
      <div>
        <textarea aria-label="New message" />
        <RecipientChoice />
      </div>
    ),
  };
});
vi.mock("@/workbench/messages", () => ({
  ask: vi.fn(async () => ({ button: "ok", checked: false })),
  showError: vi.fn(async () => {}),
}));

const tree = () => screen.getByRole("tree", { name: "Conversations" });
const row = (title: string) => within(tree()).getByText(title).closest<HTMLElement>('[role="treeitem"]')!;
const titles = () =>
  within(tree())
    .getAllByRole("treeitem")
    .map((r) => r.dataset.treeKey!.replace(/^session:/, ""));
const selected = () =>
  within(tree())
    .queryAllByRole("treeitem", { selected: true })
    .map((r) => r.dataset.treeKey!.replace(/^session:/, ""));
const press = (title: string, modifiers: MouseEventInit = {}) => {
  fireEvent.mouseDown(row(title), { button: 0, ...modifiers });
  fireEvent.click(row(title), { button: 0, ...modifiers });
};
const context = (title: string) => {
  fireEvent.mouseDown(row(title), { button: 2 });
  fireEvent.contextMenu(row(title));
};
const shownChat = () =>
  document.querySelector("[data-agents-conversation]:not([aria-hidden])")?.getAttribute("data-agents-conversation");

/** In the order they are listed: what was made last is first. */
const inOrder = (...ids: (string | [string, Partial<AgentTask>])[]) =>
  ids.map((id, i) =>
    typeof id === "string"
      ? session(id, { createdMs: NOW - i * 1000 })
      : session(id[0], { createdMs: NOW - i * 1000, ...id[1] }),
  );

let disposers: (() => void)[] = [];
async function setup(tasks = inOrder("one", "two", "three", "four")) {
  seedAgents(tasks);
  disposers.push(activateOwnSource(), registerActions(taskActions));
  render(
    <>
      <AgentsHeaderActions />
      <AgentsWindow />
      <ContextMenuHost />
    </>,
  );
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.clearAllMocks();
  editor.active = null;
});
afterEach(() => {
  act(() => {
    hideContextMenu();
    disposers.reverse().forEach((dispose) => dispose());
  });
  disposers = [];
  vi.useRealTimers();
});

describe("the list", () => {
  it("picks by click: the conversation changes and the list stays", async () => {
    await setup();
    press("two");
    expect(await screen.findByLabelText("Message two")).toBeInTheDocument();
    expect(selected()).toEqual(["two"]);
    expect(shownChat()).toBe("session:two");
    expect(titles()).toEqual(["one", "two", "three", "four"]);
  });

  it("picks by arrows and keeps the keyboard, until Enter goes to the message box", async () => {
    await setup();
    press("one");
    act(() => tree().focus());
    fireEvent.keyDown(tree(), { key: "ArrowDown" });
    fireEvent.keyDown(tree(), { key: "ArrowDown" });
    await waitFor(() => expect(shownChat()).toBe("session:three"));
    expect(tree().contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(tree(), { key: "Enter" });
    await waitFor(() => expect(screen.getByLabelText("Message three")).toHaveFocus());
  });

  it("keeps the last three conversations as they are, behind the shown one", async () => {
    await setup();
    for (const id of ["one", "two", "three", "four"]) press(id);
    await screen.findByLabelText("Message four");
    expect(document.querySelectorAll("[data-agents-conversation]")).toHaveLength(3);
    expect(screen.queryByLabelText("Message one")).toBeNull();
    expect(screen.getByLabelText("Message three").closest("section")).toHaveAttribute("aria-hidden", "true");
  });

  it("folds finished ones into a line that shows them", async () => {
    await setup(inOrder("one", ["old", { updatedMs: NOW - 5 * DAY }], ["gone", { status: "archived" }]));
    expect(titles()).toEqual(["one"]);
    expect(screen.getByText("2 finished")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(titles()).toEqual(["one", "gone", "old"]);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(titles()).toEqual(["one"]);
  });

  it("takes shortcuts for sessions only while the keyboard is in it", async () => {
    await setup();
    press("two");
    act(() => tree().focus());
    expect(getContext().agentTaskListFocus).toBe(true);
    await taskActions.find((a) => a.id === "agents.deleteTasks")!.run({ ctx: {}, arg: undefined });
    await waitFor(() => expect(deleteTask).toHaveBeenCalledExactlyOnceWith("two", false, false));
    act(() => screen.getByLabelText("Message two").focus());
    expect(getContext().agentTaskListFocus).toBe(false);
  });

  it("opens a row's menu without picking it", async () => {
    await setup();
    press("one");
    context("two");
    expect(screen.getByRole("menuitem", { name: /^Rename…/ })).toBeTruthy();
    expect(useAgentPlace.getState().picked).toBe("session:one");
  });

  it("extends over several rows for one command, picking none of them", async () => {
    await setup();
    press("one");
    press("three", { shiftKey: true });
    expect(selected()).toEqual(["one", "two", "three"]);
    expect(useAgentPlace.getState().picked).toBe("session:one");
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete \(3\)…/ }));
    await waitFor(() => expect(deleteTask).toHaveBeenCalledTimes(3));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("extends with the keyboard from the picked row", async () => {
    await setup();
    press("one");
    act(() => tree().focus());
    fireEvent.keyDown(tree(), { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(tree(), { key: "ArrowDown", shiftKey: true });
    expect(selected()).toEqual(["one", "two", "three"]);
    expect(useAgentPlace.getState().picked).toBe("session:one");
  });

  it("targets only the row under the pointer outside of the selection", async () => {
    await setup();
    press("one");
    press("two", { shiftKey: true });
    context("four");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete…/ }));
    await waitFor(() => expect(deleteTask).toHaveBeenCalledExactlyOnceWith("four", false, false));
  });

  it("archives and unarchives only what can be in a mixed selection", async () => {
    await setup(inOrder(["one", { status: "running" }], "two", ["gone", { status: "archived" }]));
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    press("one");
    press("gone", { shiftKey: true });
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Archive \(1\)/ }));
    await waitFor(() => expect(archiveTask).toHaveBeenCalledExactlyOnceWith("two"));
    context("two");
    fireEvent.click(screen.getByRole("menuitem", { name: "Unarchive (1)" }));
    await waitFor(() => expect(unarchiveTask).toHaveBeenCalledExactlyOnceWith("gone"));
  });
});

describe("the conversation's title", () => {
  it("has the session's menu, with the way to its files when they are not yours", async () => {
    await setup(inOrder("one", ["two", { isolation: "worktree", cwd: "/worktrees/two", branch: "agent/paint" }]));
    disposers.push(registerActions([{ id: "agents.switchToSession", title: "Switch to Session", run: () => {} }]));
    const items = async (id: string) => {
      press(id);
      await screen.findByLabelText(`Message ${id}`);
      fireEvent.click(await screen.findByRole("button", { name: "Session actions" }));
      const menu = screen.getByRole("menu", { name: "Session actions" });
      const names = within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent);
      fireEvent.keyDown(menu, { key: "Escape" });
      return names.join("\n");
    };
    const own = await items("one");
    for (const label of ["Rename…", "Session Info", "Fork into New Session", "Stop"]) expect(own).toContain(label);
    expect(own).not.toContain("Edit There");
    expect(await items("two")).toContain("Edit There");
  });
});

describe("the header", () => {
  it("folds the list to the picked row and what needs you, and remembers it", async () => {
    await setup(inOrder("one", "two", ["ask", { status: "needsInput" }]));
    press("two");
    fireEvent.click(screen.getByRole("button", { name: "Agents", expanded: true }));
    expect(screen.queryByRole("tree")).toBeNull();
    expect(localStorage.getItem("openidea.agents.folded")).toBe("true");
    const folded = screen.getByRole("button", { name: /two.*3 of 3/ });
    expect(screen.getByRole("button", { name: /ask/ })).toBeInTheDocument();
    fireEvent.click(folded);
    const dialog = await screen.findByRole("dialog", { name: "Conversations" });
    fireEvent.mouseDown(within(dialog).getByText("one"), { button: 0 });
    await waitFor(() => expect(useAgentPlace.getState().picked).toBe("session:one"));
    fireEvent.click(screen.getByRole("button", { name: "Agents", expanded: false }));
    expect(localStorage.getItem("openidea.agents.folded")).toBe("false");
  });

  it("folds by itself in a short window without changing what was chosen", async () => {
    let measure: ((height: number) => void) | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private heard: (entries: unknown[]) => void) {}
        observe(el: Element) {
          if (el.hasAttribute("data-agents-window"))
            measure = (height) => this.heard([{ contentRect: { height, width: 300 }, target: el }]);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    try {
      await setup();
      expect(screen.queryByRole("tree")).not.toBeNull();
      act(() => measure!(400));
      expect(screen.queryByRole("tree")).toBeNull();
      expect(useAgentPlace.getState().folded).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Agents", expanded: false }));
      expect(screen.queryByRole("tree")).not.toBeNull();
      act(() => measure!(900));
      act(() => measure!(400));
      expect(screen.queryByRole("tree")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("finds a conversation by name or branch, finished ones too, and goes back with Escape", async () => {
    await setup(
      inOrder(
        "Fix login",
        "Write docs",
        ["Fix logout", { status: "archived" }],
        ["Paint", { branch: "agent/fix-wall" }],
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Find a conversation" }));
    const field = screen.getByRole("textbox", { name: "Find a conversation" });
    fireEvent.change(field, { target: { value: "fix" } });
    expect(titles()).toEqual(["Fix login", "Fix logout", "Paint"]);
    fireEvent.change(field, { target: { value: "nothing like it" } });
    expect(screen.getByText("No matching sessions")).toBeInTheDocument();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Find a conversation" })).toBeNull();
    expect(titles()).toEqual(["Fix login", "Write docs", "Paint"]);
  });

  it("opens the first match with Enter", async () => {
    await setup(inOrder("Fix login", "Write docs"));
    fireEvent.click(screen.getByRole("button", { name: "Find a conversation" }));
    const field = screen.getByRole("textbox", { name: "Find a conversation" });
    fireEvent.change(field, { target: { value: "docs" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(screen.getByLabelText("Message Write docs")).toHaveFocus());
  });
});

describe("a new message", () => {
  const lead: AgentSource = {
    id: "factory",
    order: 0,
    rows: () => [],
    subscribe: () => () => {},
    owns: (key) => key === "lead",
    takes: () => false,
    rowOf: () => null,
    views: () => [],
    first: () => null,
    tabTitle: () => "Work",
    tabIcon: () => "board",
    Conversation: () => null,
    recipients: () => [
      {
        id: "lead",
        group: "Who gets this",
        title: "Lead",
        detail: "Plans it",
        Compose: () => <textarea aria-label="To the Lead" />,
      },
    ],
  };

  it("takes the place of the conversation, with no row selected, and Escape leaves it", async () => {
    await setup();
    press("one");
    await screen.findByLabelText("Message one");
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    const box = await screen.findByLabelText("New message");
    expect(selected()).toEqual([]);
    expect(shownChat()).toBeUndefined();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByLabelText("New message")).toBeNull();
    expect(shownChat()).toBe("session:one");
  });

  it("goes to whoever comes first, and to an agent of your own when chosen in the box", async () => {
    await setup();
    act(() => void disposers.push(registerAgentSource(lead)));
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(await screen.findByLabelText("To the Lead")).toBeInTheDocument();
    act(() => useAgentPlace.setState({ writing: "own:local" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Who gets this/ }));
    const list = await screen.findByRole("listbox", { name: "Who gets this" });
    expect(within(list).getByText("On your own")).toBeInTheDocument();
    fireEvent.click(within(list).getByText(/in a copy of the project/));
    await waitFor(() => expect(useAgentPlace.getState().writing).toBe("own:worktree"));
    expect(useAgents.getState().draft.isolation).toBe("worktree");
  });
});

describe("a source with one conversation for all it has", () => {
  const rows: AgentRow[] = [
    { key: "lead", group: "now", mark: "working", title: "Lead" },
    { key: "task:7", group: "now", mark: "working", title: "#7 Menu page", parent: "lead" },
  ];
  const work: AgentSource = {
    id: "factory",
    order: 0,
    rows: () => rows,
    subscribe: () => () => {},
    owns: (key) => rows.some((r) => r.key === key),
    home: () => "lead",
    takes: () => false,
    rowOf: () => null,
    views: () => [],
    first: () => null,
    tabTitle: () => "Work",
    tabIcon: () => "board",
    Conversation: ({ row: of }) => <textarea aria-label={`To ${of}`} />,
    whole: { row: "lead", Title: () => <span>Lead, the whole board</span> },
    Tools: () => <button type="button">Pause</button>,
  };
  const title = () => screen.getByRole("button", { name: "Lead, the whole board" });
  const start = async () => {
    await setup(inOrder("one"));
    act(() => void disposers.push(registerAgentSource(work)));
  };

  it("has the window for it, with its own title and tools and no list", async () => {
    await start();
    expect(title()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("tree")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Lead" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Pause" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "New" })).toBeNull();
  });

  it("keeps the conversation while another of its rows is picked", async () => {
    await start();
    const box = await screen.findByLabelText("To lead");
    fireEvent.click(title());
    press("#7 Menu page");
    await waitFor(() => expect(useAgentPlace.getState().picked).toBe("task:7"));
    expect(screen.getByLabelText("To lead")).toBe(box);
    expect(shownChat()).toBe("lead");
  });

  it("opens a row with a click, and the arrows only move over them", async () => {
    await start();
    fireEvent.click(title());
    const tree = screen.getByRole("tree");
    const picked = useAgentPlace.getState().picked;
    act(() => tree.focus());
    fireEvent.keyDown(tree, { key: "ArrowDown" });
    fireEvent.keyDown(tree, { key: "ArrowDown" });
    expect(useAgentPlace.getState().picked).toBe(picked);
    expect(screen.getByRole("tree")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("treeitem", { name: /Menu page/ }));
    await waitFor(() => expect(useAgentPlace.getState().picked).toBe("task:7"));
    expect(screen.queryByRole("tree")).toBeNull();
  });

  it("leaves the other conversations, a new one and the search a click away", async () => {
    await start();
    fireEvent.click(title());
    fireEvent.click(screen.getByRole("button", { name: "Find a conversation" }));
    expect(screen.getByRole("textbox", { name: "Find a conversation" })).toBeInTheDocument();
    press("one");
    expect(await screen.findByLabelText("Message one")).toBeInTheDocument();
    expect(shownChat()).toBe("session:one");
  });
});

describe("a side page", () => {
  it("takes turns with the conversation while the tab shows what it belongs to", async () => {
    await setup();
    disposers.push(
      registerAgentSide({
        id: "comments",
        title: "Comments",
        covers: (input) => input.kind === "design",
        component: () => <p>Say it here</p>,
        Tools: () => <button type="button">Resolve all</button>,
        useCount: () => 3,
      }),
    );
    press("one");
    await screen.findByLabelText("Message one");
    expect(screen.queryByRole("radio", { name: "Comments 3" })).toBeNull();
    act(() => {
      editor.active = { kind: "design", key: "d" };
      editor.listeners.forEach((l) => l());
    });
    fireEvent.click(screen.getByRole("radio", { name: "Comments 3" }));
    expect(screen.getByText("Say it here")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resolve all" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Lead" }));
    expect(screen.queryByText("Say it here")).toBeNull();
  });
});

describe("sessions other apps recorded", () => {
  const external = (sessionId: string, over: Partial<ExternalSession> = {}): ExternalSession => ({
    provider: "claude",
    worktree: null,
    sessionId,
    title: sessionId,
    cwd: null,
    updatedMs: NOW - DAY,
    createdMs: null,
    inUse: false,
    forkable: true,
    ...over,
  });
  const open = async (...all: ExternalSession[]) => {
    await setup(inOrder("one"));
    act(() => useAgents.setState({ external: all }));
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
  };

  it("are listed with the finished ones, and imported from their page or with Enter", async () => {
    await open(external("From terminal"));
    expect(ensureExternalSessions).toHaveBeenCalled();
    press("From terminal");
    expect(importExternalSessions).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Import and Open" }));
    expect(importExternalSessions).toHaveBeenCalledExactlyOnceWith([
      { provider: "claude", sessionId: "From terminal", title: "From terminal" },
    ]);
    fireEvent.keyDown(tree(), { key: "Enter" });
    expect(importExternalSessions).toHaveBeenCalledTimes(2);
  });

  it("are forked when another app has them open", async () => {
    await open(external("Shared", { inUse: true, cwd: "/elsewhere" }));
    press("Shared");
    fireEvent.keyDown(tree(), { key: "Enter" });
    expect(forkExternalSessions).toHaveBeenCalledWith([
      { provider: "claude", sessionId: "Shared", cwd: "/elsewhere", title: "Shared" },
    ]);
    expect(importExternalSessions).not.toHaveBeenCalled();
  });

  it("offer only importing in their menu", async () => {
    await open(external("From terminal"));
    context("From terminal");
    expect(screen.getByRole("menuitem", { name: /^Import and Open/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /^Delete/ })).toBeNull();
  });
});

describe("open conversation tabs", () => {
  const strip = () => screen.queryByRole("tablist", { name: "Open conversations" });
  const tabs = () =>
    within(strip()!)
      .getAllByRole("tab")
      .map((tab) => tab.textContent?.trim());

  it("shows no tabs for one conversation, then the open ones in the order they were opened", async () => {
    await setup();
    press("two");
    await screen.findByLabelText("Message two");
    expect(strip()).toBeNull();
    press("four");
    press("one");
    await screen.findByLabelText("Message one");
    expect(tabs()).toEqual(["two", "four", "one"]);
    expect(within(strip()!).getByRole("tab", { selected: true })).toHaveTextContent("one");
  });

  it("switches the conversation from a tab", async () => {
    await setup();
    press("two");
    press("three");
    await screen.findByLabelText("Message three");
    fireEvent.click(within(strip()!).getByRole("tab", { name: /two/ }));
    await waitFor(() => expect(shownChat()).toBe("session:two"));
    expect(selected()).toEqual(["two"]);
  });

  it("shows the next tab when the shown one closes, and the last one stays", async () => {
    await setup();
    for (const id of ["one", "two", "three"]) press(id);
    await screen.findByLabelText("Message three");
    fireEvent.click(within(strip()!).getByRole("tab", { name: /two/ }));
    await waitFor(() => expect(shownChat()).toBe("session:two"));
    const close = (name: RegExp) =>
      fireEvent.click(
        within(within(strip()!).getByRole("tab", { name }).parentElement!).getByRole("button", { name: "Close Tab" }),
      );
    close(/two/);
    await waitFor(() => expect(shownChat()).toBe("session:three"));
    expect(tabs()).toEqual(["one", "three"]);
    close(/one/);
    await waitFor(() => expect(strip()).toBeNull());
    expect(shownChat()).toBe("session:three");
  });
});

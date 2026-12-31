import { conversationOf } from "@/test/conversation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { AgentChange, AgentEntry, AgentEvent, AgentRecoveryReport, AgentTask } from "@/bindings";
import { ContextMenuHost } from "@/ui";
import { disableRemote, enableRemote } from "@/platform/remote";
import { useProject } from "@/platform/project";
import { useContributions, type EditorInput, type OpenEditorTab } from "@/workbench/contributions";
import { AgentsStatus } from "./AgentsStatus";
import { AgentsView } from "./AgentsView";
import { TaskStatusMark } from "./TaskStatusMark";
import { activate } from "./index";
import { groupTasks, isInterrupted, isWaitingForNetwork, taskGroupStatus } from "./model";
import { SessionComposer } from "./session/SessionComposer";
import { LiveStep, WorkingRow } from "./session/WorkingRow";
import { Entry } from "./session/messages";
import {
  connect,
  composerDraft,
  updateComposer,
  disconnect,
  markVisible,
  resetRecoveryState,
  trackNetworkOnline,
  useAgents,
} from "./store";

const backend = vi.hoisted(() => ({
  active: null as EditorInput | null,
  tabs: [] as OpenEditorTab[],
  channel: null as { onmessage: (event: AgentEvent) => void } | null,
  subscribeCalls: 0,
  tasks: [] as AgentTask[],
  entries: [] as AgentEntry[],
  report: {
    instanceId: "inst-1",
    firstReconcile: true,
    autoResumed: [],
    interrupted: [],
  } as AgentRecoveryReport,
  notify: vi.fn(),
  expire: vi.fn(),
  openInput: vi.fn(),
  closeInput: vi.fn(),
  showToolWindow: vi.fn(),
  resumeTask: vi.fn(async (_task: string) => ({
    status: "ok" as const,
    data: null,
  })),
  resumeAll: vi.fn(async () => ({
    status: "ok" as const,
    data: [] as string[],
  })),
  dismissInterrupted: vi.fn(async (_task: string) => ({
    status: "ok" as const,
    data: null,
  })),
  markRead: vi.fn(async (_task: string) => ({
    status: "ok" as const,
    data: null,
  })),
  setRecoveryWindow: vi.fn(async (_task: string, _minutes: number | null) => ({
    status: "ok" as const,
    data: null,
  })),
  pokeNetwork: vi.fn(async () => ({ status: "ok" as const, data: null })),
  backgroundOutput: vi.fn(),
  cancel: vi.fn(async (_task: string) => ({ status: "ok" as const, data: null })),
  prompt: vi.fn(async (_task: string, _prompt: unknown, _now: boolean) => ({
    status: "ok" as const,
    data: null,
  })),
}));

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage = () => {};
  },
}));

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async () => () => {},
  }),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ listen: async () => () => {} }),
}));

vi.mock("@/platform/ipc", async (original) => {
  const actual = await original<typeof import("@/platform/ipc")>();
  return {
    ...actual,
    isTauri: () => true,
    commands: {
      ...actual.commands,
      agentSubscribe: async (channel: typeof backend.channel) => {
        backend.subscribeCalls += 1;
        backend.channel = channel;
        return { status: "ok", data: backend.tasks };
      },
      agentProviders: async () => ({ status: "ok", data: [] }),
      agentChanges: async () => ({ status: "ok", data: [] }),
      agentGroupedChanges: async () => ({
        status: "ok",
        data: { uncommitted: [], commits: [] },
      }),
      get agentConversation(): ReturnType<typeof conversationOf> {
        return conversationOf(this.agentEntries);
      },
      agentEntries: async () => ({ status: "ok", data: backend.entries }),
      agentCommands: async () => ({ status: "ok", data: [] }),
      vcsRemotes: async () => ({ status: "ok", data: [] }),
      agentReconcileInterrupted: async () => ({
        status: "ok",
        data: backend.report,
      }),
      agentResumeTask: (task: string) => backend.resumeTask(task),
      agentResumeAllInterrupted: () => backend.resumeAll(),
      agentDismissInterrupted: (task: string) => backend.dismissInterrupted(task),
      agentMarkRead: (task: string) => backend.markRead(task),
      agentSetRecoveryWindow: (task: string, minutes: number | null) => backend.setRecoveryWindow(task, minutes),
      agentPokeNetwork: () => backend.pokeNetwork(),
      agentCancel: (task: string) => backend.cancel(task),
      agentPrompt: (task: string, prompt: unknown, now: boolean) => backend.prompt(task, prompt, now),
      agentBackgroundOutput: (task: string, id: string, from: number | null) =>
        backend.backgroundOutput(task, id, from),
    },
  };
});

vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  editorService: () => ({
    openInput: backend.openInput,
    closeInput: backend.closeInput,
    activeInput: () => backend.active,
    openTabs: () => backend.tabs,
  }),
  toolWindowService: () => ({ show: backend.showToolWindow }),
  notifications: () => ({ notify: backend.notify, expire: backend.expire }),
}));

function makeTask(id: string, overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    id,
    title: `Task ${id}`,
    status: "ready",
    provider: "claude",
    isolation: "local",
    model: null,
    cwd: "/project",
    branch: null,
    base: null,
    baseCommit: null,
    error: null,
    createdMs: 1000,
    updatedMs: 2000,
    config: [],
    commands: [],
    usage: null,
    queue: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  disconnect();
  resetRecoveryState();
  disableRemote();
  useProject.setState({ project: { root: "/project", name: "project", trusted: true } } as never);
  backend.subscribeCalls = 0;
  backend.tasks = [];
  backend.entries = [];
  backend.report = {
    instanceId: "inst-1",
    firstReconcile: true,
    autoResumed: [],
    interrupted: [],
  };
});

afterEach(() => {
  disconnect();
  resetRecoveryState();
  disableRemote();
  vi.restoreAllMocks();
});

it("refreshes the open conversation in place and ignores the old subscription", async () => {
  backend.tasks = [makeTask("current")];
  await connect();
  const previous = backend.channel!;
  updateComposer("current", { text: "unsent" });
  const positions = useAgents.getState().scrollPositions;
  useAgents.setState({ docked: "current" });
  backend.entries = [{ type: "user", text: "during outage", attachments: [] }];
  backend.tasks = [makeTask("current", { title: "fresh" })];
  await connect(new AbortController().signal);
  await vi.waitFor(() => expect(useAgents.getState().entries.get("current")).toEqual(backend.entries));
  previous.onmessage({
    type: "task",
    task: makeTask("current", { title: "stale" }),
  });
  expect(useAgents.getState().tasks.get("current")?.title).toBe("fresh");
  backend.channel!.onmessage({
    type: "task",
    task: makeTask("current", { title: "live" }),
  });
  expect(useAgents.getState().tasks.get("current")?.title).toBe("live");
  expect(useAgents.getState().docked).toBe("current");
  expect(useAgents.getState().scrollPositions).toBe(positions);
  expect(composerDraft("current").text).toBe("unsent");
  expect(backend.resumeTask).not.toHaveBeenCalled();
});

describe("interrupted task grouping", () => {
  it("groups Interrupted above Ready to Review", () => {
    const ready = makeTask("ready-1", { updatedMs: 5000 });
    const intr = makeTask("intr-1", {
      updatedMs: 3000,
      interrupted: { reason: "windowClose", atMs: 3000 },
    });
    const running = makeTask("run-1", { status: "running", updatedMs: 1000 });

    expect(isInterrupted(intr)).toBe(true);
    expect(isInterrupted(ready)).toBe(false);
    expect(taskGroupStatus(intr)).toBe("interrupted");

    const groups = groupTasks([ready, intr, running]);
    expect(groups.map((g) => g.label)).toEqual(["Running", "Interrupted", "Ready to Review"]);
  });
});

describe("sidebar, tab dot, and status bar indicators for closed chat tabs", () => {
  it("lists an interrupted session with its dot, the stripe count, and the status bar count", async () => {
    const intr = makeTask("t-intr", {
      title: "Migrate OAuth",
      unread: true,
      interrupted: { reason: "windowClose", atMs: Date.now() - 60_000 },
    });
    backend.tasks = [intr];
    backend.report = {
      instanceId: "inst-1",
      firstReconcile: false,
      autoResumed: [],
      interrupted: ["t-intr"],
    };
    await connect();
    expect(useAgents.getState().unread.has("t-intr")).toBe(true);

    const dispose = activate();
    try {
      await vi.waitFor(() => expect(useAgents.getState().loaded).toBe(true));
      const useBadge = useContributions.getState().toolWindows.get("agents")!.useBadge!;
      function Badge() {
        return <span data-testid="sidebar-badge">{useBadge()}</span>;
      }
      render(
        <>
          <AgentsView />
          <AgentsStatus />
          <TaskStatusMark task="t-intr" />
          <Badge />
          <ContextMenuHost />
        </>,
      );

      expect(screen.getByText("Migrate OAuth")).toBeInTheDocument();
      // Its row says why it wants a look, on top of the others.
      expect(screen.getByText("interrupted")).toBeInTheDocument();
      expect(screen.getByTestId("sidebar-badge")).toHaveTextContent("1");
      expect(screen.getByRole("button", { name: /1 interrupted/i })).toBeInTheDocument();

      // Viewing the task clears unread and syncs agentMarkRead, while badge stays 1 until resumed/dismissed.
      let hide!: () => void;
      act(() => {
        hide = markVisible("t-intr");
      });
      expect(backend.markRead).toHaveBeenCalledWith("t-intr");
      expect(screen.getByTestId("sidebar-badge")).toHaveTextContent("1");
      hide();

      // Resume from the row's menu triggers agentResumeTask.
      fireEvent.contextMenu(screen.getByText("Migrate OAuth"));
      fireEvent.click(screen.getByRole("menuitem", { name: /^Resume/ }));
      await vi.waitFor(() => expect(backend.resumeTask).toHaveBeenCalledWith("t-intr"));
    } finally {
      act(dispose);
    }
  });

  it("marks background work of a ready task without counting it as running", async () => {
    backend.tasks = [
      makeTask("bg-1", {
        title: "Build watcher",
        background: [
          {
            id: "b1",
            kind: "local_bash",
            description: "sleep 900",
            startedMs: Date.now(),
          },
        ],
      }),
    ];
    await connect();
    const dispose = activate();
    try {
      await vi.waitFor(() => expect(useAgents.getState().loaded).toBe(true));
      render(
        <>
          <AgentsView />
          <AgentsStatus />
        </>,
      );

      expect(screen.getByText("Build watcher")).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "Waiting" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /1 in background/i })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /1 running/i })).not.toBeInTheDocument();
    } finally {
      act(dispose);
    }
  });
});

describe("background command output", () => {
  const command = { id: "b1", kind: "local_bash", description: "npm run watch", startedMs: 1000, hasOutput: true };
  const other = { id: "m1", kind: "monitor", description: "Watch the deploy", startedMs: 1000 };
  const composer = (task: AgentTask) => (
    <SessionComposer
      task={task}
      drafts={{ current: new Map() }}
      focusRequest={0}
      focusRoot={{ current: null }}
      entries={[]}
      changes={null}
      commits={[]}
      onOpenChanges={() => {}}
      onOpenSubagent={() => {}}
    />
  );
  const ok = (text: string, end: number, reset: boolean) => ({ status: "ok", data: { text, end, reset } });

  it("opens below its row, grows while the command runs, and stays when it ends", async () => {
    vi.useFakeTimers();
    try {
      const task = makeTask("t1", { background: [command] });
      const { rerender } = render(composer(task));
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(backend.backgroundOutput).not.toHaveBeenCalled();

      backend.backgroundOutput.mockResolvedValueOnce(ok("one\n", 4, true));
      const row = screen.getByRole("button", { name: "npm run watch" });
      await act(async () => fireEvent.click(row));
      expect(row).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByLabelText("Output")).toHaveTextContent("one");

      backend.backgroundOutput.mockResolvedValueOnce(ok("\x1b[32mtwo\x1b[0m\n", 8, false));
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(backend.backgroundOutput).toHaveBeenLastCalledWith("t1", "b1", 4);
      expect(screen.getByLabelText("Output").textContent).toBe("one\ntwo\n");

      backend.backgroundOutput.mockResolvedValue(ok("one\ntwo\nend\n", 12, true));
      await act(async () => rerender(composer({ ...task, background: [] })));
      expect(screen.getByLabelText("Output")).toHaveTextContent("end");
      expect(screen.getByText("Finished")).toBeInTheDocument();
      const reads = backend.backgroundOutput.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(backend.backgroundOutput).toHaveBeenCalledTimes(reads);

      fireEvent.click(screen.getByRole("button", { name: "npm run watch" }));
      expect(screen.queryByText("npm run watch")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when the output can't be read, and leaves rows without one alone", async () => {
    backend.backgroundOutput.mockResolvedValue({ status: "error", error: { kind: "notFound", message: "gone" } });
    render(composer(makeTask("t1", { background: [command, other] })));
    fireEvent.click(screen.getByRole("button", { expanded: false, name: /background/i }));
    expect(screen.queryByRole("button", { name: "Watch the deploy" })).not.toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "npm run watch" })));
    expect(screen.getByText("The output isn't available")).toBeInTheDocument();
  });
});

describe("reopen balloons, remote daemon restart detection, and browser online wake", () => {
  it("surfaces interrupted & auto-resumed balloons on first reconcile and suppresses duplicates on client Wi-Fi reconnect", async () => {
    backend.tasks = [makeTask("t1", { interrupted: { reason: "restart", atMs: 1000 } })];
    backend.report = {
      instanceId: "daemon-1",
      firstReconcile: true,
      autoResumed: ["t-auto"],
      interrupted: ["t1"],
    };
    await connect();
    await vi.waitFor(() => expect(backend.notify).toHaveBeenCalledTimes(2));
    expect(backend.notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Resuming 1 interrupted agent task" }),
    );
    expect(backend.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "1 agent task was interrupted" }));

    // Reconnecting to the SAME daemon instance (e.g. 30m Wi-Fi drop) shows zero duplicate balloons.
    backend.notify.mockClear();
    backend.report = {
      instanceId: "daemon-1",
      firstReconcile: false,
      autoResumed: [],
      interrupted: ["t1"],
    };
    await connect();
    await new Promise((r) => setTimeout(r, 10));
    expect(backend.notify).not.toHaveBeenCalled();

    // Remote session: first attach records daemon-1, client Wi-Fi reconnect sees daemon-1 (silent),
    // then remote host reboot spawns daemon-2 and surfaces the remote restart balloon!
    enableRemote({
      target: { kind: "ssh", config: "prod" },
      root: "/project",
      host: "prod",
      os: "linux",
      commands: [],
    });
    backend.notify.mockClear();
    backend.report = {
      instanceId: "daemon-1",
      firstReconcile: false,
      autoResumed: [],
      interrupted: ["t1"],
    };
    await connect();
    await new Promise((r) => setTimeout(r, 10));
    expect(backend.notify).not.toHaveBeenCalled();

    backend.report = {
      instanceId: "daemon-2",
      firstReconcile: true,
      autoResumed: [],
      interrupted: ["t1"],
    };
    await connect();
    await vi.waitFor(() =>
      expect(backend.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Remote host restarted — 1 agent task was interrupted",
        }),
      ),
    );
  });

  it("pokes backend network probe immediately when browser online fires with a Waiting for network task", async () => {
    const waiting = makeTask("net-1", {
      status: "running",
      retry: {
        attempt: 2,
        maxRetries: null,
        retryAtMs: Date.now() + 30_000,
        error: "offline",
        deadlineMs: Date.now() + 3_600_000,
      },
    });
    expect(isWaitingForNetwork(waiting)).toBe(true);
    backend.tasks = [waiting];
    backend.report = {
      instanceId: "inst-1",
      firstReconcile: false,
      autoResumed: [],
      interrupted: [],
    };
    await connect();
    const off = trackNetworkOnline();
    try {
      window.dispatchEvent(new Event("online"));
      await vi.waitFor(() => expect(backend.pokeNetwork).toHaveBeenCalledOnce());
    } finally {
      off();
    }
  });
});

function renderComposer(task: AgentTask, entries: AgentEntry[] = [], changes: AgentChange[] | null = null) {
  return render(
    <SessionComposer
      task={task}
      focusRequest={0}
      focusRoot={{ current: null }}
      entries={entries}
      changes={changes}
      commits={[]}
      drafts={{ current: new Map() }}
      onOpenChanges={() => {}}
      onOpenSubagent={() => {}}
    />,
  );
}

describe("inline recovery cards and RecoveryTurnDivider pill", () => {
  it("renders InterruptedBanner with Resume, Dismiss, and per-session recovery window picker", async () => {
    const intr = makeTask("b1", {
      interrupted: { reason: "quit", atMs: Date.now() - 120_000 },
      recoveryWindowMins: 60,
    });
    useAgents.setState({ tasks: new Map([["b1", intr]]) });
    const focusRoot = { current: null };
    render(
      <SessionComposer
        task={intr}
        focusRequest={0}
        focusRoot={focusRoot}
        entries={[]}
        changes={null}
        commits={[]}
        drafts={{ current: new Map() }}
        onOpenChanges={() => {}}
        onOpenSubagent={() => {}}
      />,
    );

    expect(screen.getByText(/Interrupted when OpenIDEA quit\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Session recovery window" })).toHaveTextContent("1h window");

    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await vi.waitFor(() => expect(backend.resumeTask).toHaveBeenCalledWith("b1"));

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await vi.waitFor(() => expect(backend.dismissInterrupted).toHaveBeenCalledWith("b1"));
  });

  it("renders WaitingForNetworkBanner + WorkingRow status and supports Resume Now and Stop", async () => {
    const now = Date.now();
    const netTask = makeTask("n1", {
      status: "running",
      retry: {
        attempt: 3,
        maxRetries: null,
        retryAtMs: now + 25_000,
        error: "ENOTFOUND api.anthropic.com",
        deadlineMs: now + 50 * 60_000,
      },
    });
    useAgents.setState({ tasks: new Map([["n1", netTask]]) });
    const focusRoot = { current: null };
    render(
      <>
        <WorkingRow task={netTask} entries={[]} subagent={null} />
        <SessionComposer
          task={netTask}
          focusRequest={0}
          focusRoot={focusRoot}
          entries={[]}
          changes={null}
          commits={[]}
          drafts={{ current: new Map() }}
          onOpenChanges={() => {}}
          onOpenSubagent={() => {}}
        />
      </>,
    );

    expect(screen.getByText("Waiting for network connection…")).toBeInTheDocument();
    expect(screen.getByText(/^retrying in \d+s$/)).toBeInTheDocument();
    expect(screen.getByText(/^Automatic retries stop in 4\dm/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Automatic retry window" })).toHaveAttribute("aria-valuenow", "83");
    // WorkingRow is a status too; the card's own announcement is the other one.
    expect(screen.getAllByRole("status").map((el) => el.textContent)).toContainEqual(
      expect.stringMatching(/^Connection lost, retrying in \d+s$/),
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry Now" }));
    await vi.waitFor(() => expect(backend.resumeTask).toHaveBeenCalledWith("n1"));

    fireEvent.click(screen.getAllByRole("button", { name: "Stop" })[0]!);
    await vi.waitFor(() => expect(backend.cancel).toHaveBeenCalledWith("n1"));
  });

  it("does not put the ticking retry countdown in the network banner status live region", async () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const netTask = makeTask("n-live", {
        status: "running",
        retry: {
          attempt: 3,
          maxRetries: null,
          retryAtMs: now + 25_000,
          error: "ENOTFOUND api.anthropic.com",
          deadlineMs: now + 50 * 60_000,
        },
      });
      useAgents.setState({ tasks: new Map([["n-live", netTask]]) });
      render(
        <SessionComposer
          task={netTask}
          focusRequest={0}
          focusRoot={{ current: null }}
          entries={[]}
          drafts={{ current: new Map() }}
          changes={null}
          commits={[]}
          onOpenChanges={() => {}}
          onOpenSubagent={() => {}}
        />,
      );

      const visible = screen.getByText(/^retrying in \d+s$/);
      expect(visible).toBeInTheDocument();
      const visibleBefore = visible.textContent;
      const statuses = screen.getAllByRole("status");
      const announced = statuses.map((el) => el.textContent);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      expect(screen.getByText(/^retrying in \d+s$/).textContent).not.toBe(visibleBefore);
      expect(screen.getAllByRole("status").map((el) => el.textContent)).toEqual(announced);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the retry number during backoff and offers Retry once Cursor keeps failing", async () => {
    const task = makeTask("cursor-retry", {
      provider: "cursor",
      status: "running",
      retry: {
        attempt: 2,
        maxRetries: 3,
        retryAtMs: Date.now() + 15_000,
        error: null,
      },
    });
    const view = render(<WorkingRow task={task} entries={[]} subagent={null} />);
    expect(screen.getByText(/retrying in .*s \(attempt 2\/3\)/)).toBeVisible();
    const paused = {
      ...task,
      status: "ready" as const,
      retry: null,
      interrupted: { reason: "cursorCapacity" as const, atMs: Date.now() },
    };
    useAgents.setState({ tasks: new Map([[paused.id, paused]]) });
    view.rerender(
      <SessionComposer
        task={paused}
        focusRequest={0}
        focusRoot={{ current: null }}
        entries={[]}
        changes={null}
        commits={[]}
        drafts={{ current: new Map() }}
        onOpenChanges={() => {}}
        onOpenSubagent={() => {}}
      />,
    );
    expect(screen.getByText("Cursor requests kept failing. Automatic retries have stopped.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await vi.waitFor(() => expect(backend.resumeTask).toHaveBeenCalledWith(paused.id));
  });

  it("says what an interruption kept safe", () => {
    const intr = makeTask("safe", {
      isolation: "worktree",
      cwd: "/wt/safe",
      interrupted: { reason: "restart", atMs: Date.now() - 3_600_000 },
    });
    useAgents.setState({ tasks: new Map([[intr.id, intr]]) });
    const change: AgentChange = {
      path: "/wt/safe/a.ts",
      relPath: "a.ts",
      kind: "modified",
      added: 1,
      removed: 0,
      oldPath: null,
      repo: null,
    };
    renderComposer(intr, [], [change, { ...change, path: "/wt/safe/b.ts" }, { ...change, path: "/wt/safe/c.ts" }]);
    const card = screen.getByText("Interrupted when OpenIDEA restarted.").closest('[role="status"]');
    expect(card).toHaveTextContent("1h");
    expect(card).toHaveTextContent("3 changed files are kept in the worktree");
  });

  it("shows a failed task's error as an alert and retries its last message", async () => {
    const failed = makeTask("f1", {
      status: "failed",
      error: "ENOENT: open '~/.gemini/settings.json'\nat line 2",
    });
    useAgents.setState({ tasks: new Map([[failed.id, failed]]) });
    const entries: AgentEntry[] = [
      {
        type: "user",
        text: "Upgrade EF Core",
        attachments: [],
        images: [],
        sentMs: 1,
        doneMs: 2,
        steered: false,
      } as AgentEntry,
      {
        type: "error",
        message: "ENOENT: open '~/.gemini/settings.json'\nat line 2",
      },
    ];
    renderComposer(failed, entries);
    const card = screen.getAllByRole("alert").find((el) => el.textContent?.includes("stopped with an error"))!;
    expect(card).toHaveTextContent("claude stopped with an error");
    expect(card).toHaveTextContent("ENOENT: open '~/.gemini/settings.json'");
    expect(card).not.toHaveTextContent("at line 2");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await vi.waitFor(() =>
      expect(backend.prompt).toHaveBeenCalledWith("f1", { text: "Upgrade EF Core", files: [], images: [] }, false),
    );
  });

  it("tells when a usage limit resets and opens the model picker to switch", () => {
    const resetsMs = Date.now() + 2 * 3_600_000 + 10 * 60_000;
    const limited = makeTask("l1", {
      status: "limited",
      resetsMs,
      model: "opus",
      config: [
        {
          id: "model",
          name: "Model",
          description: null,
          category: "model",
          current: "opus",
          values: [
            { value: "opus", name: "Opus", description: null },
            { value: "sonnet", name: "Sonnet", description: null },
          ],
          via: "option",
        },
      ],
    });
    useAgents.setState({ tasks: new Map([[limited.id, limited]]) });
    renderComposer(limited);
    expect(screen.getByText("claude usage limit reached")).toBeInTheDocument();
    expect(screen.getByText(/^Your limit resets at .+, in 2h \d\dm\.$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Switch Model…" }));
    expect(screen.getByRole("button", { name: "Model" })).toHaveAttribute("aria-expanded", "true");
  });

  it("removes the usage limit card once its window has reset", () => {
    vi.useFakeTimers();
    try {
      const limited = makeTask("l2", { status: "limited", resetsMs: Date.now() + 60_000 });
      useAgents.setState({ tasks: new Map([[limited.id, limited]]) });
      renderComposer(limited);
      expect(screen.getByText("claude usage limit reached")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.queryByText("claude usage limit reached")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a live last-activity heartbeat once a running turn is quiet for at least a minute and clears it on streamed updates", () => {
    const now = Date.now();
    const task = makeTask("heartbeat", { status: "running" });
    const entries: AgentEntry[] = [
      { type: "user", text: "run suite", attachments: [], sentMs: now - 30 * 60_000, doneMs: null },
      { type: "agent", text: "step 1 done", sentMs: now - 4 * 60_000 },
    ];
    const view = render(<WorkingRow task={task} entries={entries} subagent={null} revision={1} />);
    expect(screen.getByText("Updated 4m ago")).toBeVisible();

    // Advancing revision marks fresh streaming activity now, hiding the stale heartbeat.
    view.rerender(<WorkingRow task={task} entries={entries} subagent={null} revision={2} />);
    expect(screen.queryByText(/Updated .* ago/)).toBeNull();

    // A short active run (< 1m idle) never shows the heartbeat.
    const activeEntries: AgentEntry[] = [
      { type: "user", text: "quick", attachments: [], sentMs: now - 45_000, doneMs: null },
      { type: "agent", text: "working", sentMs: now - 10_000 },
    ];
    view.rerender(
      <WorkingRow
        task={makeTask("fast", { status: "running" })}
        entries={activeEntries}
        subagent={null}
        revision={1}
      />,
    );
    expect(screen.queryByText(/Updated .* ago/)).toBeNull();
  });

  it("shows the heartbeat on the live step while the step stands in for the working row", () => {
    const now = Date.now();
    const task = makeTask("heartbeat-step", { status: "running" });
    const step = { type: "thought", text: "Planning", startedMs: now - 5 * 60_000 } as AgentEntry & { type: "thought" };
    const entries: AgentEntry[] = [
      { type: "user", text: "run suite", attachments: [], sentMs: now - 30 * 60_000, doneMs: null },
      { type: "agent", text: "step 1 done", sentMs: now - 4 * 60_000 },
      step,
    ];
    useAgents.setState({ entries: new Map([["k", entries]]), entryRevisions: new Map([["k", 1]]) });
    render(<LiveStep task={task} entry={step} sessionKey="k" />);
    expect(screen.getByText("Updated 4m ago")).toBeVisible();

    act(() => useAgents.setState({ entryRevisions: new Map([["k", 2]]) }));
    expect(screen.queryByText(/Updated .* ago/)).toBeNull();
  });

  it("renders synthetic recovery User entries as a compact separator pill instead of a chat bubble", () => {
    const t = makeTask("m1");
    const recoveryEntry: AgentEntry = {
      type: "user",
      text: "The previous turn was interrupted because the project window was closed.",
      attachments: [],
      images: [],
      sentMs: 1_700_000_000_000,
      doneMs: null,
      steered: false,
      recovery: "windowClose",
    };
    render(
      <Entry
        index={0}
        task={t}
        entry={recoveryEntry}
        turn={1}
        turnCount={2}
        working={false}
        onOpenSubagent={() => {}}
        onDiagramDrawn={() => {}}
      />,
    );

    expect(screen.getByRole("separator")).toHaveTextContent("Resumed after window close");
    expect(screen.queryByText(/The previous turn was interrupted because/)).not.toBeInTheDocument();
  });
});

describe("remote session & transport switch re-subscription", () => {
  it("re-subscribes agentSubscribe on SSH <-> P2P transport switch, same-location reconnect, and remote <-> local switch with the same root", async () => {
    enableRemote({
      target: { kind: "ssh", config: "devbox" },
      root: "/project",
      host: "devbox",
      os: "linux",
      commands: [],
    });
    backend.tasks = [makeTask("hyperlink", { status: "running" })];
    backend.report = { instanceId: "daemon-1", firstReconcile: false, autoResumed: [], interrupted: [] };

    const dispose = activate();
    try {
      await vi.waitFor(() => expect(useAgents.getState().tasks.get("hyperlink")?.status).toBe("running"));
      expect(backend.subscribeCalls).toBe(1);
      const sshChannel = backend.channel!;

      // Simulate `switchRemoteTransport` (SSH -> P2P iroh on the same host and project root):
      // `attachRemote` calls `enableRemote(nextSession)` before updating `useProject.project`.
      enableRemote({
        target: { kind: "iroh", host: "peer-1" },
        root: "/project",
        host: "devbox",
        os: "linux",
        commands: [],
      });
      // An unrelated settings update mid-attach must not prematurely re-subscribe before `project` updates.
      useProject.setState({ settings: {} as never });
      expect(backend.subscribeCalls).toBe(1);

      backend.tasks = [makeTask("hyperlink", { status: "ready" })];
      useProject.setState({ project: { root: "/project", name: "project", trusted: true } as never });

      await vi.waitFor(() => expect(backend.subscribeCalls).toBe(2));
      await vi.waitFor(() => expect(useAgents.getState().tasks.get("hyperlink")?.status).toBe("ready"));
      const irohChannel = backend.channel!;
      expect(irohChannel).not.toBe(sshChannel);

      // Live events (such as a newly started automation run) arrive on the new transport channel,
      // while stale events on the replaced SSH channel are ignored.
      irohChannel.onmessage({ type: "task", task: makeTask("auto-run-4", { status: "running" }) });
      expect(useAgents.getState().tasks.get("auto-run-4")?.status).toBe("running");
      sshChannel.onmessage({ type: "task", task: makeTask("stale-ssh", { status: "running" }) });
      expect(useAgents.getState().tasks.has("stale-ssh")).toBe(false);

      // Re-connecting to the same remote location (`connectRemote` replacing the underlying connection)
      // creates a fresh RemoteSession object and must also re-subscribe.
      enableRemote({
        target: { kind: "iroh", host: "peer-1" },
        root: "/project",
        host: "devbox",
        os: "linux",
        commands: [],
      });
      useProject.setState({ project: { root: "/project", name: "project", trusted: true } as never });
      await vi.waitFor(() => expect(backend.subscribeCalls).toBe(3));

      // Switching from remote `/project` to local `/project` (same root string) must also re-subscribe.
      disableRemote();
      useProject.setState({ project: { root: "/project", name: "project", trusted: true } as never });
      await vi.waitFor(() => expect(backend.subscribeCalls).toBe(4));

      // A project metadata refresh without a location, session, or trust change must not re-subscribe.
      useProject.setState({ project: { root: "/project", name: "project", trusted: true, unity: null } as never });
      await new Promise((r) => setTimeout(r, 10));
      expect(backend.subscribeCalls).toBe(4);
    } finally {
      dispose();
    }
  });
});

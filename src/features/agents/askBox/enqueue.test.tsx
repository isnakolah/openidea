import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentChange, AgentTask, ProjectInfo } from "@/bindings";
import { useProject } from "@/platform/project";
import { HOME, composerDraft, updateComposer, useAgents } from "../store";
import { emptyDraft } from "../composerModel";
import { enqueue, pruneQueuedAsks, useQueuedAsks } from "./enqueue";
import { QueuedAskRow } from "./QueuedAsk";

const backend = vi.hoisted(() => ({ prompt: vi.fn(), unqueue: vi.fn(), create: vi.fn(), openInput: vi.fn() }));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  commands: { agentPrompt: backend.prompt, agentUnqueue: backend.unqueue, agentCreate: backend.create },
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  editorService: () => ({
    openInput: backend.openInput,
    closeInput: async () => true,
    openTabs: () => [{ input: { kind: "agent-session", key: "s", data: { task: "t" } } }],
    activeInput: () => null,
    activePath: () => null,
  }),
  toolWindowService: () => ({ show: vi.fn(), isVisible: () => true }),
}));

const ROOT = "/w";
const FILE = `${ROOT}/src/ApplicationUser.cs`;
const ok = { status: "ok" as const, data: null };
const context = [{ label: "ApplicationUser.cs:30–33", path: FILE, startLine: 30, endLine: 33 }];

const task = (id: string, status: AgentTask["status"], updatedMs = 1) =>
  ({ id, status, cwd: ROOT, projectRoot: ROOT, provider: "claude", queue: [], updatedMs }) as unknown as AgentTask;

function setup(tasks: AgentTask[], lastComposer = tasks[0]?.id ?? HOME) {
  useProject.setState({ project: { root: ROOT, trusted: true, workspace: null } as unknown as ProjectInfo });
  useAgents.setState({
    tasks: new Map(tasks.map((t) => [t.id, t])),
    providers: [{ id: "claude", name: "Claude" } as never],
    composers: new Map(),
    docked: null,
    homeOpen: false,
    lastComposer,
    changes: new Map(),
    turnChanges: new Map(),
    entries: new Map(),
    draft: { provider: "claude", config: {}, isolation: "local", base: null, projectRoot: null },
  });
  useQueuedAsks.setState({ byTask: new Map() });
}

beforeEach(() => {
  for (const f of Object.values(backend)) f.mockReset();
  backend.prompt.mockResolvedValue(ok);
  backend.unqueue.mockResolvedValue(ok);
});

describe("agents.enqueue", () => {
  it("sends at once to an idle chat", async () => {
    setup([task("t", "ready")]);
    await expect(enqueue({ text: "Why trim?", context, origin: "askBox" })).resolves.toEqual({
      taskId: "t",
      queued: false,
    });
    expect(backend.prompt).toHaveBeenCalledWith(
      "t",
      { text: "@src/ApplicationUser.cs:30-33\n\nWhy trim?", files: [], images: [] },
      false,
    );
    expect(useQueuedAsks.getState().byTask.size).toBe(0);
  });

  it("queues behind a busy chat with its context, and × removes it", async () => {
    setup([task("t", "running")]);
    await expect(enqueue({ text: "Why trim?", context, origin: "askBox" })).resolves.toEqual({
      taskId: "t",
      queued: true,
    });
    const text = "@src/ApplicationUser.cs:30-33\n\nWhy trim?";
    const ask = useQueuedAsks.getState().byTask.get("t")?.get(text);
    expect(ask).toEqual({ label: "ApplicationUser.cs:30–33", question: "Why trim?", seen: false });

    const queued = { id: "q1", prompt: { text, files: [], images: [] } };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<QueuedAskRow task={task("t", "running")} item={queued} ask={ask!} />));
    expect(host.textContent).toContain("Queued · sends when Claude finishes this step");
    expect(host.textContent).toContain("ApplicationUser.cs:30–33");
    expect(host.textContent).toContain("Why trim?");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Remove from queue"]')!.click());
    expect(backend.unqueue).toHaveBeenCalledWith("t", "q1");
    act(() => root.unmount());
    host.remove();
  });

  it("forgets a queued ask once it has left the queue", async () => {
    setup([task("t", "running")]);
    await enqueue({ text: "Why trim?", context, origin: "askBox" });
    const text = "@src/ApplicationUser.cs:30-33\n\nWhy trim?";
    // Not in the queue yet while the agent works: kept.
    pruneQueuedAsks(new Map([["t", task("t", "running")]]));
    expect(useQueuedAsks.getState().byTask.get("t")?.get(text)?.seen).toBe(false);
    const inQueue = { ...task("t", "running"), queue: [{ id: "q1", prompt: { text, files: [], images: [] } }] };
    pruneQueuedAsks(new Map([["t", inQueue as AgentTask]]));
    expect(useQueuedAsks.getState().byTask.get("t")?.get(text)?.seen).toBe(true);
    // Sent when the step ended (or removed).
    pruneQueuedAsks(new Map([["t", task("t", "running")]]));
    expect(useQueuedAsks.getState().byTask.size).toBe(0);
  });

  it("goes to the open session that wrote the file when asked to", async () => {
    setup([task("t", "ready"), task("w", "ready", 5)]);
    useAgents.setState({ changes: new Map([["w", [{ path: FILE } as AgentChange]]]) });
    // `w` is not open: the chat the user is in gets it.
    await enqueue({ text: "Fix", origin: "comment", preferSessionForPath: FILE });
    expect(backend.prompt.mock.calls[0]![0]).toBe("t");
  });

  it("goes on in the chat it is asked for, unless that was archived", async () => {
    setup([task("t", "ready"), task("w", "ready", 5), task("old", "archived")]);
    await enqueue({ text: "Fix", origin: "askBox", task: "w" });
    // It shows the chat the message went to; the person goes back to theirs.
    expect(useAgents.getState().docked).toBe("w");
    useAgents.setState({ docked: "t" });
    await enqueue({ text: "Fix", origin: "askBox", task: "old" });
    await enqueue({ text: "Fix", origin: "askBox", task: "gone" });
    expect(backend.prompt.mock.calls.map((c) => c[0])).toEqual(["w", "t", "t"]);
  });

  it("starts a session when there is none, keeping a New Task draft being written", async () => {
    setup([], HOME);
    backend.create.mockResolvedValue({ status: "ok", data: task("n", "starting") });
    updateComposer(HOME, emptyDraft());
    await enqueue({ text: "Why trim?", context, origin: "askBox" });
    expect(backend.create.mock.calls[0]![0]).toMatchObject({
      prompt: { text: "@src/ApplicationUser.cs:30-33\n\nWhy trim?" },
    });

    backend.create.mockReset();
    setup([], HOME);
    updateComposer(HOME, { ...emptyDraft(), text: "Draft in progress" });
    await enqueue({ text: "Why trim?", context, origin: "askBox" });
    expect(backend.create).not.toHaveBeenCalled();
    expect(composerDraft(HOME).text).toContain("Draft in progress");
    expect(composerDraft(HOME).text).toContain("Why trim?");
  });
});

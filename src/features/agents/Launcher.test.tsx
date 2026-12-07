import { beforeEach, expect, it, vi } from "vitest";
import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { AgentProvider, AgentTask, Diagnostic } from "@/bindings";
import { useProject } from "@/platform/project";
import { Launcher } from "./Launcher";
import { HOME, savedDraft, updateComposer, useAgents } from "./store";

const mocks = vi.hoisted(() => ({
  startTask: vi.fn(() => Promise.resolve()),
  openHome: vi.fn(),
  openRequest: vi.fn(),
  openReview: vi.fn(),
  diagnostics: [] as Diagnostic[],
}));
const ok = <T,>(data: T) => Promise.resolve({ status: "ok", data });
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  commands: {
    agentProviders: () => ok([]),
    agentProbe: (provider: string) =>
      ok({ provider, name: provider, version: "1.0.0", protocol: "ACP v1", error: null }),
    agentRefreshModels: (provider: string) =>
      ok({
        provider,
        config: [],
        thoughtLevels: {},
        refreshing: false,
        refreshedAtMs: 0,
        retryAtMs: null,
        error: null,
      }),
    agentCommands: () => ok([{ name: "verify", description: "Verify", hint: null, source: "skill" }]),
  },
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  maybeEditorService: () => ({ activePath: () => "/p/src/main.rs" }),
}));
vi.mock("@/editor/lsp/diagnostics", () => ({ diagnosticsFor: () => mocks.diagnostics }));
vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  startTask: mocks.startTask,
  openHome: mocks.openHome,
}));
vi.mock("./widgetActions", () => ({ openRequest: mocks.openRequest, openReview: mocks.openReview }));

const provider = { id: "fake", name: "Fake", installed: true, commands: [], config: [], source: { kind: "custom" } };
const task = (id: string, status: AgentTask["status"]) =>
  ({ id, title: `Task ${id}`, provider: "fake", status, branch: `agent/${id}-x`, updatedMs: 1 }) as AgentTask;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.diagnostics = [];
  useProject.setState({ project: { root: "/p", name: "p", isGit: false } as never });
  useAgents.setState({
    providers: [provider as unknown as AgentProvider],
    draft: savedDraft({ provider: "fake", config: {} }),
    tasks: new Map([
      ["8447", task("8447", "needsInput")],
      ["8423", task("8423", "ready")],
    ]),
    unread: new Set(["8423"]),
    entries: new Map(),
  });
  updateComposer(HOME, { text: "" });
});

it("lists what waits on the user with its one action", () => {
  const onClose = vi.fn();
  render(<Launcher anchor={createRef()} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: /#8447.*Answer/ }));
  expect(onClose).toHaveBeenCalled();
  expect(mocks.openRequest).toHaveBeenCalledWith("8447");
  fireEvent.click(screen.getByRole("button", { name: /#8423.*Review/ }));
  expect(mocks.openReview).toHaveBeenCalledWith("8423");
});

it("turns the active file's problems into a prompt, and starts with ⌘↩", () => {
  mocks.diagnostics = [
    {
      range: { start: { line: 4, col: 0 }, end: { line: 4, col: 1 } },
      severity: "error",
      message: "E0308",
      source: null,
      code: null,
    },
  ] as Diagnostic[];
  const onClose = vi.fn();
  render(<Launcher anchor={createRef()} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: /Fix the problem in main\.rs/ }));
  expect(useAgents.getState().composers.get(HOME)?.text).toBe(
    "Fix these problems in @src/main.rs:\n- @src/main.rs:5: E0308",
  );
  fireEvent.keyDown(screen.getByRole("dialog", { name: "New Task" }).firstElementChild!, {
    key: "Enter",
    metaKey: true,
  });
  expect(mocks.startTask).toHaveBeenCalledOnce();
});

it("expands to the full page", () => {
  const onClose = vi.fn();
  render(<Launcher anchor={createRef()} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Open Full Page" }));
  expect(onClose).toHaveBeenCalled();
  expect(mocks.openHome).toHaveBeenCalledOnce();
});

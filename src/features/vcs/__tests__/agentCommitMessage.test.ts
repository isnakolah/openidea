/**
 * `prepare_commit` with the real commit stores: the message the agent wrote is what the field
 * shows and what a commit would use, after the field moved to the session's changelist (whose
 * comment used to replace it).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileStatus } from "@/bindings";
import { useProject } from "@/platform/project";

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, call: vi.fn(async () => null) };
});
// The checks run commands of their own; the window opening is the workbench's.
vi.mock("../changeOps", async (original) => ({
  ...(await original<object>()),
  checkCommitChanges: vi.fn(async () => {}),
}));
vi.mock("../commitUi", async (original) => ({
  ...(await original<object>()),
  openCommit: vi.fn(),
}));

import { prepareAgentCommit, useAgentCommit } from "../agentCommit";
import { DEFAULT_LIST_ID, initialChangelists, useChangelists } from "../changelists";
import { installCommitMessages, savedDraft, useCommit } from "../commitStore";
import { useVcs } from "../store";

const file = (rel: string): FileStatus => ({
  path: `/p/${rel}`,
  relPath: rel,
  staged: null,
  unstaged: "modified",
  renamedFrom: null,
});

const request = (message: string) => ({
  provider: "Claude Code",
  changelist: "Fix the parser",
  comment: "Changes of the agent session “Fix the parser”.",
  paths: ["/p/a.txt"],
  message,
  onOutcome: vi.fn(),
});

let dispose = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  useProject.setState({ project: { root: "/p" } as never });
  useVcs.setState({ root: "/p", repo: null, roots: ["/p"], branch: null, status: [file("a.txt"), file("b.txt")] });
  useChangelists.setState({ root: "/p", loaded: true, state: initialChangelists() });
  useCommit.setState({ message: "", messageChangelist: DEFAULT_LIST_ID, checks: new Map(), amend: false });
  dispose = installCommitMessages();
});
afterEach(() => {
  dispose();
  useAgentCommit.setState({ prepared: null });
  useProject.setState({ project: null });
  vi.useRealTimers();
});

describe("a prepared commit's message", () => {
  it("is the agent's, not the session changelist's comment", async () => {
    await prepareAgentCommit(request("Fix the parser\n\nHandle empty input."));
    const list = useChangelists.getState().state.lists.find((l) => l.name === "Fix the parser")!;
    const { message, messageChangelist } = useCommit.getState();
    expect(messageChangelist).toBe(list.id);
    expect(message).toBe("Fix the parser\n\nHandle empty input.");
    expect(useAgentCommit.getState().prepared?.message).toBe("Fix the parser\n\nHandle empty input.");
    // It stays when the changelists change again, and is that list's draft.
    useChangelists.setState((s) => ({ state: { ...s.state, lists: [...s.state.lists] } }));
    vi.advanceTimersByTime(1000);
    expect(useCommit.getState().message).toBe("Fix the parser\n\nHandle empty input.");
    expect(savedDraft("/p", list.id)).toBe("Fix the parser\n\nHandle empty input.");
  });

  it("keeps what the user typed in the session's list, and replaces the agent's own earlier one", async () => {
    await prepareAgentCommit(request("First"));
    await prepareAgentCommit(request("Second"));
    expect(useCommit.getState().message).toBe("Second");
    useCommit.setState({ message: "My words" });
    await prepareAgentCommit(request("Third"));
    expect(useCommit.getState().message).toBe("My words");
    expect(useAgentCommit.getState().prepared?.message).toBe("My words");
  });
});

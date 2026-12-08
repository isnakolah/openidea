import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileStatus } from "@/bindings";
import { useProject } from "@/platform/project";

const mocks = vi.hoisted(() => ({
  check: vi.fn(async () => {}),
  open: vi.fn(),
  committed: [] as ((e: unknown) => void)[],
}));
vi.mock("../changeOps", () => ({
  checkCommitChanges: mocks.check,
  onCommitted: (listener: (e: unknown) => void) => {
    mocks.committed.push(listener);
    return () => mocks.committed.splice(mocks.committed.indexOf(listener), 1);
  },
}));
vi.mock("../commitUi", async (original) => ({
  ...(await original<object>()),
  openCommit: mocks.open,
}));

import { declineAgentCommit, prepareAgentCommit, trackAgentCommits, useAgentCommit } from "../agentCommit";
import { useChangelists } from "../changelists";
import { useCommit } from "../commitStore";
import { useVcs } from "../store";

const file = (path: string): FileStatus => ({
  path,
  relPath: path.slice(3),
  staged: null,
  unstaged: "modified",
  renamedFrom: null,
});
const STATUS = [file("/p/a.txt"), file("/p/b.txt"), file("/p/c.txt")];

function request(onOutcome = vi.fn(), message = "Fix the parser") {
  return {
    provider: "Claude Code",
    changelist: "Fix the parser",
    paths: ["/p/a.txt", "/p/b.txt"],
    message,
    onOutcome,
  };
}

let untrack: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  useProject.setState({ project: { root: "/p" } as never });
  useVcs.setState({ status: STATUS } as never);
  useCommit.setState({ message: "", checks: new Map(), checkResult: null });
  untrack = trackAgentCommits();
});
afterEach(() => {
  untrack();
  useAgentCommit.setState({ prepared: null });
  useProject.setState({ project: null });
});

describe("a commit an agent prepared", () => {
  it("collects and ticks the files, sets the message, opens Commit and waits for the user", async () => {
    const onOutcome = vi.fn();
    await prepareAgentCommit(request(onOutcome));
    const { lists, files } = useChangelists.getState().state;
    const id = lists.find((l) => l.name === "Fix the parser")?.id;
    expect(id).toBeTruthy();
    expect([files?.["a.txt"], files?.["b.txt"]]).toEqual([id, id]);
    const { message, checks } = useCommit.getState();
    expect(message).toBe("Fix the parser");
    expect([...checks]).toEqual([
      ["/p/a.txt", "all"],
      ["/p/b.txt", "all"],
      ["/p/c.txt", "none"],
    ]);
    expect(mocks.open).toHaveBeenCalled();
    expect(mocks.check).toHaveBeenCalled();
    expect(useAgentCommit.getState().prepared?.provider).toBe("Claude Code");
    expect(onOutcome).not.toHaveBeenCalled();
  });

  it("keeps a draft the user typed", async () => {
    useCommit.setState({ message: "My own words" });
    await prepareAgentCommit(request());
    expect(useCommit.getState().message).toBe("My own words");
    // The agent's own earlier message is no user draft.
    useAgentCommit.setState({ prepared: null });
    useCommit.setState({ message: "" });
    await prepareAgentCommit(request(vi.fn(), "First"));
    await prepareAgentCommit(request(vi.fn(), "Second"));
    expect(useCommit.getState().message).toBe("Second");
  });

  it("reports failed checks with their findings", async () => {
    mocks.check.mockImplementationOnce(async () => {
      useCommit.setState({
        checkResult: {
          blocked: true,
          problems: [{ title: "TODO", text: "1 TODO in a.txt" }],
        },
      });
    });
    const onOutcome = vi.fn();
    await prepareAgentCommit(request(onOutcome));
    expect(onOutcome).toHaveBeenCalledWith({
      outcome: "checksFailed",
      findings: [{ title: "TODO", text: "1 TODO in a.txt" }],
    });
    expect(useAgentCommit.getState().prepared).toBeNull();
  });

  it("reports the user's commit with the final message and what they changed", async () => {
    const onOutcome = vi.fn();
    await prepareAgentCommit(request(onOutcome));
    for (const l of mocks.committed)
      l({
        committed: [{ repo: "/p", id: "abc123" }],
        message: "Fix the parser\n\nAlso c.",
        included: [file("/p/a.txt"), file("/p/c.txt")],
      });
    expect(onOutcome).toHaveBeenCalledWith({
      outcome: "committed",
      hash: "abc123",
      commits: [{ repo: "/p", id: "abc123" }],
      message: "Fix the parser\n\nAlso c.",
      changed: {
        message: true,
        addedFiles: ["c.txt"],
        removedFiles: ["b.txt"],
      },
    });
    expect(useAgentCommit.getState().prepared).toBeNull();
  });

  it("leaves the notice up when the user commits none of the prepared files", async () => {
    const onOutcome = vi.fn();
    await prepareAgentCommit(request(onOutcome));
    for (const l of mocks.committed)
      l({ committed: [{ repo: "/p", id: "other1" }], message: "Unrelated", included: [file("/p/c.txt")] });
    expect(onOutcome).not.toHaveBeenCalled();
    expect(useAgentCommit.getState().prepared).not.toBeNull();
    for (const l of mocks.committed)
      l({ committed: [{ repo: "/p", id: "abc" }], message: "Fix the parser", included: [file("/p/b.txt")] });
    expect(onOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: "committed", hash: "abc" }));
  });

  it("reports Decline, and a newer preparation declines the older one", async () => {
    const first = vi.fn();
    await prepareAgentCommit(request(first));
    const second = vi.fn();
    await prepareAgentCommit(request(second));
    expect(first).toHaveBeenCalledWith({
      outcome: "declined",
      reason: "A newer prepare_commit replaced this one.",
    });
    declineAgentCommit();
    expect(second).toHaveBeenCalledWith({
      outcome: "declined",
      reason: "The user declined the prepared commit.",
    });
  });
});

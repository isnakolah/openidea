import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import type { WorkflowCard } from "@/bindings";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { provideAgentsService } from "@/workbench/contributions";

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return {
    ...real,
    call: (p: unknown) => p,
    onIdeEvent: () => () => {},
    commands: {
      ...real.commands,
      vcsMergeBase: async () => "base1",
      vcsDiffWithWorktree: async () => [
        { path: "src/Api.Domain/Round.cs", kind: "added", oldPath: null },
        { path: "src/Api.Business/ScopeFactoryService.cs", kind: "modified", oldPath: null },
        { path: "src/Api.Tests/RoundTests.cs", kind: "modified", oldPath: null },
        { path: "README.md", kind: "modified", oldPath: null },
      ],
      vcsNumstatWithWorktree: async () => [{ path: "src/Api.Domain/Round.cs", added: 12, removed: 0 }],
      vcsLog: async () => [{ id: "c1", summary: "Store the certification round in its own table" }],
      vcsCommitFiles: async () => [
        { path: "src/Api.Domain/Round.cs", kind: "added", oldPath: null },
        { path: "src/Api.Business/ScopeFactoryService.cs", kind: "modified", oldPath: null },
      ],
      vcsStatus: async () => [
        { path: "/repo/src/Api.Tests/RoundTests.cs", dir: false },
        { path: "/repo/README.md", dir: false },
      ],
    },
  };
});

// The diff itself is drawn by CodeMirror; here it only shows what the tab hands it.
vi.mock("./CombinedDiff", () => ({
  CombinedDiffView: (p: {
    items: { key: string; badge?: string }[];
    toolbarStart: ReactNode;
    files?: { content: ReactNode };
  }) => (
    <div>
      <div>{p.toolbarStart}</div>
      {p.files?.content}
      <ul>
        {p.items.map((i) => (
          <li key={i.key} data-testid="block">
            {i.key} | {i.badge}
          </li>
        ))}
      </ul>
    </div>
  ),
}));

import { ChangesToPushTab } from "./ChangesToPush";
import { changesToPushInput } from "./changesToPushModel";
import { setChangesToPushSession } from "./changesToPushRequest";
import { clearNotes, setNote } from "./selfReviewNotes";

const COMMITS: WorkflowCard = {
  id: "commits",
  kind: "commits",
  state: "active",
  data: { commits: [{ subject: "Check the round in the scope tests", files: ["src/Api.Tests/RoundTests.cs"] }] },
};

const openTaskWithPrompt = vi.fn();

beforeEach(() => {
  openTaskWithPrompt.mockClear();
  setChangesToPushSession("/repo", "t1");
  provideAgentsService({
    openTaskWithPrompt,
    sendToTask: async () => {},
    sessionCards: () => SESSION,
    subscribeSessionCards: () => () => {},
  });
  useProjectWorkflow.setState({
    workflow: {
      version: 1,
      worktree: { auto: true, path: "", branch: "", base: "" },
      stages: [],
      layers: [
        { name: "Domain", paths: ["**/*.Domain/**"] },
        { name: "Application", paths: ["**/*.Business/**"] },
        { name: "Tests", paths: ["**/*.Tests/**"] },
      ],
    } as never,
    error: null,
  });
});

const SESSION = { cards: [COMMITS], cwd: "/repo", ticketKey: "CRT-719" };

afterEach(() => {
  cleanup();
  clearNotes("t1");
  provideAgentsService(undefined);
  useProjectWorkflow.setState({ workflow: null, error: null });
});

describe("Changes to push", () => {
  it("groups files by the project's layers and names each file's commit", async () => {
    render(<ChangesToPushTab input={changesToPushInput({ root: "/repo" })} />);
    expect(await screen.findByText("Domain")).toBeInTheDocument();
    const layers = screen.getAllByRole("treeitem", { expanded: true }).map((b) => b.textContent);
    expect(layers).toEqual(["Domain1+12−0", "Application1", "Tests1", "Other1"]);
    const blocks = screen.getAllByTestId("block").map((b) => b.textContent);
    expect(blocks).toContain("src/Api.Domain/Round.cs | commit 1 · Store the certification round in its own table");
    expect(blocks).toContain("src/Api.Tests/RoundTests.cs | commit 2 · Check the round in the scope tests · planned");
    expect(blocks).toContain("README.md | not committed yet");
    expect(
      screen.getByText(
        "Click a line to comment for yourself before pushing · the agent marks lines it changed after pre-review",
      ),
    ).toBeInTheDocument();
  });

  it("counts your notes and puts them in the session's message field on a click", async () => {
    setNote("t1", "/repo/README.md", 4, "say why");
    render(<ChangesToPushTab input={changesToPushInput({ root: "/repo" })} />);
    expect(await screen.findByText("1 note")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send my notes to the agent" }));
    expect(openTaskWithPrompt).toHaveBeenCalledWith("t1", "README.md:5 — say why");
  });
});

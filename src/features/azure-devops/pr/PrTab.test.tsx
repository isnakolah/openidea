import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AdoPrDetails, AdoThread } from "@/platform/ipc";
import type { DiffData } from "@/features/vcs/diffInput";
import { registerAction } from "@/platform/actions";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { provideEditorService, type EditorInput } from "@/workbench/contributions";

const api = vi.hoisted(() => ({
  create: vi.fn(async (..._a: unknown[]) => ({})),
  status: vi.fn(async (..._a: unknown[]) => ({})),
  vote: vi.fn(async (..._a: unknown[]) => null),
  file: vi.fn(async (..._a: unknown[]) => "line 1\nline 2\nline 3\nreturn round;\nline 5\n"),
}));

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return {
    ...real,
    call: (p: unknown) => p,
    commands: {
      ...real.commands,
      adoThreadCreate: (...a: unknown[]) => api.create(...a),
      adoThreadSetStatus: (...a: unknown[]) => api.status(...a),
      adoPrFile: (...a: unknown[]) => api.file(...a),
      adoPrVote: (...a: unknown[]) => api.vote(...a),
      adoPrGet: () => Promise.resolve(DETAILS),
      adoPrThreads: () => Promise.resolve(THREADS),
    },
  };
});

import { resetPullRequests, usePullRequests } from "../data/pullRequest";
import { useAdoConnection } from "../data/connection";
import { prInput } from "./model";
import { PrTab } from "./PrTab";
import { openPrTab } from "./open";

const person = (name: string) => ({ id: name, displayName: name, uniqueName: "" });

const comment = (id: number, content: string, who = "Tim Rodham") => ({
  id,
  parentId: id === 1 ? 0 : 1,
  author: person(who),
  content,
  kind: "text" as const,
  publishedAt: "2026-12-07T10:00:00Z",
  updatedAt: "",
});

function thread(id: number, extra: Partial<AdoThread>): AdoThread {
  return {
    id,
    status: "active",
    anchor: null,
    comments: [comment(1, `Comment ${id}`)],
    system: false,
    publishedAt: "",
    updatedAt: "",
    iterations: null,
    webUrl: `https://dev.azure.com/o/p/_git/r/pullrequest/8768?discussionId=${id}`,
    ...extra,
  };
}

const THREADS: AdoThread[] = [
  thread(66944, {
    anchor: {
      path: "src/Extensions/OrderExtensions.cs",
      right: { line: 3, col: 0, endLine: 3, endCol: 5 },
      left: null,
    },
    comments: [comment(1, "Have all paths been tested?"), comment(2, "Yes, all three.", "Daniel")],
  }),
  thread(70000, { status: "fixed", comments: [comment(1, "Old resolved note")] }),
  thread(70001, { comments: [comment(1, "General question")] }),
];

const DETAILS: AdoPrDetails = {
  pr: {
    id: 8768,
    title: "[CRT-719] Store the delivery round in its own table",
    author: person("Ida Holm"),
    sourceBranch: "feature/CRT-719-delivery-round-table",
    targetBranch: "main",
    status: "active",
    isDraft: false,
    mergeStatus: "succeeded",
    createdAt: "2026-12-05T10:00:00Z",
    closedAt: null,
    reviewers: [{ identity: person("Tim Rodham"), vote: 5, isRequired: true, hasDeclined: false, isContainer: false }],
    labels: [],
    webUrl: "https://dev.azure.com/o/p/_git/r/pullrequest/8768",
  },
  description: "## Why\nThe round lived only as a text column.",
  sourceCommit: "216a37c53ecee2c8104d55a34898f84cd3043785",
  targetCommit: "aaaaaaaa",
  mergeCommit: null,
};

const opened: Array<{ path?: string; input?: EditorInput; line?: number }> = [];

beforeEach(() => {
  opened.length = 0;
  api.create.mockClear();
  api.status.mockClear();
  useAdoConnection.setState({
    remotes: [
      {
        root: "/repo",
        remote: "origin",
        url: "https://dev.azure.com/o/p/_git/r",
        repo: { org: "o", project: "p", repo: "r" },
      },
    ],
    detected: true,
  });
  usePullRequests.setState({
    prs: {
      8768: {
        root: "/repo",
        details: DETAILS,
        iterations: [
          {
            id: 3,
            description: "",
            author: person("Ida Holm"),
            createdAt: "2026-12-08T12:00:00Z",
            sourceCommit: DETAILS.sourceCommit,
            targetCommit: "bbbbbbbb",
            commonCommit: "cccccccc",
            reason: "push",
          },
        ],
        threads: THREADS,
        checks: { policies: [], statuses: [] },
        changes: [
          { path: "src/Extensions/OrderExtensions.cs", originalPath: null, kind: "modified", changeTrackingId: 1 },
        ],
        workItems: [],
        loading: false,
        error: null,
      },
    },
  });
  provideEditorService({
    openFile: async (path, o) => void opened.push({ path, line: o?.selection?.line }),
    openInput: async (input) => void opened.push({ input }),
    activePath: () => null,
    activeCursor: () => null,
    saveAll: async () => {},
  });
});

afterEach(() => {
  cleanup();
  provideEditorService(undefined);
  resetPullRequests();
});

describe("PrTab", () => {
  it("shows the header and the overview with the description and reviewers", () => {
    render(<PrTab input={prInput(8768)} />);
    expect(screen.getByText(/feature\/CRT-719-delivery-round-table → main/)).toBeTruthy();
    expect(screen.getByText(/The round lived only as a text column/)).toBeTruthy();
    expect(screen.getByText(/Approved with suggestions/)).toBeTruthy();
  });

  it("links the ticket key of its title to the project's Jira, and leaves it as text without one", () => {
    render(<PrTab input={prInput(8768)} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("[CRT-719] Store the delivery round in its own table");
    expect(within(heading).queryByRole("link")).toBeNull();
    act(() => useProjectWorkflow.setState({ workflow: { jira: { baseUrl: "https://jira.example.test/" } } as never }));
    expect(within(heading).getByRole("link", { name: "CRT-719" })).toHaveAttribute(
      "href",
      "https://jira.example.test/browse/CRT-719",
    );
    act(() => useProjectWorkflow.setState({ workflow: null }));
  });

  it("lists the open threads with their file, comments and code, and All shows the resolved ones", async () => {
    render(<PrTab input={prInput(8768)} />);
    fireEvent.click(screen.getByRole("tab", { name: /Threads/ }));
    expect(screen.getByText("OrderExtensions.cs:4")).toBeTruthy();
    expect(screen.getByText("Have all paths been tested?")).toBeTruthy();
    expect(screen.getByText("Yes, all three.")).toBeTruthy();
    expect(screen.getByText("General question")).toBeTruthy();
    expect(screen.queryByText("Old resolved note")).toBeNull();
    await waitFor(() => expect(screen.getByText("return round;")).toBeTruthy());
    expect(api.file).toHaveBeenCalledWith("/repo", 8768, "src/Extensions/OrderExtensions.cs", DETAILS.sourceCommit);
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(screen.getByText("Old resolved note")).toBeTruthy();
  });

  it("resolves a thread and posts a general comment only from the buttons", async () => {
    render(<PrTab input={prInput(8768)} />);
    fireEvent.click(screen.getByRole("tab", { name: /Threads/ }));
    const item = document.querySelector<HTMLElement>('[data-pr-thread="66944"]')!;
    fireEvent.click(within(item).getByText("Resolve"));
    await waitFor(() => expect(api.status).toHaveBeenCalledWith("/repo", 8768, 66944, "fixed"));
    const box = screen.getByLabelText("Add a comment");
    fireEvent.change(box, { target: { value: "Thanks all" } });
    fireEvent.click(screen.getByText("Comment"));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith("/repo", 8768, {
        content: "Thanks all",
        path: null,
        line: null,
        endLine: null,
      }),
    );
  });

  it("opens on a thread when asked to", async () => {
    render(<PrTab input={prInput(8768)} />);
    await openPrTab(8768, { thread: 70000 });
    await waitFor(() => expect(screen.getByText("Old resolved note")).toBeTruthy());
    expect(opened.some((o) => o.input?.key === "azureDevOps.pr:8768")).toBe(true);
  });

  it("lists the changed files with their open thread count", () => {
    render(<PrTab input={prInput(8768)} />);
    fireEvent.click(screen.getByRole("tab", { name: /Files/ }));
    expect(screen.getByText("OrderExtensions.cs")).toBeTruthy();
    expect(screen.getByLabelText("1 open thread")).toBeTruthy();
  });

  it("opens a changed file's diff at the latest push, read without checking it out", async () => {
    const diffs: DiffData[] = [];
    const off = registerAction({
      id: "vcs.openDiff",
      title: "Open Diff",
      run: ({ arg }) => void diffs.push(arg as DiffData),
    });
    try {
      render(<PrTab input={prInput(8768)} />);
      fireEvent.click(screen.getByRole("tab", { name: /Files/ }));
      fireEvent.click(screen.getByText("OrderExtensions.cs"));
      await waitFor(() => expect(diffs).toHaveLength(1));
      expect(diffs[0]!.title).toBe("OrderExtensions.cs @ PR 8768");
      expect(diffs[0]!.context).toEqual({
        kind: "azureDevOps.pullRequest",
        id: 8768,
        path: "src/Extensions/OrderExtensions.cs",
      });
      expect(api.file).toHaveBeenCalledWith("/repo", 8768, "src/Extensions/OrderExtensions.cs", "cccccccc");
    } finally {
      off();
    }
  });

  it("opens a changed file at the pull request's push, at its first open thread", async () => {
    render(<PrTab input={prInput(8768)} />);
    fireEvent.click(screen.getByRole("tab", { name: /Files/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open File at the Pull Request's Version" }));
    await waitFor(() => expect(opened.some((o) => o.path?.startsWith("ado-pr:"))).toBe(true));
    const file = opened.find((o) => o.path?.startsWith("ado-pr:"))!;
    expect(file.path).toMatch(/\/OrderExtensions\.cs$/);
    expect(file.line).toBe(3);
  });

  it("groups the threads under their file", () => {
    render(<PrTab input={prInput(8768)} />);
    fireEvent.click(screen.getByRole("tab", { name: /Threads/ }));
    expect(screen.getByRole("region", { name: "src/Extensions/OrderExtensions.cs" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "General comments" })).toBeTruthy();
  });

  it("votes only from the Vote menu", async () => {
    render(<PrTab input={prInput(8768)} />);
    expect(api.vote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Vote/ }));
    const { useContextMenuStore } = await import("@/ui/Menu");
    const items = useContextMenuStore.getState().menu?.items ?? [];
    const approve = items.find((i) => "label" in i && i.label === "Approved") as { run: () => void } | undefined;
    approve!.run();
    await waitFor(() => expect(api.vote).toHaveBeenCalledWith("/repo", 8768, 10));
  });
});

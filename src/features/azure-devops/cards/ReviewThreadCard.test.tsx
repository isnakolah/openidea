import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { WorkflowCard } from "@/bindings";
import type { AdoThread } from "@/platform/ipc";
import {
  provideEditorService,
  type ChatCardChoice,
  type ChatCardProps,
  type EditorInput,
} from "@/workbench/contributions";

const api = vi.hoisted(() => ({
  reply: vi.fn(async (..._a: unknown[]) => ({})),
  status: vi.fn(async (..._a: unknown[]) => ({})),
  threads: vi.fn(async (..._a: unknown[]): Promise<AdoThread[]> => []),
  fail: false,
}));

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  const reject = () => Promise.reject(new Error("offline"));
  return {
    ...real,
    call: (p: unknown) => p,
    commands: {
      ...real.commands,
      adoThreadReply: (...a: unknown[]) => api.reply(...a),
      adoThreadSetStatus: (...a: unknown[]) => api.status(...a),
      adoPrIterations: () => (api.fail ? reject() : Promise.resolve([])),
      adoPrGet: () => reject(),
      adoPrThreads: (...a: unknown[]) => api.threads(...a),
      adoPrChecks: () => reject(),
      adoPrChanges: () => reject(),
      adoPrWorkItems: () => reject(),
    },
  };
});

const nav = vi.hoisted(() => ({ located: [] as unknown[][] }));

vi.mock("../pr/open", async (original) => {
  const real = await original<typeof import("../pr/open")>();
  return { ...real, openPrLocation: async (...a: unknown[]) => void nav.located.push(a) };
});

import { resetPullRequests, usePullRequests } from "../data/pullRequest";
import { useAdoConnection } from "../data/connection";
import { useThreadDrafts } from "../review/drafts";
import { reviewThreadData } from "./model";
import { ReviewThreadCard } from "./ReviewThreadCard";

/** The card the agent posted in the user's session. */
const SENT = {
  author: "Tim Rodham",
  file: {
    line: 492,
    path: "source/backend/api/Ra.CertificationManager.Api.Business/Extensions/ScopeExtensions.cs",
  },
  text: "Have all paths been tested to make sure this never fires?",
  threadId: "66944",
  url: "https://dev.azure.com/RALandingZone/IntegrationCertmngr/_git/IntegrationCertmngr/pullrequest/8768?discussionId=66944",
};

function card(data: unknown, patch: Partial<WorkflowCard> = {}): WorkflowCard {
  return {
    id: "pr8768-thread-66944",
    kind: "reviewThread",
    title: "PR 8768 · open comment blocking merge",
    state: "active",
    data,
    actions: [],
    updatedMs: Date.now(),
    ...patch,
  };
}

const opened: Array<{ path?: string; input?: EditorInput; line?: number }> = [];

function show(c: WorkflowCard, surface: ChatCardProps["surface"] = "chat") {
  const runAction = vi.fn((_id: string, _choice?: ChatCardChoice) => {});
  render(
    <ReviewThreadCard
      task="t1"
      cwd="/repo"
      card={c}
      surface={surface}
      runAction={runAction}
      fallback={<div>plain card</div>}
    />,
  );
  const line = document.querySelector("summary");
  if (line) fireEvent.click(line);
  return runAction;
}

beforeEach(() => {
  opened.length = 0;
  nav.located.length = 0;
  localStorage.clear();
  api.reply.mockClear();
  api.status.mockClear();
  api.fail = false;
  useAdoConnection.setState({
    remotes: [
      {
        root: "/repo",
        remote: "origin",
        url: "https://dev.azure.com/RALandingZone/IntegrationCertmngr/_git/IntegrationCertmngr",
        repo: { org: "RALandingZone", project: "IntegrationCertmngr", repo: "IntegrationCertmngr" },
      },
    ],
    detected: true,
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
  useThreadDrafts.setState({ drafts: new Map() });
});

describe("reviewThreadData", () => {
  it("reads what the agent sent: the file, the text and the ids in the URL", () => {
    expect(reviewThreadData(card(SENT))).toEqual({
      pr: 8768,
      threadId: 66944,
      path: SENT.file.path,
      line: 492,
      author: "Tim Rodham",
      date: null,
      comment: SENT.text,
      status: null,
      suggestedReply: null,
      url: SENT.url,
    });
  });

  it("reads the documented shape, flat or nested", () => {
    const d = reviewThreadData(
      card(
        {
          pr: { id: "8768" },
          threadId: 5,
          path: "a.cs",
          line: 3,
          comment: "Hm",
          status: "active",
          suggestedReply: "Yes",
        },
        { title: null },
      ),
    );
    expect([d.pr, d.threadId, d.path, d.line, d.comment, d.status, d.suggestedReply]).toEqual([
      8768,
      5,
      "a.cs",
      3,
      "Hm",
      "active",
      "Yes",
    ]);
    expect(reviewThreadData(card({ threadId: 1 }, { title: "Thread" })).pr).toBeNull();
  });
});

describe("ReviewThreadCard", () => {
  it("shows the thread the agent sent and opens it in the pull request tab", async () => {
    show(card(SENT));
    expect(screen.getByText("Tim Rodham")).toBeTruthy();
    expect(screen.getByText(/Have all paths been tested/)).toBeTruthy();
    fireEvent.click(screen.getByText("Open in PR"));
    await waitFor(() => expect(opened.some((o) => o.input?.key === "azureDevOps.pr:8768")).toBe(true));
  });

  it("falls back to the plain card without a pull request or thread", () => {
    show(card({ text: "no ids" }, { title: "Thread" }));
    expect(screen.getByText("plain card")).toBeTruthy();
  });

  it("points at the thread: its line opens in the editor once, without the focus, and Open at line again", async () => {
    show(card(SENT));
    const where = [8768, SENT.file.path, 491, 66944];
    await waitFor(() => expect(nav.located).toEqual([[...where, { focus: false }]]));
    expect(screen.getByText("Have all paths been tested to make sure this never fires?")).toBeTruthy();
    // Without a reply to post there is nothing to answer.
    expect(screen.queryByLabelText("Reply")).toBeNull();
    expect(screen.queryByText("Post reply")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Open .*ScopeExtensions\.cs at line 492$/ }));
    expect(nav.located.at(-1)).toEqual(where);
    cleanup();
    nav.located.length = 0;
    show(card(SENT));
    expect(nav.located).toEqual([]);
  });

  it("asks whether to post the agent's suggested reply, in the draft the editor's thread edits", async () => {
    const runAction = show(card({ ...SENT, suggestedReply: "Yes, each path is covered." }), "dock");
    await waitFor(() =>
      expect(useThreadDrafts.getState().drafts.get("8768:66944")?.text).toBe("Yes, each path is covered."),
    );
    expect(api.reply).not.toHaveBeenCalled();
    expect(runAction).not.toHaveBeenCalled();
    const box = screen.getByLabelText("Reply");
    expect(box).toHaveValue("Yes, each path is covered.");
    fireEvent.change(box, { target: { value: "Yes, all of them." } });
    expect(useThreadDrafts.getState().drafts.get("8768:66944")?.text).toBe("Yes, all of them.");
    fireEvent.click(screen.getByRole("button", { name: "Post reply" }));
    expect(runAction).toHaveBeenCalledWith(
      "post",
      expect.objectContaining({ value: { pr: 8768, thread: 66944, text: "Yes, all of them." } }),
    );
  });

  it("shows the live thread's status and replies once loaded", async () => {
    const live: AdoThread = {
      id: 66944,
      status: "fixed",
      anchor: {
        path: SENT.file.path,
        right: { line: 491, col: 0, endLine: 491, endCol: 4 },
        left: null,
      },
      comments: [
        {
          id: 1,
          parentId: 0,
          author: { id: "t", displayName: "Tim Rodham", uniqueName: "" },
          content: "Live comment",
          kind: "text",
          publishedAt: "2026-12-07T10:00:00Z",
          updatedAt: "",
        },
        {
          id: 2,
          parentId: 1,
          author: { id: "d", displayName: "Daniel", uniqueName: "" },
          content: "Done",
          kind: "text",
          publishedAt: "2026-12-08T10:00:00Z",
          updatedAt: "",
        },
      ],
      system: false,
      publishedAt: "",
      updatedAt: "",
      iterations: null,
      webUrl: SENT.url,
    };
    usePullRequests.setState({
      prs: {
        8768: {
          root: "/repo",
          details: null,
          iterations: [],
          threads: [live],
          checks: null,
          changes: null,
          workItems: null,
          loading: true,
          error: null,
        },
      },
    });
    show(card(SENT));
    expect(screen.getByText("Resolved")).toBeTruthy();
    expect(screen.getByText("Live comment")).toBeTruthy();
    expect(screen.getByText("1 reply")).toBeTruthy();
    expect(screen.getAllByText("ScopeExtensions.cs:492").length).toBeGreaterThan(0);
    // A resolved thread doesn't open the editor on its own.
    expect(nav.located).toEqual([]);
  });
});

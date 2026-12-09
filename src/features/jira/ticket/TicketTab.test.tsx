import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { TicketSession } from "@/workbench/contributions";

const executeAction = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction,
}));

import { OpenThreads } from "./TicketTab";

const session = (patch: Partial<TicketSession> = {}): TicketSession => ({
  id: "t1",
  title: "Round",
  tag: "task",
  stage: "Review",
  progress: "6/6",
  branch: "feature/CRT-719-round",
  pr: { id: "8768", url: "https://dev.example.org/pullrequest/8768" },
  openThreads: 1,
  openThread: {
    id: 66944,
    url: "https://dev.example.org/pullrequest/8768?discussionId=66944",
    path: "src/Extensions/ScopeExtensions.cs",
    line: 492,
  },
  updatedMs: 1,
  ...patch,
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the ticket tab's pull request", () => {
  it("names the open thread's place and opens the pull request on it", () => {
    render(<OpenThreads session={session()} prId="8768" />);
    expect(screen.getByText(/1 thread open/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "ScopeExtensions.cs:492" }));
    expect(executeAction).toHaveBeenCalledWith("azureDevOps.pullRequest.open", {
      id: 8768,
      thread: 66944,
      url: "https://dev.example.org/pullrequest/8768?discussionId=66944",
    });
  });

  it("says nothing without open threads", () => {
    const { container } = render(<OpenThreads session={session({ openThreads: 0 })} prId="8768" />);
    expect(container.textContent).toBe("");
  });
});

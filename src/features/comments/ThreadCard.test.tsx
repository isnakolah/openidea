import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CommentThread } from "./model";

const run = vi.hoisted(() => vi.fn(async (_id: string, arg: { onDone?: (ok: boolean) => void }) => arg.onDone?.(true)));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeActionOrThrow: run,
}));

import { useComments } from "./store";
import { ThreadCard } from "./ThreadCard";

const thread: CommentThread = {
  id: "a",
  path: "/data/jira/tickets/CRT-719.md",
  target: { kind: "text", quote: { exact: "draft", prefix: "", suffix: "", start: 0, end: 5 } },
  section: [],
  messages: [
    { id: "q", author: "user", text: "@Claude what if the draft is deleted?", at: 1 },
    {
      id: "r",
      author: "claude",
      text: "The empty round stays. Add it as a criterion?",
      at: 2,
      criterion: "An empty round is removed.",
    },
  ],
  status: "replied",
  createdAt: 1,
  updatedAt: 2,
};

afterEach(() => {
  cleanup();
  useComments.setState({ threads: [] });
});

describe("a ticket thread's suggested criterion", () => {
  it("adds it to the ticket's local copy with Add as criterion, once", async () => {
    useComments.setState({ threads: [thread] });
    const { rerender } = render(<ThreadCard thread={thread} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add as criterion" })));
    expect(run).toHaveBeenCalledWith(
      "jira.ticket.addCriterion",
      expect.objectContaining({
        path: thread.path,
        text: "An empty round is removed.",
      }),
    );
    const now = useComments.getState().threads[0]!;
    rerender(<ThreadCard thread={now} />);
    expect(screen.queryByRole("button", { name: "Add as criterion" })).toBeNull();
    expect(screen.getByText(/Added as a criterion/)).toBeInTheDocument();
  });
});

describe("a card that would cover the text", () => {
  it("collapses, open or resolved", () => {
    const onCollapse = vi.fn();
    const { rerender } = render(<ThreadCard thread={thread} onCollapse={onCollapse} />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    rerender(<ThreadCard thread={{ ...thread, status: "resolved", summary: "done" }} onCollapse={onCollapse} />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expect(onCollapse).toHaveBeenCalledTimes(2);
  });

  it("says a reply in a thread with Claude goes to Claude", () => {
    render(<ThreadCard thread={thread} />);
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(screen.getByPlaceholderText("Reply to Claude")).toBeTruthy();
  });
});

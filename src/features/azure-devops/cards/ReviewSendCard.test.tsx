import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { WorkflowCard } from "@/bindings";
import type { ChatCardProps } from "@/workbench/contributions";
import { draftsOn, useLineDrafts } from "../review/lineDrafts";
import { ReviewSendCard } from "./ReviewSendCard";

function card(state: WorkflowCard["state"] = "active"): WorkflowCard {
  return {
    id: "review-8800",
    kind: "reviewSend",
    title: null,
    state,
    data: {
      pr: 8800,
      overall: "The scan step works; the image tag blocks.",
      comments: [
        { id: "c1", severity: "blocker", file: { path: "pipelines/build.yml", line: 12 }, text: "Pin the image." },
        { id: "c2", file: { path: "pipelines/build.yml", line: 30 }, text: "Cache the database." },
      ],
      vote: "wait",
    },
    actions: [],
    updatedMs: 1,
  };
}

const show = (c: WorkflowCard, surface: ChatCardProps["surface"] = "chat") =>
  render(<ReviewSendCard task="t1" cwd="/repo" card={c} surface={surface} runAction={vi.fn()} fallback={null} />);

afterEach(() => {
  cleanup();
  useLineDrafts.setState({ byCard: new Map() });
});

describe("Your review card", () => {
  it("labels each line comment with how much it matters", () => {
    show(card(), "dock");
    expect(screen.getByText("Blocker")).toBeInTheDocument();
    expect(screen.getByText("Pin the image.")).toBeInTheDocument();
    // A comment without a severity has no label.
    expect(screen.queryByText("Note")).toBeNull();
  });

  it("shows its line comments under their lines in the editor until the review is sent", () => {
    const view = show(card());
    const placed = draftsOn(useLineDrafts.getState().byCard, "/repo/pipelines/build.yml", 100);
    expect(placed.map((p) => [p.line, p.draft.text, p.draft.task])).toEqual([
      [11, "Pin the image.", "t1"],
      [29, "Cache the database.", "t1"],
    ]);
    expect(draftsOn(useLineDrafts.getState().byCard, "/repo/other.yml", 100)).toEqual([]);

    act(() =>
      view.rerender(
        <ReviewSendCard task="t1" cwd="/repo" card={card("done")} surface="chat" runAction={vi.fn()} fallback={null} />,
      ),
    );
    expect(useLineDrafts.getState().byCard.size).toBe(0);
  });

  it("asks with the vote it suggests, and Send review", () => {
    const view = show(card(), "dock");
    expect(screen.getByRole("region", { name: "Send your review?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Vote" })).toHaveTextContent("Wait for author");
    expect(screen.getByRole("button", { name: "Send review" })).toBeEnabled();
    view.unmount();
    // The request and the conversation's line are one card: only the line marks the editor.
    expect(useLineDrafts.getState().byCard.size).toBe(0);
  });

  it("keeps a draft on the document's last line when the file got shorter", () => {
    show(card());
    const placed = draftsOn(useLineDrafts.getState().byCard, "/repo/pipelines/build.yml", 20);
    expect(placed.map((p) => p.line)).toEqual([11, 19]);
  });
});

import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { at } from "../sample/people";
import { CommentCard, type CommentCardView } from "./CommentCard";
import { setNow } from "./format";

beforeEach(() => setNow(at("15:07")));
afterEach(() => setNow(null));

const view = (over: Partial<CommentCardView> = {}): CommentCardView => ({
  id: "pr:1:2:3",
  source: "pullRequest",
  author: "Noor Bakr",
  whenMs: at("15:00"),
  body: "Please add a case for a shop that closes after midnight.",
  replies: [],
  state: { label: "New", tone: "info" },
  ...over,
});

const card = () => screen.getByRole("article", { name: "Comment by Noor Bakr" });

describe("a comment's card", () => {
  it("says who wrote it, when, where, and what it is to the person", () => {
    const openRef = vi.fn();
    const openFile = vi.fn();
    render(
      <CommentCard
        view={view({
          ref: { label: "8768", open: openRef },
          file: { path: "tests/OrderServiceShould.cs", line: 101, open: openFile },
          tag: { label: "Not blocking", tone: "info" },
          thread: { status: "Active", closed: false },
          state: { label: "Waits for you", tone: "warn", note: "The Lead picked it up and asks you." },
        })}
      />,
    );
    expect(card()).toHaveAttribute("data-source", "pullRequest");
    expect(card()).toHaveTextContent("Noor Bakr15:00Not blocking");
    expect(card()).toHaveTextContent("Active");
    expect(card()).toHaveTextContent("Waits for youThe Lead picked it up and asks you.");
    fireEvent.click(screen.getByRole("button", { name: /Pull request\s*8768/ }));
    expect(openRef).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /OrderServiceShould\.cs/ }));
    expect(openFile).toHaveBeenCalledOnce();
  });

  it("offers only what can be done with it", () => {
    const reply = vi.fn();
    const { rerender } = render(<CommentCard view={view({ reply })} />);
    const names = () =>
      within(card())
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label"));
    expect(names()).toEqual(["Reply on the Pull Request"]);
    fireEvent.click(screen.getByRole("button", { name: "Reply on the Pull Request" }));
    expect(reply).toHaveBeenCalledOnce();
    const nothing = () => {};
    rerender(
      <CommentCard
        view={view({
          source: "jira",
          reply,
          sendToTeam: nothing,
          askLead: nothing,
          resolve: nothing,
          more: [{ id: "copy", label: "Copy Link", run: nothing }],
        })}
      />,
    );
    expect(names()).toEqual([
      "Reply in Jira",
      "Send to the Team",
      "Ask the Lead About This Comment",
      "Resolve",
      "More for This Comment",
    ]);
    rerender(<CommentCard view={view({ reopen: nothing })} />);
    expect(names()).toEqual(["Reopen"]);
  });

  it("lists the rest in a menu that says where the thread stands", () => {
    const run = vi.fn();
    render(
      <CommentCard
        view={view({
          more: [
            { id: "active", label: "Active", checked: true, heading: "Thread status", run },
            { id: "resolved", label: "Resolved", checked: false, run },
            { id: "delete", label: "Delete", danger: true, separatorBefore: true, run },
          ],
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More for This Comment" }));
    expect(screen.getByText("Thread status")).toBeInTheDocument();
    expect(screen.getByRole("menuitemcheckbox", { name: "Active" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(run).toHaveBeenCalledOnce();
  });

  it("shows the answers under it, and what the caller puts at its end", () => {
    render(
      <CommentCard
        view={view({
          replies: [{ id: "r", author: "Builder", role: "builder", whenMs: at("15:01"), where: "here", body: "Done." }],
        })}
      >
        <p>Your reply</p>
      </CommentCard>,
    );
    expect(card()).toHaveTextContent("Builder here, 15:01");
    expect(card()).toHaveTextContent("Done.");
    expect(screen.getByText("Your reply").closest("article")).toBe(card());
  });

  it("folds a long comment and says what else it holds", () => {
    const body = [
      "This is what we agreed.",
      "| Who | Paid |\n|---|---|\n| Nove | 12 |\n| Uno | 8 |",
      "1. Open the order\n2. Cancel it\n3. Look at the refund",
      "> The kitchen decides",
      "```\nPOST /orders\n```",
      "[^receipt.pdf]",
    ].join("\n\n");
    render(<CommentCard view={view({ body })} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(card()).toHaveTextContent("and a table, 3 steps, a quote, code and 1 file");
    fireEvent.click(screen.getByRole("button", { name: "Show All" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("receipt.pdf")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show Less" }));
    expect(screen.queryByRole("table")).toBeNull();
  });
});

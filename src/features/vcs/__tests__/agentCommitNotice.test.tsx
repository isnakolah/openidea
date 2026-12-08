/** The "Prepared by …" notice of an agent's prepared commit: the window's own Commit is the only one. */
import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAgentCommit } from "../agentCommit";
import { CommitMessageField, type CommitRunner } from "../CommitView";
import { useCommit } from "../commitStore";
import { useVcs } from "../store";

const runner: CommitRunner = {
  emptyError: false,
  clearEmptyError: vi.fn(),
  canCommit: true,
  run: vi.fn(async () => {}),
};

beforeEach(() => {
  useVcs.setState({ available: true, root: "/p", repo: "/p", roots: ["/p"], status: [] });
  useCommit.setState({ message: "Fix it", amend: false, amendPreview: null, author: "" });
});
afterEach(() => useAgentCommit.setState({ prepared: null }));

describe("the prepared-commit notice", () => {
  it("says who prepared it and offers Decline, but no Commit of its own", () => {
    const onOutcome = vi.fn();
    act(() =>
      useAgentCommit.setState({
        prepared: { provider: "Claude Code", message: "Fix it", files: ["/p/a.txt"], root: "/p/", onOutcome },
      }),
    );
    render(<CommitMessageField runner={runner} />);
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("Prepared by Claude Code");
    expect(screen.queryByRole("button", { name: "Commit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(onOutcome).toHaveBeenCalledWith({ outcome: "declined", reason: "The user declined the prepared commit." });
  });

  it("sends focus to the commit message when Decline takes the focused button away", () => {
    act(() =>
      useAgentCommit.setState({
        prepared: { provider: "Claude Code", message: "Fix it", files: ["/p/a.txt"], root: "/p/", onOutcome: vi.fn() },
      }),
    );
    render(<CommitMessageField runner={runner} focusOnRequest />);
    const decline = screen.getByRole("button", { name: "Decline" });
    decline.focus();
    fireEvent.click(decline);
    expect(screen.queryByRole("button", { name: "Decline" })).toBeNull();
    const message = screen.getByRole("textbox", { name: "Commit message" });
    expect(message.contains(document.activeElement)).toBe(true);
  });

  it("gives way before the Commit buttons do in a short window", () => {
    act(() =>
      useAgentCommit.setState({
        prepared: { provider: "Claude Code", message: "Fix it", files: ["/p/a.txt"], root: "/p/", onOutcome: vi.fn() },
      }),
    );
    render(<CommitMessageField runner={runner} />);
    // The notice sits in the region that shrinks and scrolls; the Commit buttons are outside it.
    expect(screen.getByRole("status").closest('[data-testid="commit-message-feedback"]')).not.toBeNull();
    const css = readFileSync("src/features/vcs/CommitView.module.css", "utf8");
    const rule = (name: string) => css.match(new RegExp(`\\.${name} \\{([^}]*)\\}`))?.[1] ?? "";
    expect(rule("messageFeedback")).toMatch(/flex: 0 1 auto;[^]*min-height: 0;[^]*overflow-y: auto;/);
    expect(rule("commitActions")).toMatch(/flex: none;/);
  });
});

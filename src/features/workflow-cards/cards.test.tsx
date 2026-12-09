import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import type { WorkflowCard } from "@/bindings";
import { registerAction } from "@/platform/actions";
import {
  chatCardActionId,
  provideEditorService,
  TICKET_TRANSITION_ACTION,
  type ChatCardActionArgs,
  type ChatCardChoice,
  type ChatCardProps,
} from "@/workbench/contributions";
import { BackToBuildCard } from "./BackToBuildCard";
import { ChecksCard } from "./ChecksCard";
import { useCompletedChoices } from "./choices";
import { CommitsCard } from "./CommitsCard";
import { CompletedCard } from "./CompletedCard";
import { DecisionCard } from "./DecisionCard";
import { FindingsCard } from "./FindingsCard";
import { useFindingMarks } from "./findingMarks";
import { confirmCompleted } from "./index";
import { PlanCard } from "./PlanCard";

const opened: { path: string; line?: number }[] = [];

beforeEach(() => {
  opened.length = 0;
  provideEditorService({
    openFile: async (path, o) => void opened.push({ path, line: o?.selection?.line }),
    openInput: async () => {},
    activePath: () => null,
    activeCursor: () => null,
    saveAll: async () => {},
  });
});

afterEach(() => {
  cleanup();
  provideEditorService(undefined);
  useCompletedChoices.setState({ choices: new Map() });
  useFindingMarks.setState({ byCard: new Map() });
});

function card(kind: WorkflowCard["kind"], data: unknown, patch: Partial<WorkflowCard> = {}): WorkflowCard {
  return { id: `${kind}-1`, kind, state: "active", data, actions: [], updatedMs: Date.now(), ...patch };
}

function show(Card: ComponentType<ChatCardProps>, c: WorkflowCard, ticketKey?: string) {
  const runAction = vi.fn((_id: string, _choice?: ChatCardChoice) => {});
  render(
    <Card
      task="t1"
      cwd="/repo"
      card={c}
      ticketKey={ticketKey}
      runAction={runAction}
      fallback={<div>plain card</div>}
    />,
  );
  return runAction;
}

describe("workflow card renderers", () => {
  it("fall back to the plain card on unusable data", () => {
    const bad: [ComponentType<ChatCardProps>, WorkflowCard][] = [
      [PlanCard, card("plan", { steps: "x" })],
      [DecisionCard, card("decision", { question: "Q", options: [] })],
      [ChecksCard, card("checks", { checks: null })],
      [FindingsCard, card("findings", { findings: 1 })],
      [CommitsCard, card("commits", "nope")],
      [CompletedCard, card("completed", { checklist: {} })],
      [BackToBuildCard, card("backToBuild", { checklist: [] })],
    ];
    for (const [Card, c] of bad) {
      show(Card, c);
      expect(screen.getByText("plain card"), c.kind).toBeTruthy();
      cleanup();
    }
  });

  it("draw the plan; a step's link opens its file at the line and selects the step", () => {
    show(
      PlanCard,
      card("plan", {
        steps: [
          { text: "Round table", files: [{ path: "Migrations/" }] },
          { text: "AutoInclude the round", files: [{ path: "src/ScopeConfiguration.cs", line: 24 }] },
        ],
      }),
    );
    expect(screen.getByText("updated by the agent · just now")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open src/ScopeConfiguration.cs:24" }));
    expect(opened).toEqual([{ path: "/repo/src/ScopeConfiguration.cs", line: 23 }]);
    const step = screen.getByText("AutoInclude the round").closest("li")!;
    expect(step.getAttribute("aria-current")).toBe("step");
  });

  it("ask for the plan's approval with Change the plan and Approve plan, and name the expanded story", () => {
    const run = show(PlanCard, card("plan", { steps: ["Round table"], document: "docs/ORD-719 expanded story.md" }));
    expect(screen.getByText("Needs you")).toBeTruthy();
    expect(screen.getByText(/Not posted to Jira/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open docs/ORD-719 expanded story.md" }));
    expect(opened).toEqual([{ path: "/repo/docs/ORD-719 expanded story.md", line: undefined }]);
    fireEvent.click(screen.getByRole("button", { name: "Approve plan" }));
    expect(run).toHaveBeenCalledWith("approve", {
      name: "Approve plan",
      note: "the plan is approved; start building it",
    });
    expect(screen.queryByRole("button", { name: "Change the plan" })).toBeNull();
    expect(screen.getByText("Approved")).toBeTruthy();
    cleanup();
    const again = show(PlanCard, card("plan", { steps: ["Round table"] }));
    fireEvent.click(screen.getByRole("button", { name: "Change the plan" }));
    expect(again.mock.calls[0]?.[0]).toBe("change");
    cleanup();
    show(PlanCard, card("plan", { steps: ["Round table"], approved: true }));
    expect(screen.queryByRole("button", { name: "Approve plan" })).toBeNull();
  });

  it("number a decision among the plan's questions", () => {
    show(DecisionCard, card("decision", { question: "Q?", options: [{ id: "a", label: "A" }], index: 1, total: 2 }));
    expect(screen.getByText("Decision 1 of 2")).toBeTruthy();
  });

  it("draw a decision's options; choosing one tells the agent and marks it", () => {
    const run = show(
      DecisionCard,
      card("decision", {
        question: "How should the migration fill old rows?",
        options: [
          { id: "backfill", label: "Backfill from Cycle", recommended: true },
          { id: "legacy", label: "One legacy round" },
        ],
      }),
    );
    expect(screen.getByText("Needs you")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /One legacy round/ }));
    expect(run).toHaveBeenCalledWith("choose", { name: "One legacy round", note: "option legacy", value: "legacy" });
    expect(screen.getByRole("button", { name: /One legacy round/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Needs you")).toBeNull();
    expect((screen.getByRole("button", { name: /Backfill/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("show a decision the agent recorded as chosen", () => {
    show(DecisionCard, card("decision", { question: "Q?", options: [{ id: "a", label: "A" }], chosen: "a" }));
    expect(screen.getByText("Chosen")).toBeTruthy();
    expect(screen.queryByText("Needs you")).toBeNull();
  });

  it("draw check chips with status and output links", () => {
    show(
      ChecksCard,
      card("checks", {
        checks: [
          { id: "build", label: "dotnet build", status: "passed" },
          { id: "api", label: "API tests", status: "failed", detail: "657", output: { path: "out/api.log", line: 3 } },
          { id: "lint", label: "lint", status: "running" },
        ],
      }),
    );
    expect(screen.getByText("dotnet build")).toBeTruthy();
    expect(screen.getByText("657")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Running" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open the output of API tests (Failed)" }));
    expect(opened).toEqual([{ path: "/repo/out/api.log", line: 2 }]);
  });

  it("draw findings; Fix selected sends the ticked ones and Skip all the open ones", () => {
    const run = show(
      FindingsCard,
      card("findings", {
        base: "origin/main",
        checkCount: 13,
        verdict: "Ready after two fixes. Nothing blocks the PR.",
        findings: [
          { id: "f1", severity: "major", text: "Tests check Cycle", file: { path: "T.cs", line: 41 } },
          { id: "f2", severity: "minor", text: "Second finding" },
          { id: "f3", severity: "info", text: "A note" },
          { id: "f4", severity: "minor", text: "Done already", fixed: true },
        ],
      }),
    );
    expect(screen.getByText("Pre-review against origin/main")).toBeTruthy();
    expect(screen.getByText("13 checks")).toBeTruthy();
    expect(screen.getByText("Ready after two fixes. Nothing blocks the PR.")).toBeTruthy();
    expect(screen.getByText("Fixed")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Fix finding 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix selected (1)" }));
    expect(run).toHaveBeenLastCalledWith("fixSelected", {
      name: "Fix selected",
      note: "fix findings f1",
      value: ["f1"],
    });
    fireEvent.click(screen.getByRole("button", { name: "Skip all" }));
    expect(run).toHaveBeenLastCalledWith("skipAll", { name: "Skip all", note: "skip findings f1, f2, f3" });
    fireEvent.click(screen.getByRole("button", { name: "Open T.cs:41" }));
    expect(opened).toEqual([{ path: "/repo/T.cs", line: 40 }]);
  });

  it("name findings by the pre-review's severities, point at the Commit tool window and mark their lines", () => {
    show(
      FindingsCard,
      card("findings", {
        changedFiles: 9,
        findings: [
          { id: "f1", severity: "major", text: "Tests check Cycle", file: { path: "T.cs", line: 41 } },
          { id: "f2", severity: "minor", text: "Second" },
          { id: "f3", severity: "info", text: "A note", file: "U.cs:3", fixed: true },
        ],
      }),
    );
    expect(screen.getByText("Medium")).toBeTruthy();
    expect(screen.getByText("Low")).toBeTruthy();
    expect(screen.getByText("Note")).toBeTruthy();
    expect(screen.getByText(/9 changed files are in the/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Commit tool window" })).toBeTruthy();
    // Only the open finding with a line is marked in the editor.
    expect([...useFindingMarks.getState().byCard.values()].flat()).toEqual([
      { path: "/repo/T.cs", line: 41, n: 1, severity: "major", text: "Tests check Cycle" },
    ]);
    cleanup();
    expect(useFindingMarks.getState().byCard.size).toBe(0);
  });

  it("draw commits with their file counts", () => {
    show(
      CommitsCard,
      card("commits", {
        commits: [
          { sha: "0123456789abcdef", subject: "Store the round in its own table", files: 6 },
          { subject: "Cover each path in tests", files: 1 },
        ],
      }),
    );
    expect(screen.getByText("2 commits")).toBeTruthy();
    expect(screen.getByText("01234567")).toBeTruthy();
    expect(screen.getByText("6 files")).toBeTruthy();
    expect(screen.getByText("1 file")).toBeTruthy();
    // Made, or planned without their files: nothing to commit.
    expect(screen.queryByRole("button", { name: "Commit" })).toBeNull();
  });

  it("offer Commit and Commit and Push while commits are planned with their files", () => {
    const planned = {
      commits: [
        { sha: "abc", subject: "Made", files: 1 },
        { subject: "Tests", files: ["a.ts"] },
      ],
    };
    const run = show(CommitsCard, card("commits", planned));
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    fireEvent.click(screen.getByRole("button", { name: "Commit and Push" }));
    expect(run.mock.calls.map((c) => c[0])).toEqual(["commit", "commitAndPush"]);
    cleanup();

    show(CommitsCard, card("commits", planned, { state: "dismissed" }));
    expect(screen.queryByRole("button", { name: "Commit" })).toBeNull();
    cleanup();

    show(CommitsCard, card("commits", { commits: [{ sha: "abc", subject: "Made", files: ["a.ts"] }] }));
    expect(screen.queryByRole("button", { name: "Commit and Push" })).toBeNull();
  });

  it("show a commit's files alone in Changes to push when its row is selected", () => {
    const shown: unknown[] = [];
    const off = registerAction({ id: "vcs.changesToPush.show", title: "Show", run: ({ arg }) => void shown.push(arg) });
    show(
      CommitsCard,
      card("commits", {
        commits: [
          { sha: "abc", subject: "Made", files: 1 },
          { subject: "Store the round", files: ["src/a.cs", "/abs/b.cs"] },
        ],
      }),
    );
    expect(screen.queryByRole("button", { name: /Made/ })).toBeNull();
    const row = screen.getByRole("button", { name: /Store the round/ });
    fireEvent.click(row);
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(shown).toEqual([{ only: ["/repo/src/a.cs", "/abs/b.cs"], label: "Store the round", task: "t1" }]);
    off();
  });

  it("ask before moving the ticket on a completed PR", () => {
    const run = show(
      CompletedCard,
      card("completed", {
        pr: { provider: "azureDevOps", id: "8768", url: "https://dev.azure.com/o/p/_git/r/pullrequest/8768" },
        target: "main",
        checklist: [{ text: "Review the migration SQL", done: true }, { text: "Check the API identity" }],
      }),
      "ORD-719",
    );
    expect(screen.getByText("PR 8768").getAttribute("href")).toBe("https://dev.azure.com/o/p/_git/r/pullrequest/8768");
    expect(screen.getByText("ORD-719").getAttribute("href")).toBe("https://jira.example.com/browse/ORD-719");
    expect(screen.getByRole("checkbox")).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(run).toHaveBeenCalledWith("confirm", {
      name: "Confirm",
      note: "move ORD-719 to Testing (the IDE has no Jira transition yet, so nothing changed in Jira)",
      value: { moveTicket: true, ticketKey: "ORD-719" },
    });
    cleanup();

    const again = show(CompletedCard, card("completed", {}), "ORD-719");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(again.mock.calls[0]![1]).toMatchObject({ note: "leave ORD-719 where it is", value: { moveTicket: false } });
  });

  it("confirm records the answer and runs the ticket transition when one is registered", async () => {
    const c = card("completed", {});
    const args: ChatCardActionArgs = {
      task: "t1",
      card: c,
      action: "confirm",
      value: { moveTicket: true, ticketKey: "ORD-719" },
    };
    await confirmCompleted(args);
    expect(useCompletedChoices.getState().choices.size).toBe(1);

    const transition = vi.fn();
    const off = registerAction({ id: TICKET_TRANSITION_ACTION, title: "Move Ticket", run: transition });
    await confirmCompleted(args);
    expect(transition.mock.calls[0]![0].arg).toEqual({ task: "t1", ticketKey: "ORD-719", step: "merged" });
    off();

    show(CompletedCard, c, "ORD-719");
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.getByText(/You chose to move/)).toBeTruthy();
    expect(chatCardActionId("completed", "confirm")).toBe("workflow.card.completed.confirm");
  });

  it("draw Back to Build with its round and live checklist", () => {
    show(
      BackToBuildCard,
      card("backToBuild", {
        round: 2,
        pr: { provider: "azureDevOps", id: "8768", url: "https://dev.azure.com/o/p/_git/r/pullrequest/8768" },
        checklist: [
          { text: "Add the round check", done: true, file: { path: "T.cs", line: 42 } },
          { text: "Run the scope tests", status: "running" },
          { text: "Commit and push to the PR" },
        ],
      }),
      "ORD-719",
    );
    expect(screen.getByText("Round 2")).toBeTruthy();
    expect(screen.getByText(/stays in Review in Jira/)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Done" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "In progress" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "To do" })).toBeTruthy();
  });

  it("show the agent's own buttons only while the card is active", () => {
    const actions = [
      { id: "rerun", label: "Run again", primary: true },
      { id: "approve", label: "Approve plan" },
    ];
    const run = show(PlanCard, card("plan", { steps: ["One"] }, { actions }));
    fireEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(run).toHaveBeenCalledWith("rerun");
    // The card's own Approve plan, not a second one from the agent.
    expect(screen.getAllByRole("button", { name: "Approve plan" })).toHaveLength(1);
    cleanup();
    show(PlanCard, card("plan", { steps: ["One"] }, { actions, state: "done" }));
    expect(screen.queryByRole("button", { name: "Run again" })).toBeNull();
    expect(screen.getByText("Done")).toBeTruthy();
  });
});

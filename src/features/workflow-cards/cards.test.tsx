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
import { commitsAsks, completedAsks, decisionAsks, findingsAsks, planAsks } from "./asks";
import { BackToBuildCard } from "./BackToBuildCard";
import { ChecksCard } from "./ChecksCard";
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
  useFindingMarks.setState({ byCard: new Map() });
});

let cards = 0;
/** A card of its own id: what the user ticked or typed is kept by card while the window is open. */
function card(kind: WorkflowCard["kind"], data: unknown, patch: Partial<WorkflowCard> = {}): WorkflowCard {
  return { id: `${kind}-${++cards}`, kind, state: "active", data, actions: [], updatedMs: Date.now(), ...patch };
}

function show(
  Card: ComponentType<ChatCardProps>,
  c: WorkflowCard,
  { surface = "dock", ...more }: Partial<ChatCardProps> = {},
) {
  const runAction = vi.fn((_id: string, _choice?: ChatCardChoice) => {});
  render(
    <Card
      task="t1"
      cwd="/repo"
      card={c}
      surface={surface}
      runAction={runAction}
      fallback={<div>plain card</div>}
      {...more}
    />,
  );
  return runAction;
}

const inChat = (more: Partial<ChatCardProps> = {}): Partial<ChatCardProps> => ({ surface: "chat", ...more });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** Opens a card's line in the conversation. */
const unfold = () => fireEvent.click(document.querySelector("summary")!);
/** Picks from the menu beside the main answer. */
function pressVariant(name: string) {
  press("More ways to answer");
  fireEvent.click(screen.getByRole("menuitem", { name }));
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

  it("show one line in the conversation while the request waits below, which leads to it", () => {
    const shown = vi.fn();
    show(
      PlanCard,
      card("plan", { steps: ["One", "Two"] }),
      inChat({ request: { state: "open", answer: null, show: shown } }),
    );
    expect(screen.queryByText("One")).toBeNull();
    press("PlanWaiting below");
    expect(shown).toHaveBeenCalledOnce();
  });

  it("keep the answer on the line, and offer to change it inside", () => {
    const ask = vi.fn();
    show(
      DecisionCard,
      card("decision", { question: "Q?", options: [{ id: "a", label: "A" }] }),
      inChat({ request: { state: "none", answer: "A", show: () => {}, ask } }),
    );
    expect(document.querySelector("summary")).toHaveTextContent("Q?A");
    unfold();
    press("Change Answer");
    expect(ask).toHaveBeenCalledOnce();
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
    press("Open src/ScopeConfiguration.cs:24");
    expect(opened).toEqual([{ path: "/repo/src/ScopeConfiguration.cs", line: 23 }]);
    const step = screen.getByText("AutoInclude the round").closest("li")!;
    expect(step.getAttribute("aria-current")).toBe("step");
  });

  it("ask for the plan's approval, or what should change", () => {
    const run = show(PlanCard, card("plan", { steps: ["Round table"], document: "docs/CRT-719 expanded story.md" }));
    expect(screen.getByRole("region", { name: "Build it this way?" })).toBeTruthy();
    press("Open in editor");
    expect(opened).toEqual([{ path: "/repo/docs/CRT-719 expanded story.md", line: undefined }]);
    press("Approve plan");
    expect(run).toHaveBeenCalledWith("approve", {
      name: "Approve plan",
      note: "the plan is approved; start building it",
    });
    press("Change…");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("What should change?"), { target: { value: "Keep Cycle" } });
    press("Send");
    expect(run).toHaveBeenLastCalledWith("change", {
      name: "Change the plan",
      note: "the user wants a different plan: Keep Cycle",
    });
    cleanup();
    show(PlanCard, card("plan", { steps: ["Round table"], approved: true }), inChat());
    expect(document.querySelector("summary")).toHaveTextContent("PlanApproved");
    expect(screen.queryByRole("button", { name: "Approve plan" })).toBeNull();
  });

  it("keep what was typed while another request shows", () => {
    const c = card("plan", { steps: ["Round table"] });
    show(PlanCard, c);
    press("Change…");
    fireEvent.change(screen.getByLabelText("What should change?"), { target: { value: "Half a thought" } });
    cleanup();
    show(PlanCard, c);
    expect(screen.getByLabelText("What should change?")).toHaveValue("Half a thought");
  });

  it("mark a decision's option on a click and send it with Answer", () => {
    const run = show(
      DecisionCard,
      card("decision", {
        question: "How should the migration fill old rows?",
        options: [
          { id: "backfill", label: "Backfill from Cycle", recommended: true },
          { id: "legacy", label: "One legacy round" },
        ],
        index: 1,
        total: 2,
      }),
    );
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByText("Recommended")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /One legacy round/ }));
    expect(run).not.toHaveBeenCalled();
    press("Answer");
    expect(run).toHaveBeenCalledWith("choose", { name: "One legacy round", note: "option legacy", value: "legacy" });
    fireEvent.change(screen.getByLabelText("Another answer"), { target: { value: "Leave them\nempty" } });
    press("Answer");
    expect(run.mock.calls.at(-1)![1]).toMatchObject({ note: "the user's own answer" });
    press("Skip");
    expect(run).toHaveBeenLastCalledWith("skip", { name: "Skip", note: "decide it yourself" });
  });

  it("show a decision the agent recorded as chosen", () => {
    show(DecisionCard, card("decision", { question: "Q?", options: [{ id: "a", label: "A" }], chosen: "a" }), inChat());
    expect(document.querySelector("summary")).toHaveTextContent("Q?A");
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
  });

  it("say how the checks went in one line; a failure opens it", () => {
    const checks = [
      { id: "build", label: "dotnet build", status: "passed" },
      { id: "api", label: "API tests", status: "failed", detail: "657", output: { path: "out/api.log", line: 3 } },
      { id: "lint", label: "lint", status: "running" },
    ];
    show(ChecksCard, card("checks", { checks }), inChat());
    expect(document.querySelector("summary")).toHaveTextContent("1 of 3 checks failed");
    expect(screen.getByText("657")).toBeTruthy();
    press("Open the output of API tests (Failed)");
    expect(opened).toEqual([{ path: "/repo/out/api.log", line: 2 }]);
    cleanup();

    const passed = checks.slice(0, 2).map((c) => ({ ...c, status: "passed" }));
    show(ChecksCard, card("checks", { checks: passed }), inChat());
    expect(document.querySelector("summary")).toHaveTextContent("dotnet build and API tests passed");
    expect(screen.queryByText("657")).toBeNull();
    cleanup();

    show(ChecksCard, card("checks", { checks: [passed[0], checks[2]] }), inChat());
    expect(document.querySelector("summary")).toHaveTextContent("Running lint1 of 2");
  });

  it("ask which findings to fix: Fix sends the ticked ones and Skip all the open ones", () => {
    const run = show(
      FindingsCard,
      card("findings", {
        base: "origin/main",
        verdict: "Ready after two fixes. Nothing blocks the PR.",
        findings: [
          { id: "f1", severity: "major", text: "Tests check Cycle", file: { path: "T.cs", line: 41 } },
          { id: "f2", severity: "minor", text: "Second finding" },
          { id: "f3", severity: "info", text: "A note" },
          { id: "f4", severity: "minor", text: "Done already", fixed: true },
        ],
      }),
    );
    expect(screen.getByText("Ready after two fixes. Nothing blocks the PR.")).toBeTruthy();
    // What is fixed already isn't asked about.
    expect(screen.queryByText("Done already")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Fix finding 2" }));
    press("Fix 1");
    expect(run).toHaveBeenLastCalledWith("fixSelected", { name: "Fix 1", note: "fix findings f1", value: ["f1"] });
    press("Skip all");
    expect(run).toHaveBeenLastCalledWith("skipAll", { name: "Skip all", note: "skip findings f1, f2, f3" });
    press("Open T.cs:41");
    expect(opened).toEqual([{ path: "/repo/T.cs", line: 40 }]);
  });

  it("report findings in one line, named by severity, and mark their lines in the editor", () => {
    const c = card("findings", {
      base: "origin/main",
      findings: [
        { id: "f1", severity: "major", text: "Tests check Cycle", file: { path: "T.cs", line: 41 } },
        { id: "f2", severity: "minor", text: "Second" },
        { id: "f3", severity: "info", text: "A note", file: "U.cs:3", fixed: true },
      ],
    });
    show(FindingsCard, c, inChat());
    expect(document.querySelector("summary")).toHaveTextContent("Review against origin/main1 of 3 fixed");
    unfold();
    expect(screen.getByText("Medium")).toBeTruthy();
    expect(screen.getByText("Low")).toBeTruthy();
    expect(screen.getByText("Note")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show changes" })).toBeTruthy();
    // Only the open finding with a line is marked, and once: the request above the box is the same card.
    const marks = [{ path: "/repo/T.cs", line: 41, n: 1, severity: "major", text: "Tests check Cycle" }];
    expect([...useFindingMarks.getState().byCard.values()].flat()).toEqual(marks);
    show(FindingsCard, c);
    expect([...useFindingMarks.getState().byCard.values()].flat()).toEqual(marks);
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
      inChat(),
    );
    expect(document.querySelector("summary")).toHaveTextContent("2 commitsPlanned");
    unfold();
    expect(screen.getByText("01234567")).toBeTruthy();
    expect(screen.getByText("6 files")).toBeTruthy();
    expect(screen.getByText("1 file")).toBeTruthy();
  });

  it("ask to make the planned commits, with Commit and Push in the button's menu", () => {
    const planned = {
      commits: [
        { sha: "abc", subject: "Made", files: 1 },
        { subject: "Tests", files: ["a.ts"] },
      ],
    };
    const run = show(CommitsCard, card("commits", planned));
    expect(screen.getByRole("region", { name: "Make this commit?" })).toBeTruthy();
    expect(screen.queryByText("Made")).toBeNull();
    press("Commit");
    pressVariant("Commit and Push");
    expect(run.mock.calls.map((c) => c[0])).toEqual(["commit", "commitAndPush"]);
    cleanup();

    show(CommitsCard, card("commits", planned, { state: "dismissed" }));
    expect(screen.queryByRole("button", { name: "Commit" })).toBeNull();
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
    const row = screen.getByRole("button", { name: /Store the round/ });
    fireEvent.click(row);
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(shown).toEqual([{ only: ["/repo/src/a.cs", "/abs/b.cs"], label: "Store the round", task: "t1" }]);
    off();
  });

  it("ask before moving the ticket on a completed PR", () => {
    const completed = {
      pr: { provider: "azureDevOps", id: "8768", url: "https://dev.azure.com/o/p/_git/r/pullrequest/8768" },
      target: "main",
      checklist: [{ text: "Review the migration SQL", done: true }, { text: "Check the API identity" }],
    };
    const run = show(CompletedCard, card("completed", completed), { ticketKey: "CRT-719" });
    expect(screen.getByRole("region", { name: "Move CRT-719 to Testing?" })).toBeTruthy();
    expect(screen.getByText("PR 8768").getAttribute("href")).toBe("https://dev.azure.com/o/p/_git/r/pullrequest/8768");
    press("Move to Testing");
    expect(run).toHaveBeenCalledWith("confirm", {
      name: "Move to Testing",
      note: "move CRT-719 to Testing (the IDE has no Jira transition yet, so nothing changed in Jira)",
      value: { ticketKey: "CRT-719" },
    });
    press("Not now");
    expect(run).toHaveBeenLastCalledWith("notNow", { name: "Not now", note: "leave CRT-719 where it is" });
    cleanup();

    show(CompletedCard, card("completed", completed), inChat({ ticketKey: "CRT-719" }));
    expect(document.querySelector("summary")).toHaveTextContent("Pull request 8768 completed1 of 2 done");
  });

  it("confirm runs the ticket transition when one is registered", async () => {
    const args: ChatCardActionArgs = {
      task: "t1",
      card: card("completed", {}),
      action: "confirm",
      value: { ticketKey: "CRT-719" },
    };
    await confirmCompleted(args);
    const transition = vi.fn();
    const off = registerAction({ id: TICKET_TRANSITION_ACTION, title: "Move Ticket", run: transition });
    await confirmCompleted(args);
    expect(transition.mock.calls[0]![0].arg).toEqual({ task: "t1", ticketKey: "CRT-719", step: "merged" });
    off();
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
      inChat({ ticketKey: "CRT-719" }),
    );
    expect(document.querySelector("summary")).toHaveTextContent("Back to build, round 21 of 3 done");
    unfold();
    expect(screen.getByText(/stays in Review in Jira/)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Done" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "In progress" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "To do" })).toBeTruthy();
  });

  it("put the agent's own buttons in the main answer's menu, only while the card is active", () => {
    const actions = [
      { id: "rerun", label: "Run again", primary: true },
      { id: "approve", label: "Approve plan" },
    ];
    const run = show(PlanCard, card("plan", { steps: ["One"] }, { actions }));
    // The card's own Approve plan, not a second one from the agent.
    expect(screen.getAllByRole("button", { name: "Approve plan" })).toHaveLength(1);
    pressVariant("Run again");
    expect(run).toHaveBeenCalledWith("rerun");
    cleanup();
    show(PlanCard, card("plan", { steps: ["One"] }, { actions, state: "done" }));
    expect(screen.queryByRole("button", { name: "More ways to answer" })).toBeNull();
  });
});

describe("what the cards ask", () => {
  const where = { task: "t1", ticketKey: null };

  it("only while there is something to answer", () => {
    expect(planAsks(card("plan", { steps: ["One"] }), where)?.title).toBe("Build it this way?");
    expect(planAsks(card("plan", { steps: ["One"], approved: true }), where)).toBeNull();
    expect(planAsks(card("plan", { steps: [{ text: "One", done: true }] }), where)).toBeNull();
    const options = [{ id: "a", label: "A" }];
    expect(decisionAsks(card("decision", { question: "Q?", options }), where)?.title).toBe("Q?");
    expect(decisionAsks(card("decision", { question: "Q?", options, chosen: "a" }), where)).toBeNull();
    const finding = { id: "f1", severity: "major", text: "Cycle" };
    expect(findingsAsks(card("findings", { findings: [finding] }), where)?.parts).toEqual(["f1\nCycle"]);
    expect(findingsAsks(card("findings", { findings: [{ ...finding, fixed: true }] }), where)).toBeNull();
    // Made, or planned without their files: nothing to commit.
    expect(commitsAsks(card("commits", { commits: [{ sha: "a", subject: "S", files: ["a"] }] }), where)).toBeNull();
    expect(commitsAsks(card("commits", { commits: [{ subject: "S", files: 1 }] }), where)).toBeNull();
    expect(commitsAsks(card("commits", { commits: [{ subject: "S", files: ["a"] }] }), where)?.parts).toEqual(["S"]);
    expect(completedAsks(card("completed", {}), where)).toBeNull();
    expect(completedAsks(card("completed", {}), { task: "t1", ticketKey: "CRT-7" })?.title).toBe(
      "Move CRT-7 to Testing?",
    );
  });
});

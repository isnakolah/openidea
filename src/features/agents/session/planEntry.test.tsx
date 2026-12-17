import type { AgentEntry, AgentPlanItem, AgentTask } from "@/bindings";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAgents } from "../store";
import { Stream } from "./Stream";
import { PlanEntry } from "./toolEntries";
import styles from "../Session.module.css";

function makeTask(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    id: "t1",
    title: "Test task",
    provider: "claude",
    cwd: "/repo",
    status: "idle",
    isolation: "local",
    branch: "main",
    base: "main",
    error: null,
    createdMs: 1,
    updatedMs: 1,
    config: [],
    queue: [],
    ...overrides,
  } as AgentTask;
}

const sampleItems: AgentPlanItem[] = [
  { content: "Inspect backend", status: "completed" },
  { content: "Update UI", status: "in_progress" },
  { content: "Run tests", status: "pending" },
];

const sampleGoal = "Ship the goal view";

beforeEach(() => {
  useAgents.setState({ changes: new Map(), providers: [] });
  vi.restoreAllMocks();
});

describe("PlanEntry", () => {
  it("renders a collapsed single-line summary and expands to show all steps", () => {
    render(<PlanEntry items={sampleItems} />);

    const summary = screen.getByText("Plan 1/3").closest("summary")!;
    expect(summary).toHaveTextContent("Update UI");
    expect(screen.queryByText("Inspect backend")).not.toBeInTheDocument();
    expect(screen.queryByText("Run tests")).not.toBeInTheDocument();

    fireEvent.click(summary);
    expect(screen.getByText("Inspect backend")).toBeInTheDocument();
    expect(screen.getByText("Run tests")).toBeInTheDocument();
  });

  it("shows the plan's progress as the composer strip's bars", () => {
    render(<PlanEntry items={sampleItems} />);
    const bars = screen
      .getByText("Plan 1/3")
      .closest("summary")!
      .querySelector("[aria-hidden='true'] > span")!.parentElement!;
    expect(bars.children).toHaveLength(3);
    expect(bars.children[0]!.className).toMatch(/barDone/);
    expect(bars.children[1]!.className).toMatch(/barNow/);
    expect(bars.children[2]!.className).toBe("");
  });

  it("marks each step done, current or to come", () => {
    render(<PlanEntry items={sampleItems} />);
    fireEvent.click(screen.getByText("Plan 1/3").closest("summary")!);
    expect(screen.getByRole("img", { name: "Done" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "In progress" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Not started" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")[1]).toHaveAttribute("aria-current", "step");
  });

  it("shows the plan's goal in the summary and above the steps", () => {
    const goal = "Ship the goal view";
    render(<PlanEntry items={sampleItems} explanation={goal} />);

    const summary = screen.getByText("Plan 1/3").closest("summary")!;
    expect(summary).toHaveTextContent(goal);
    expect(summary).not.toHaveTextContent("Update UI");

    fireEvent.click(summary);
    const heading = screen.getByText(goal, { selector: `.${styles.planGoal}` });
    expect(heading).toHaveClass(styles.planGoal!);
    expect(heading.parentElement?.firstElementChild).toBe(heading);
    expect(heading.parentElement).toContainElement(screen.getByText("Inspect backend"));
  });

  it("keeps an opened plan expanded when a new tool call moves it into a process run", () => {
    const plan: AgentEntry = { type: "plan", items: sampleItems };
    const tool: AgentEntry = {
      type: "tool",
      id: "read",
      kind: "read",
      title: "Read fixture",
      status: "completed",
      locations: [],
      output: null,
      diffs: [],
    };
    const task = makeTask();
    const stream = (entries: AgentEntry[]) => (
      <Stream
        task={task}
        revision={entries.length}
        entries={entries}
        loadError={null}
        subagent={null}
        fontZoom={0}
        finding={false}
        findFocus={0}
        onCloseFind={() => {}}
        onOpenSubagent={() => {}}
      />
    );
    const { rerender } = render(stream([plan]));
    fireEvent.click(screen.getByText("Plan 1/3").closest("summary")!);
    expect(screen.getByText("Inspect backend")).toBeInTheDocument();

    rerender(stream([plan, tool]));
    fireEvent.click(screen.getByText("Read 1 file").closest("summary")!);
    const planDetails = screen.getByText("Plan 1/3").closest("details")!;
    expect(planDetails).toHaveAttribute("open");
    expect(within(planDetails).getByText("Inspect backend")).toBeInTheDocument();
  });

  it("folds plan updates inside a process run", () => {
    const entries: AgentEntry[] = [
      {
        type: "user",
        text: "Fix it",
        attachments: [],
        images: [],
        sentMs: 1000,
        steered: false,
      },
      {
        type: "tool",
        id: "t1",
        kind: "read",
        title: "Read src/a.ts",
        status: "completed",
        locations: [],
        output: null,
        diffs: [],
      },
      { type: "plan", items: sampleItems, explanation: sampleGoal },
      {
        type: "tool",
        id: "t2",
        kind: "execute",
        title: "pnpm test",
        status: "completed",
        locations: [],
        output: null,
        diffs: [],
      },
      { type: "agent", text: "All done" },
    ];
    render(
      <Stream
        task={makeTask()}
        revision={0}
        entries={entries}
        loadError={null}
        subagent={null}
        fontZoom={0}
        finding={false}
        findFocus={0}
        onCloseFind={() => {}}
        onOpenSubagent={() => {}}
      />,
    );

    const runSummary = screen.getByText(/^Ran 1 command · Read 1 file$/).closest("summary")!;
    expect(screen.queryByText("Plan 1/3")).not.toBeInTheDocument();

    fireEvent.click(runSummary);
    const planSummary = screen.getByText("Plan 1/3").closest("summary")!;
    expect(planSummary).toHaveTextContent(sampleGoal);

    fireEvent.click(planSummary);
    const planDetails = planSummary.parentElement!;
    expect(within(planDetails).getByText(sampleGoal, { selector: `.${styles.planGoal}` })).toBeInTheDocument();
    expect(within(planDetails).getByText("Inspect backend")).toBeInTheDocument();
    expect(within(planDetails).getByText("Run tests")).toBeInTheDocument();
  });
});

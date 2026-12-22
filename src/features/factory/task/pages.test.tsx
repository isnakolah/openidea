import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiffData } from "@/features/vcs/diffInput";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";
import { tableForTwo } from "../sample/table";
import { patchAToB, INSET, PAY_FOOTER, ROOT } from "../sample/task-files";
import { holdDecision, task41, task47, task50 } from "../sample/task-others";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { ChangesPage } from "./ChangesPage";
import { Overview } from "./Overview";
import { landOn, usePlace } from "./open";
import { beforeIt, candidateOf, tabKey } from "./places";
import { TaskPage } from "./TaskPage";

const world = vi.hoisted(() => ({
  opened: vi.fn(),
  shown: vi.fn(),
  diff: vi.fn(),
  run: vi.fn(async () => true),
  place: false,
}));
vi.mock("@/platform/ipc", async (load) => ({ ...(await load<object>()), isTauri: () => true }));
vi.mock("@/platform/actions", async (load) => ({
  ...(await load<object>()),
  executeAction: world.run,
  getAction: () => (world.place ? {} : undefined),
}));
vi.mock("@/platform/project", async (load) => ({
  ...(await load<object>()),
  useProject: Object.assign((pick: (s: object) => unknown) => pick({ project: { root: ROOT } }), {
    getState: () => ({ project: { root: ROOT } }),
    subscribe: () => () => {},
  }),
}));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  editorService: () => ({ openInput: world.opened }),
}));
vi.mock("@/features/vcs/DiffEditor", () => ({
  DiffEditor: ({ input }: { input: EditorInput }) => {
    world.shown(input.data);
    return <div role="region" aria-label="Diff" />;
  },
}));
vi.mock("../client", () => ({
  factoryClient: () => ({
    candidateDiff: world.diff,
    proof: async () => ({ mime: "text/plain", text: "", base64: null }),
  }),
}));

const show = (detail: TaskDetail) =>
  useFactory.setState({ factory: tableForTwo(), openTask: 42, details: new Map([[42, detail]]) });

beforeEach(() => {
  vi.clearAllMocks();
  world.place = false;
  world.diff.mockResolvedValue(patchAToB);
  useFactory.setState(useFactory.getInitialState(), true);
  usePlace.setState({ from: null, show: null, land: null });
});

describe("what changed", () => {
  it("shows the change a question proposes before anything is built", () => {
    show(task50());
    useFactory.setState({ factory: tableForTwo({ decisions: [holdDecision] }) });
    render(<ChangesPage detail={task50()} against={null} />);
    expect(screen.getByText("Nothing is changed until you answer.")).toBeInTheDocument();
  });

  const last = () => world.shown.mock.lastCall![0] as DiffData;

  it("compares the real files with the commit the work started from", async () => {
    render(<ChangesPage detail={task42("10:55")} letter="B" against={null} />);
    await screen.findByRole("region", { name: "Diff" });
    const { left, right, chain } = last();
    expect(left).toMatchObject({ type: "rev", rev: "5d20b7f1", label: "Where it started" });
    expect(right).toMatchObject({ type: "rev", rev: "c81d4b72" });
    expect(chain).toHaveLength(3);
    expect(world.diff).toHaveBeenCalledWith(42, "B", null);
  });

  it("compares with an earlier try", async () => {
    render(<ChangesPage detail={task42("10:55")} letter="B" against="A" />);
    await screen.findByRole("region", { name: "Diff" });
    expect(world.diff).toHaveBeenCalledWith(42, "B", "A");
    expect(last().left).toMatchObject({ type: "rev", label: "Try A" });
  });

  it("offers no diff when the start is not known", async () => {
    const detail = task42("10:55");
    const candidates = detail.candidates.map((c) => ({ ...c, base: "" }));
    render(<ChangesPage detail={{ ...detail, candidates }} letter="B" against={null} />);
    expect(await screen.findByText(PAY_FOOTER)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in the Diff Editor" })).toBeNull();
  });

  it("shows only what was edited under one access", async () => {
    const detail = task42("10:41");
    const grant = detail.grants[0]!;
    const made = candidateOf(detail, grant)!;
    expect([made.letter, beforeIt(detail, made)?.letter]).toEqual(["B", "A"]);
    render(<ChangesPage detail={detail} letter="B" against="A" grant={grant.id} />);
    expect(screen.getByText("Edited under a grant from the Lead · ended 10:41")).toBeInTheDocument();
    await screen.findByRole("region", { name: "Diff" });
    expect(last()).toMatchObject({ path: `${ROOT}/${INSET}` });
    // The only file: there is nothing to go on to.
    expect(last().chain).toBeUndefined();
    const tab = { task: 42, view: "changes" as const, letter: "B", against: "A" };
    expect(tabKey({ ...tab, grant: grant.id })).not.toBe(tabKey(tab));
  });

  it("says so when nothing was built under the access yet", () => {
    const detail = task42("10:33");
    render(<ChangesPage detail={detail} against={null} grant={detail.grants[0]!.id} />);
    expect(screen.getByText("What was changed there shows here once it is built.")).toBeInTheDocument();
  });
});

describe("the page of a task", () => {
  const open = (detail: TaskDetail, over: Partial<FactorySnapshot> = {}) => {
    show(detail);
    const factory = tableForTwo(over);
    useFactory.setState({ factory });
    return render(<Overview detail={detail} factory={factory} />);
  };
  const names = /Builder|Tester|Designer/;

  it("says how far it is and what works, and why something does not", () => {
    const { container } = open(task42("10:24"));
    expect(screen.getByRole("list", { name: "How far it is" })).toHaveTextContent(
      /Planned.*Building.*Trying it out.*Done/,
    );
    expect(container.querySelector("[aria-current=step]")).toHaveTextContent("Building");
    expect(container.querySelectorAll("[data-check]")).toHaveLength(task42("10:24").checks.length);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Finish mobile checkout #42");
  });

  it("names nobody of the team", () => {
    for (const detail of [task41(), task42("09:30"), task42("10:10"), task42("10:24"), task47()]) {
      const { container, unmount } = open(detail);
      expect(container.querySelector("ol, header")?.parentElement?.textContent).not.toMatch(names);
      unmount();
    }
  });

  it("shows both sides of a question and what else it touches", () => {
    open(task50(), { decisions: [holdDecision] });
    expect(screen.getByRole("list", { name: "How far it is" })).toHaveTextContent("Waits for you");
    expect(screen.getByRole("heading", { name: "What else it touches" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "About it" })).toBeNull();
  });

  it("tells what a finished task cost and which version it is in", () => {
    open(task41());
    const about = screen.getByRole("heading", { name: "About it" }).parentElement!;
    expect(about).toHaveTextContent("Version");
    expect(about).toHaveTextContent("Cost");
    expect(about).not.toHaveTextContent("Size");
  });

  it("offers to put a planned task off or to change it", () => {
    open(task47());
    expect(screen.getByRole("button", { name: "Not Now" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change It" })).toBeInTheDocument();
  });
});

describe("the keyboard", () => {
  const tab = { task: 42, view: "place" as const };
  const input = { kind: "factory.task", key: tabKey(tab), data: tab } as EditorInput;

  it("goes to the page of a task that was opened", async () => {
    show(task42("10:10"));
    const { container } = render(<TaskPage input={input} />);
    expect(document.activeElement).toBe(document.body);
    act(() => usePlace.setState({ land: tabKey(tab) }));
    expect(document.activeElement).toBe(container.querySelector("[data-factory-task]"));
    expect(usePlace.getState().land).toBeNull();
  });

  it("goes on to the page from the editor's frame around it", () => {
    show(task42("10:10"));
    const { container } = render(
      <div data-editor-focus="" tabIndex={-1}>
        <TaskPage input={input} />
      </div>,
    );
    act(() => container.querySelector<HTMLElement>("[data-editor-focus]")!.focus());
    expect(document.activeElement).toBe(container.querySelector("[data-factory-task]"));
  });

  it("stays with someone who writes", () => {
    render(<textarea aria-label="draft" />);
    screen.getByLabelText("draft").focus();
    const page = document.body.appendChild(document.createElement("div"));
    page.tabIndex = -1;
    landOn(page);
    expect(document.activeElement).toBe(screen.getByLabelText("draft"));
    page.remove();
  });
});

describe("a task in review", () => {
  const tab = { task: 42, view: "place" as const };
  const input = { kind: "factory.task", key: tabKey(tab), data: tab } as EditorInput;

  it("shows its ticket and its pull request, each with a way to open it", () => {
    const base = task42("10:10");
    const detail: TaskDetail = {
      ...base,
      card: {
        ...base.card,
        state: "review",
        ticket: "CRT-722",
        pullRequest: {
          provider: "azureDevOps",
          id: 8768,
          url: "https://dev.azure.com/example/project/_git/repo/pullrequest/8768",
          title: "[CRT-722] Clearer declined-card message",
          source: "fix/CRT-722-declined-card-message",
          target: "main",
          state: "open",
          approvals: 1,
          rejections: 0,
          checks: "build running",
          threads: 2,
          candidate: "A",
          pushed: "4f1c2ab",
          mergeCommit: null,
          openedMs: 0,
          checkedMs: null,
        },
      },
      ticket: {
        key: "CRT-722",
        title: "Clearer declined-card message",
        kind: "Bug",
        url: "https://jira.example/CRT-722",
      },
    };
    show(detail);
    render(<TaskPage input={input} />);
    expect(screen.getByText("In review")).toBeInTheDocument();
    expect(screen.getByText("Pull request 8768")).toBeInTheDocument();
    expect(screen.getByText("build running")).toBeInTheDocument();
    expect(screen.getByText("Replies in the pull request are yours.", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open the Pull Request" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "CRT-722" })).toBeInTheDocument();
  });
});

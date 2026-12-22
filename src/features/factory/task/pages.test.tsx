import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";
import { tableForTwo } from "../sample/table";
import { patchAToB, INSET, PAY_FOOTER, ROOT } from "../sample/task-files";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { ChangesPage } from "./ChangesPage";
import { CandidatePage } from "./CandidatePage";
import { landOn, usePlace } from "./open";
import { beforeIt, candidateOf, tabKey } from "./places";
import { TaskPage } from "./TaskPage";

const world = vi.hoisted(() => ({ opened: vi.fn(), diff: vi.fn(), run: vi.fn(async () => true), place: false }));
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
  usePlace.setState({ left: null, opened: [], show: null, land: null });
});

describe("what changed", () => {
  it("opens the real files against the commit the work started from", async () => {
    render(<ChangesPage detail={task42("10:55")} letter="B" against={null} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Open in the Diff Editor" }))[0]!);
    const { data } = world.opened.mock.calls[0]![0] as { data: { left: object; right: object } };
    expect(data.left).toMatchObject({ type: "rev", rev: "5d20b7f1", label: "Where it started" });
    expect(data.right).toMatchObject({ type: "rev", rev: "c81d4b72", label: "B" });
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
    expect(await screen.findByRole("button", { name: new RegExp(INSET) })).toBeInTheDocument();
    expect(screen.queryByText(PAY_FOOTER)).toBeNull();
    const tab = { task: 42, view: "changes" as const, letter: "B", against: "A" };
    expect(tabKey({ ...tab, grant: grant.id })).not.toBe(tabKey(tab));
  });

  it("says so when the access has no candidate yet", () => {
    const detail = task42("10:33");
    render(<ChangesPage detail={detail} against={null} grant={detail.grants[0]!.id} />);
    expect(screen.getByText("What Builder 1 changed shows here with the next candidate.")).toBeInTheDocument();
  });
});

describe("a candidate", () => {
  it("says what was expected of a failed check, and in short where there is no room", () => {
    const detail = task42("10:10");
    show(detail);
    let width = 900;
    const seen: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: (e: { contentRect: { width: number } }[]) => void) {
          seen.push(() => cb([{ contentRect: { width } }]));
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<CandidatePage detail={detail} />);
    expect(screen.getByText("Expected").nextSibling).toHaveTextContent(
      "The Pay button is fully visible and can be pressed.",
    );
    width = 500;
    act(() => seen.forEach((resize) => resize()));
    expect(screen.getByText("A fixed footer, 54 px tall, sits on top of Pay.")).toBeInTheDocument();
    expect(screen.queryByText("Expected")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText("Expected")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("opens where the result runs: the browser, or the kind's own place", () => {
    const detail = task42("10:10");
    show(detail);
    const factory = tableForTwo();
    const press = () => fireEvent.click(screen.getByRole("button", { name: /^Open .* in/ }));
    const view = render(<CandidatePage detail={detail} />);
    press();
    expect(world.run).toHaveBeenLastCalledWith("browser.openUrl", expect.anything());
    view.unmount();
    world.place = true;
    useFactory.setState({ factory: { ...factory, kind: { ...factory.kind, surface: "game" } } });
    render(<CandidatePage detail={detail} />);
    press();
    expect(world.run).toHaveBeenLastCalledWith("game.place", { task: 42 });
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
    expect(screen.getByText(/waits in its pull request/)).toBeInTheDocument();
    expect(screen.getByText("Pull request 8768")).toBeInTheDocument();
    expect(screen.getByText("build running")).toBeInTheDocument();
    expect(screen.getByText("Replies in the pull request are yours.", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open the Pull Request" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open the Ticket" })).toBeInTheDocument();
  });
});

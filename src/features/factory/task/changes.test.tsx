/** The Changes view with the IDE's own diff viewer in it. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DIFF_OPTIONS, saveDiffOptions, type DiffMode } from "@/features/vcs/diffOptions";
import { registerDiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import { useProject } from "@/platform/project";
import { setInvokeRoute } from "@/platform/tauriCore";
import { ContextMenuHost } from "@/ui";
import { useLineCoverage } from "@/workbench/contributions";
import { ORDER_SERVICE, ORDER_TESTS, orderCoverage, orderFileAt, orderPatch, task52 } from "../sample/changes";
import { tableForTwo } from "../sample/table";
import { ROOT } from "../sample/task-files";
import type { CommentCardView } from "../shared/CommentCard";
import { useFactory } from "../store";
import { ChangesPage } from "./ChangesPage";
import { changesDiffProvider } from "./changesDiff";
import { useChangesView } from "./changesView";

const world = vi.hoisted(() => ({ at: null as { path?: string; line?: number } | null, ask: vi.fn() }));
vi.mock("./taskViews", async (load) => ({ ...(await load<object>()), useTaskSubViewAt: () => world.at }));
vi.mock("./askLine", () => ({ askTeamAboutLine: world.ask }));
vi.mock("../client", () => ({ factoryClient: () => ({ candidateDiff: async () => orderPatch }) }));
vi.mock("../shared/CommentCard", () => ({
  CommentCard: ({ view, children }: { view: CommentCardView; children?: React.ReactNode }) => (
    <article aria-label={view.author}>
      {view.body}
      {children}
    </article>
  ),
}));

let off: () => void;

beforeEach(() => {
  world.at = null;
  world.ask.mockClear();
  off = registerDiffViewerProvider(changesDiffProvider);
  setInvokeRoute((command, args) => {
    if (command !== "vcs_file_at") return null;
    const { path, rev } = args as unknown as { path: string; rev: string };
    return Promise.resolve(orderFileAt(path, rev));
  });
  useProject.setState({ project: { root: ROOT } as never });
  useFactory.setState({ factory: tableForTwo(), details: new Map([[52, task52()]]) });
});
afterEach(() => {
  cleanup();
  off();
  setInvokeRoute(null);
  useProject.setState(useProject.getInitialState(), true);
  useFactory.setState(useFactory.getInitialState(), true);
  useChangesView.setState(useChangesView.getInitialState(), true);
  useLineCoverage.setState({ of: null });
  saveDiffOptions(DEFAULT_DIFF_OPTIONS);
});

function show(mode: DiffMode = "split") {
  saveDiffOptions({ ...DEFAULT_DIFF_OPTIONS, mode, collapse: false });
  render(
    <>
      <ChangesPage detail={task52()} against={null} />
      <ContextMenuHost />
    </>,
  );
}

/** The line of code above a card. */
const lineAbove = (card: HTMLElement) => card.closest(".cm-lineInlay")!.previousElementSibling!.textContent;

describe("the Changes view", () => {
  it.each(["split", "unified"] as const)("shows a thread under its line, %s", async (mode) => {
    show(mode);
    const note = await screen.findByRole("article", { name: "Reviewer" });
    expect(lineAbove(note)).toBe("        var now = clock.Now;");
    expect(screen.getByText("What the agents told each other, 3 lines")).toBeInTheDocument();
  });

  it("hides and shows the comments", async () => {
    show();
    await screen.findByRole("article", { name: "Reviewer" });
    const toggle = screen.getByRole("button", { name: "Show Comments" });
    expect(toggle).toHaveTextContent("2");
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull());
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(await screen.findByRole("article", { name: "Reviewer" })).toBeInTheDocument();
  });

  it("opens at the line a link asked for, with the caret on it", async () => {
    world.at = { path: ORDER_TESTS, line: 101 };
    show();
    const comment = await screen.findByRole("article", { name: "Noor Bakr" });
    const view = EditorView.findFromDOM(comment.closest<HTMLElement>(".cm-editor")!)!;
    await waitFor(() => expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(101));
  });

  it("names both sides, the worktree and the pull request", async () => {
    show();
    await screen.findByRole("article", { name: "Reviewer" });
    expect(screen.getByText("main")).toBeInTheDocument();
    expect(screen.getByText("fix/CRT-733-refuse-late-orders")).toBeInTheDocument();
    expect(screen.getByText("worktree")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pull request 8768" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1/3 files" })).toBeInTheDocument();
  });

  it("asks the team about the line that was clicked", async () => {
    show();
    const note = await screen.findByRole("article", { name: "Reviewer" });
    const line = [...note.closest(".cm-content")!.querySelectorAll(".cm-line")].find(
      (l) => l.textContent === "        var now = clock.Now;",
    )!;
    fireEvent.contextMenu(line, { clientX: 1, clientY: 1 });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ask the Team About This Line" }));
    expect(world.ask).toHaveBeenCalledWith(expect.objectContaining({ task: 52, path: ORDER_SERVICE, before: false }));
  });

  it("marks coverage on the changed lines only", async () => {
    useLineCoverage.setState({ of: orderCoverage });
    show();
    await screen.findByRole("article", { name: "Reviewer" });
    expect(document.querySelectorAll(".cm-factoryCoverageBar")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Show Coverage" }));
    // Six lines were measured, four of them are part of the change.
    await waitFor(() => expect(document.querySelectorAll(".cm-factoryCoverageBar")).toHaveLength(4));
  });
});

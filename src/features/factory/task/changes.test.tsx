/** The Changes view with the IDE's own diff viewer in it. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { DEFAULT_DIFF_OPTIONS, saveDiffOptions, type DiffMode } from "@/features/vcs/diffOptions";
import { registerDiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import { useProject } from "@/platform/project";
import { setInvokeRoute } from "@/platform/tauriCore";
import { ContextMenuHost } from "@/ui";
import { useLineCoverage } from "@/workbench/contributions";
import { ORDER_SERVICE, ORDER_TESTS, orderCoverage, orderFileAt, orderPatch, task52 } from "../sample/changes";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { ROOT } from "../sample/task-files";
import { setCommentBox } from "../shared/comments";
import { useFactory } from "../store";
import { ChangesPage } from "./ChangesPage";
import { changesDiffProvider } from "./changesDiff";
import { useChangesView } from "./changesView";

const world = vi.hoisted(() => ({
  at: null as { path?: string; line?: number } | null,
  ask: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("./taskViews", async (load) => ({ ...(await load<object>()), useTaskSubViewAt: () => world.at }));
vi.mock("./askLine", () => ({ askTeamAboutLine: world.ask }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));

let off: () => void;
let send: MockInstance<typeof sampleClient.act>;

beforeEach(() => {
  world.at = null;
  vi.clearAllMocks();
  send = vi.spyOn(sampleClient, "act");
  off = registerDiffViewerProvider(changesDiffProvider);
  setInvokeRoute((command, args) => {
    if (command !== "vcs_file_at") return null;
    const { path, rev } = args as unknown as { path: string; rev: string };
    return Promise.resolve(orderFileAt(path, rev));
  });
  useProject.setState({ project: { root: ROOT } as never });
  const factory = tableForTwo();
  const detail = task52();
  setScene({ factory, tasks: { 52: detail }, texts: { "52:A": orderPatch } });
  useFactory.setState({ factory, details: new Map([[52, detail]]) });
});
afterEach(() => {
  cleanup();
  off();
  setInvokeRoute(null);
  setCommentBox(52, null);
  setScene(null);
  send.mockRestore();
  useProject.setState(useProject.getInitialState(), true);
  useFactory.setState(useFactory.getInitialState(), true);
  useChangesView.setState(useChangesView.getInitialState(), true);
  useLineCoverage.setState({ of: null });
  saveDiffOptions(DEFAULT_DIFF_OPTIONS);
});

/** The task as the store has it, which is how its page gets it. */
function Page() {
  const detail = useFactory((s) => s.details.get(52));
  return detail ? <ChangesPage detail={detail} against={null} /> : null;
}

function show(mode: DiffMode = "split") {
  saveDiffOptions({ ...DEFAULT_DIFF_OPTIONS, mode, collapse: false });
  render(
    <>
      <Page />
      <ContextMenuHost />
    </>,
  );
}

/** A card of the diff. The viewer is loaded when it is first shown, which takes longer than a query waits by itself. */
const thread = (who: string) => screen.findByRole("article", { name: `Comment by ${who}` }, { timeout: 5_000 });

/** The line of code above a card. */
const lineAbove = (card: HTMLElement) => card.closest(".cm-lineInlay")!.previousElementSibling!.textContent;

describe("the Changes view", () => {
  it.each(["split", "unified"] as const)("shows a thread under its line, %s", async (mode) => {
    show(mode);
    const note = await thread("Reviewer");
    expect(lineAbove(note)).toBe("        var now = clock.Now;");
    expect(note).toHaveTextContent("Not blocking");
    // What the team answered each other stands in the note.
    const replies = [...note.querySelectorAll("[data-reply]")].map((r) => r.textContent);
    expect(replies).toEqual([
      expect.stringMatching(/^Builder 1.*uses the same reading of the clock/),
      expect.stringMatching(/^Reviewer.*Agreed, keep it\./),
    ]);
  });

  it("resolves the Reviewer's note, which then leaves its line", async () => {
    show();
    const note = await thread("Reviewer");
    fireEvent.click(within(note).getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull());
    expect(send.mock.calls).toEqual([[{ type: "commentThread", task: 52, comment: "note:now", status: "resolved" }]]);
    const toggle = screen.getByRole("button", { name: "Show Comments" });
    await waitFor(() => expect(toggle).toHaveTextContent("1"));
    await waitFor(() =>
      expect(world.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "The note is Resolved." })),
    );
    // It left the diff, so what said so brings it back.
    const [{ actions }] = world.notify.mock.lastCall as [{ actions: { label: string; run: () => void }[] }];
    expect(actions.map((a) => a.label)).toEqual(["Undo"]);
    actions[0]!.run();
    expect(await thread("Reviewer")).toBeInTheDocument();
    expect(send.mock.lastCall).toEqual([{ type: "commentThread", task: 52, comment: "note:now", status: "active" }]);
    await waitFor(() => expect(toggle).toHaveTextContent("2"));
    await waitFor(() => expect(world.notify.mock.lastCall![0]).toMatchObject({ title: "The note is Active." }));
    expect(world.notify.mock.lastCall![0]).not.toHaveProperty("actions");
  });

  it("answers the Reviewer's note on its line", async () => {
    show();
    const note = await thread("Reviewer");
    fireEvent.click(within(note).getByRole("button", { name: "Reply to the Reviewer" }));
    const field = await within(note).findByRole("textbox", { name: "Reply to Reviewer" });
    fireEvent.change(field, { target: { value: "Good, keep it." } });
    fireEvent.submit(field.closest("form")!);
    await waitFor(() => expect(note).toHaveTextContent("Good, keep it."));
    expect(send.mock.calls).toEqual([
      [{ type: "commentReply", task: 52, comment: "note:now", text: "Good, keep it." }],
    ]);
    await waitFor(() => expect(within(note).queryByRole("textbox")).toBeNull());
    expect(lineAbove(note)).toBe("        var now = clock.Now;");
  });

  it("hides and shows the comments", async () => {
    show();
    await thread("Reviewer");
    const toggle = screen.getByRole("button", { name: "Show Comments" });
    expect(toggle).toHaveTextContent("2");
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull());
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(await thread("Reviewer")).toBeInTheDocument();
  });

  it("opens at the line a link asked for, with the caret on it", async () => {
    world.at = { path: ORDER_TESTS, line: 101 };
    show();
    const comment = await thread("Noor Bakr");
    const view = EditorView.findFromDOM(comment.closest<HTMLElement>(".cm-editor")!)!;
    await waitFor(() => expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(101));
  });

  it("names both sides, the worktree and the pull request", async () => {
    show();
    await thread("Reviewer");
    expect(screen.getByText("main")).toBeInTheDocument();
    expect(screen.getByText("fix/CRT-733-refuse-late-orders")).toBeInTheDocument();
    expect(screen.getByText("worktree")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pull request 8768" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1/3 files" })).toBeInTheDocument();
  });

  it("asks the team about the line that was clicked", async () => {
    show();
    const note = await thread("Reviewer");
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
    await thread("Reviewer");
    expect(document.querySelectorAll(".cm-factoryCoverageBar")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Show Coverage" }));
    // Six lines were measured, four of them are part of the change.
    await waitFor(() => expect(document.querySelectorAll(".cm-factoryCoverageBar")).toHaveLength(4));
  });
});

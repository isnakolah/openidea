/** The Changes view with the IDE's own diff viewer in it. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { DEFAULT_DIFF_OPTIONS, loadDiffOptions, saveDiffOptions, type DiffMode } from "@/features/vcs/diffOptions";
import { registerDiffViewerProvider } from "@/features/vcs/diffViewerProviders";
import { provideVcsServices } from "@/features/vcs/services";
import { useVcs } from "@/features/vcs/store";
import { useProject } from "@/platform/project";
import { setInvokeRoute } from "@/platform/tauriCore";
import { ContextMenuHost } from "@/ui";
import { useLineCoverage } from "@/workbench/contributions";
import { ORDER_SERVICE, ORDER_TESTS, orderCoverage, orderFileAt, orderPatches, task52 } from "../sample/changes";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { ROOT } from "../sample/task-files";
import { setCommentBox } from "../shared/comments";
import { useFactory } from "../store";
import { ChangesPage } from "./ChangesPage";
import { changesDiffProvider } from "./changesDiff";
import { forgetPlaces, useChangesView } from "./changesView";
import { useReadWork } from "./workSoFar";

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

/** How wide the view is. */
let width = 1200;
let off: () => void;
let wide: MockInstance;
let send: MockInstance<typeof sampleClient.act>;

// The view loads the viewer when it is first shown; that is not what the first test waits for.
beforeAll(() => import("@/features/vcs/DiffEditor"), 60_000);
beforeEach(() => {
  world.at = null;
  width = 1200;
  wide = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  forgetPlaces();
  vi.clearAllMocks();
  send = vi.spyOn(sampleClient, "act");
  const offs = [provideVcsServices(), registerDiffViewerProvider(changesDiffProvider)];
  off = () => offs.forEach((stop) => stop());
  setInvokeRoute((command, args) => {
    if (command !== "vcs_file_at") return null;
    const { path, rev } = args as unknown as { path: string; rev: string };
    return Promise.resolve(orderFileAt(path, rev));
  });
  useProject.setState({ project: { root: ROOT } as never });
  const factory = tableForTwo();
  const detail = task52();
  setScene({ factory, tasks: { 52: detail }, texts: orderPatches });
  useFactory.setState({ factory, details: new Map([[52, detail]]) });
});
afterEach(() => {
  cleanup();
  wide.mockRestore();
  off();
  setInvokeRoute(null);
  setCommentBox(52, null);
  setScene(null);
  send.mockRestore();
  useProject.setState(useProject.getInitialState(), true);
  useVcs.setState(useVcs.getInitialState(), true);
  useFactory.setState(useFactory.getInitialState(), true);
  useChangesView.setState(useChangesView.getInitialState(), true);
  useLineCoverage.setState({ of: null });
  saveDiffOptions(DEFAULT_DIFF_OPTIONS);
});

/** The task as the store has it, which is how its page gets it. */
function Page() {
  const detail = useFactory((s) => s.details.get(52));
  return detail ? <ChangesPage detail={detail} /> : null;
}

function show(mode: DiffMode = "split") {
  saveDiffOptions({ ...DEFAULT_DIFF_OPTIONS, mode, collapse: false });
  return render(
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
  it.each(["split", "unified"] as const)("shows a thread under the changed lines it is about, %s", async (mode) => {
    show(mode);
    const note = await thread("Reviewer");
    // It is about the first of three added lines, which stay together.
    expect(lineAbove(note)).toBe('            return Refuse("Shop is closed");');
    expect(note).toHaveTextContent("Not blocking");
    // What the team answered each other stands in the note.
    expect(note).toHaveTextContent("Review by the team");
    expect(note).toHaveTextContent(/Builder 1.*15:00Yes\. The line that accepts the order uses the same reading/);
    // What they said beyond the answer is one click away.
    expect(note).not.toHaveTextContent("Agreed, keep it.");
    const more = within(note).getByRole("button", { name: "What the agents told each other, 3 lines" });
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(
      within(note)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual([
      expect.stringMatching(/^Reviewer → Builder 1 .*could be inlined/),
      expect.stringMatching(/^Builder 1 → Reviewer .*reads it again/),
      expect.stringMatching(/^Reviewer → Builder 1 Agreed, keep it\./),
    ]);
  });

  it("shows one pane where two leave no room, and keeps the choice for later", async () => {
    width = 500;
    show("split");
    await thread("Reviewer");
    expect(document.querySelectorAll(".cm-content")).toHaveLength(1);
    expect(loadDiffOptions().mode).toBe("split");
  });

  it("folds a resolved note to one line, where it is taken back", async () => {
    show();
    const note = await thread("Reviewer");
    const resolve = within(note).getByRole("button", { name: "Resolve" });
    resolve.focus();
    fireEvent.click(resolve);
    const undo = await within(note).findByRole("button", { name: "Undo" });
    expect(send.mock.calls).toEqual([[{ type: "commentThread", task: 52, comment: "note:now", status: "resolved" }]]);
    expect(note).toHaveTextContent("Resolved");
    expect(note).not.toHaveTextContent("variable needed");
    // Resolve went away with the keyboard on it.
    await waitFor(() => expect(undo).toHaveFocus());
    const toggle = screen.getByRole("button", { name: "Show Comments" });
    await waitFor(() => expect(toggle).toHaveTextContent("1"));
    fireEvent.click(undo);
    await waitFor(() => expect(note).toHaveTextContent("variable needed"));
    expect(send.mock.lastCall).toEqual([{ type: "commentThread", task: 52, comment: "note:now", status: "active" }]);
    await waitFor(() => expect(toggle).toHaveTextContent("2"));
    await waitFor(() => expect(within(note).getByRole("button", { name: "Reply to the Reviewer" })).toHaveFocus());
  });

  it("shows resolved threads again when the viewer's settings say so", async () => {
    const detail = task52();
    const [note, asked] = detail.comments!;
    const comments = [{ ...note!, thread: "resolved" as const, state: "closed" as const }, asked!];
    useFactory.setState({ details: new Map([[52, { ...detail, comments }]]) });
    show();
    await waitFor(() => expect(document.querySelector(".cm-content")).toHaveTextContent("Acme.Orders"), {
      timeout: 5_000,
    });
    expect(screen.queryByRole("article")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Diff Options/ }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Show Resolved Comments" }));
    const shown = await thread("Reviewer");
    expect(shown).not.toHaveTextContent("variable needed");
    fireEvent.click(within(shown).getByRole("button", { name: "Show the Comment" }));
    expect(shown).toHaveTextContent("variable needed");
    expect(within(shown).getByRole("button", { name: "Reopen" })).toBeInTheDocument();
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
    expect(lineAbove(note)).toBe('            return Refuse("Shop is closed");');
  });

  describe("a thread", () => {
    /** The task with notes on the lines of `path` that hold these texts, and their cards. */
    const on = async (path: string, ...texts: string[]) => {
      const lines = orderFileAt(path, "7c1e04d")!.split("\n");
      const detail = task52();
      const comments = texts.map((text, i) => ({
        ...detail.comments![0]!,
        id: `note:${i}`,
        author: `Author ${i + 1}`,
        role: null,
        path,
        line: lines.findIndex((l) => l.includes(text)),
      }));
      useFactory.setState({ details: new Map([[52, { ...detail, comments }]]) });
      world.at = { path };
      show();
      return Promise.all(texts.map((_, i) => thread(`Author ${i + 1}`)));
    };

    it("about a line that did not change stands right under it", async () => {
      const [card] = await on(ORDER_SERVICE, "var shop = shops.Get(order.ShopId);");
      expect(lineAbove(card!)).toBe("        var shop = shops.Get(order.ShopId);");
    });

    it("follows the one about an earlier line of the same block", async () => {
      const [later, first] = await on(ORDER_SERVICE, "now >= shop.ClosesAt", "var now = clock.Now;");
      expect(lineAbove(first!)).toBe('            return Refuse("Shop is closed");');
      expect(later!.closest(".cm-lineInlay")!.previousElementSibling).toBe(first!.closest(".cm-lineInlay"));
    });

    it("stays at its line when the end of the block is far from it", async () => {
      const [far, near] = await on(ORDER_TESTS, "Refuses_an_order_after_closing", "Refuses_an_order_at_closing_time");
      expect(lineAbove(far!)).toBe("    public void Refuses_an_order_after_closing()");
      expect(lineAbove(near!)).toBe("    }");
    });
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

  it("keeps the keyboard in the diff when it goes on to another file, and the file when the reader comes back", async () => {
    const focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const first = show();
    await thread("Reviewer");
    fireEvent.click(screen.getByRole("button", { name: "Compare Next File" }));
    await thread("Noor Bakr");
    await waitFor(() => expect(document.activeElement).toHaveClass("cm-content"));
    first.unmount();
    show();
    await thread("Noor Bakr");
    expect(screen.getByRole("button", { name: "2/3 files" })).toBeInTheDocument();
    focused.mockRestore();
  });

  it("names both sides, the worktree and the pull request", async () => {
    show();
    await thread("Reviewer");
    expect(screen.getByText("main")).toBeInTheDocument();
    expect(screen.getByText("fix/CRT-733-refuse-late-orders")).toBeInTheDocument();
    expect(screen.getByText("worktree")).toBeInTheDocument();
    // The file as the project names it, on both sides.
    expect(screen.getAllByTitle(new RegExp(`(main|orders) ${ORDER_SERVICE}$`))).toHaveLength(2);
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

describe("a project that is a folder of its repository", () => {
  const TOP = "/dev/acme";
  const TREE = "/dev/acme.worktrees/CRT-733";
  const read = vi.fn<(path: string, rev: string) => string | null>();
  const texts = () => [...document.querySelectorAll(".cm-content")].map((c) => c.textContent).join("\n");

  beforeEach(() => {
    read.mockReset();
    read.mockImplementation((path, rev) => orderFileAt(path.slice(TOP.length + 1), rev));
    setInvokeRoute((command, args) => {
      if (command !== "vcs_file_at") return null;
      const { path, rev } = args as unknown as { path: string; rev: string };
      return Promise.resolve(read(path, rev));
    });
    useProject.setState({ project: { root: `${TOP}/shop` } as never });
    useVcs.setState({ roots: [TOP] });
  });

  /** The task with its worktree, of which the project is a folder too. */
  const inTree = (over: Partial<ReturnType<typeof task52>> = {}) => {
    const detail = task52();
    return { ...detail, workspace: { ...detail.workspace, state: "ready" as const, path: `${TREE}/shop` }, ...over };
  };

  it("reads a try from the top of the repository, and its coverage from the top of the worktree", async () => {
    const of = vi.fn<(path: string) => null>(() => null);
    useLineCoverage.setState({ of });
    useFactory.setState({ details: new Map([[52, inTree()]]) });
    show();
    await waitFor(() => expect(texts()).toContain('return Refuse("Shop is closed");'), { timeout: 5_000 });
    expect(read).toHaveBeenCalledWith(`${TOP}/${ORDER_SERVICE}`, task52().candidates.at(-1)!.commit);
    expect(read.mock.calls.filter(([path]) => path.startsWith(`${TOP}/shop/`))).toEqual([]);
    expect(of).toHaveBeenCalledWith(`${TREE}/${ORDER_SERVICE}`);
  });

  it("reads unfinished work from the top of the worktree", async () => {
    const detail = inTree({ candidates: [] });
    const building = { ...detail, card: { ...detail.card, state: "building" as const, waitsIn: null } };
    const commit = task52().candidates.at(-1)!.commit;
    const work = vi
      .spyOn(sampleClient, "workDiff")
      .mockResolvedValue({ base: task52().candidates.at(-1)!.base!, diff: orderPatches["52:B"]! });
    const file = vi
      .spyOn(sampleClient, "readFile")
      .mockImplementation(async (path) => orderFileAt(path.slice(TREE.length + 1), commit) ?? "");
    const Building = () => {
      useReadWork(building);
      return <ChangesPage detail={building} />;
    };
    useFactory.setState({ details: new Map([[52, building]]) });
    render(<Building />);
    await waitFor(() => expect(texts()).toContain('return Refuse("Shop is closed");'), { timeout: 5_000 });
    expect(file).toHaveBeenCalledWith(`${TREE}/${ORDER_SERVICE}`);
    expect(file.mock.calls.filter(([path]) => path.startsWith(`${TREE}/shop/`))).toEqual([]);
    work.mockRestore();
    file.mockRestore();
  });
});

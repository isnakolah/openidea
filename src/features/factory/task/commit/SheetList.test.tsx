/** The sorted files beside the diff, as the Changes view shows them. The diff is a plain patch here. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { provideVcsServices } from "@/features/vcs/services";
import { useVcs } from "@/features/vcs/store";
import { executeAction, getAction, isActionEnabled } from "@/platform/actions";
import { getContext, setContext } from "@/platform/context";
import type { CommitSheet, Decision, TaskDetail } from "@/platform/ipc";
import { bindingsFor, installKeyboardDispatcher, useKeymap } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { setInvokeRoute } from "@/platform/tauriCore";
import { useLineCoverage } from "@/workbench/contributions";
import { ORDER_FLOW, ORDER_SERVICE, orderFileAt, orderPatch, task52 } from "../../sample/changes";
import { sampleClient } from "../../sample/client";
import { at } from "../../sample/people";
import { setScene } from "../../sample/scene";
import { decision, paymentRule, tableForTwo } from "../../sample/table";
import { ROOT } from "../../sample/task-files";
import { useFactory } from "../../store";
import { activateChanges } from "../activateChanges";
import { ChangesPage } from "../ChangesPage";
import { forgetPlaces, useChangesView, type ChangesAt } from "../changesView";
import { forgetLeaving } from "./moves";
import { API_TEST, ENV, left, MAPPER, secretAt, SETTINGS, sheetOf } from "./__tests__/testSheet";

const world = vi.hoisted(() => ({ at: null as object | null, notify: vi.fn() }));
vi.mock("../taskViews", async (load) => ({ ...(await load<object>()), useTaskSubViewAt: () => world.at }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));

/** What the host puts in the place of a value. */
const MASKED = `EXAM${"•".repeat(8)}`;
const leftPatch = [
  `diff --git a/${MAPPER} b/${MAPPER}`,
  `--- a/${MAPPER}`,
  `+++ b/${MAPPER}`,
  "@@ -20,1 +20,1 @@",
  "-    return new OrderView(order.Id);",
  "+    return new OrderView( order.Id);",
  `diff --git a/${ENV} b/${ENV}`,
  "new file mode 100644",
  "--- /dev/null",
  `+++ b/${ENV}`,
  "@@ -0,0 +1,2 @@",
  "+SHOP_CLOCK=22:00",
  `+PAYMENTS_KEY=${MASKED}`,
  "diff --git a/web/dist/app.js b/web/dist/app.js",
].join("\n");

let send: MockInstance<typeof sampleClient.act>;
let off: (() => void)[];

beforeEach(() => {
  world.at = null;
  forgetPlaces();
  forgetLeaving();
  vi.clearAllMocks();
  send = vi.spyOn(sampleClient, "act");
  useProject.setState({ project: { root: ROOT } as never });
  setContext("projectOpen", true);
  off = [provideVcsServices(), activateChanges(), installKeyboardDispatcher(window)];
});
afterEach(() => {
  cleanup();
  off.forEach((stop) => stop());
  setContext("projectOpen", false);
  setInvokeRoute(null);
  useKeymap.setState({ overrides: {} });
  useVcs.setState(useVcs.getInitialState(), true);
  setScene(null);
  send.mockRestore();
  useProject.setState(useProject.getInitialState(), true);
  useFactory.setState(useFactory.getInitialState(), true);
});

function Page() {
  const detail = useFactory((s) => s.details.get(52));
  return detail ? <ChangesPage detail={detail} /> : null;
}

function show(sheet: CommitSheet | null = sheetOf(), decisions: Decision[] = [], over: Partial<TaskDetail> = {}) {
  const factory = tableForTwo({ decisions });
  const detail: TaskDetail = { ...task52(), decisions, sheet, ...over };
  const texts = {
    "52:B": orderPatch,
    "52:sheet:left": leftPatch,
    "52:sheet:7c1e04c": orderPatch,
    "52:sheet:7c1e04d": orderPatch,
  };
  setScene({ factory, tasks: { 52: detail }, texts });
  useFactory.setState({ factory, details: new Map([[52, detail]]) });
  return render(<Page />);
}

const list = () => screen.getByRole("region", { name: "Changed files" });
const row = (name: string) => {
  const found = within(list())
    .getAllByRole("listitem")
    .find((r) => r.textContent?.includes(name));
  return within(found!).getAllByRole("button")[0]!;
};
const focusOn = (name: string) => act(() => row(name).focus());
const shown = () => list().querySelector('[aria-current="true"]')!.textContent;
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key, code: key === " " ? "Space" : key });
const heads = () =>
  within(list())
    .getAllByRole("heading")
    .map((h) => h.textContent);
const told = () => world.notify.mock.lastCall![0] as { title: string; actions?: { label: string; run: () => void }[] };

describe("the files of a hand-over", () => {
  it("stand in groups, with their reasons", () => {
    show();
    expect(heads()).toEqual(["Commits", "Left out"]);
    expect(row("OrderMapper.cs")).toHaveTextContent("Only reformatted");
    expect(within(list()).getByText("ORD-733 Refuse orders once the shop has closed")).toBeInTheDocument();
    expect(within(list()).getByRole("img", { name: "Holds a secret" })).toBeInTheDocument();
  });

  it("are walked through with the arrows, Home and End", () => {
    show();
    focusOn("OrderService.cs");
    press("ArrowDown");
    expect(document.activeElement).toBe(row("OrderServiceShould.cs"));
    expect(shown()).toContain("OrderServiceShould.cs");
    press("End");
    expect(shown()).toContain("app.js");
    press("ArrowDown");
    expect(document.activeElement).toBe(row("app.js"));
    press("Home");
    expect(document.activeElement).toBe(row("OrderService.cs"));
    // Tab stops at the list once.
    expect(list().querySelectorAll('[data-row][tabindex="0"]')).toHaveLength(1);
  });

  it("keep the keyboard when the commits are written anew and the row goes away", () => {
    show();
    focusOn("OrderService.cs");
    const detail = useFactory.getState().details.get(52)!;
    const sheet = sheetOf();
    const commits = sheet.commits.map((c) => ({
      ...c,
      commit: `${c.commit}0`,
      files: c.files.filter((f) => !f.path.endsWith("OrderService.cs")),
    }));
    act(() => useFactory.setState({ details: new Map([[52, { ...detail, sheet: { ...sheet, commits } }]]) }));
    expect(document.activeElement).toBe(list().querySelector('[data-row][aria-current="true"]'));
  });

  it("go out with Space; the next one of the list is shown and has the keyboard", async () => {
    show();
    focusOn("OrderService.cs");
    press(" ");
    await waitFor(() => expect(row("OrderService.cs")).toHaveTextContent("You left it out"));
    expect(send).toHaveBeenLastCalledWith({ type: "commitLeaveOut", task: 52, paths: [ORDER_SERVICE] });
    await waitFor(() => expect(document.activeElement).toBe(row("OrderServiceShould.cs")));
    expect(shown()).toContain("OrderServiceShould.cs");
    expect(told().title).toBe("OrderService.cs is left out. It stays in the folder.");
    await act(async () => told().actions![0]!.run());
    await waitFor(() => expect(row("OrderService.cs")).not.toHaveTextContent("You left it out"));
  });

  it("have keys that can be changed, and that are for the list alone", async () => {
    show();
    expect(bindingsFor("factory.changes.leaveOut")).toEqual(["Space"]);
    expect(bindingsFor("factory.changes.include")).toEqual(["Space"]);
    expect(bindingsFor("factory.changes.editMessage")).toEqual(["F2"]);
    act(() => useKeymap.setState({ overrides: { "factory.changes.leaveOut": ["Alt+L"] } }));
    focusOn("OrderService.cs");
    expect(getContext().factoryChangesList).toBe(true);
    press(" ");
    expect(send).not.toHaveBeenCalled();
    act(() => (document.activeElement as HTMLElement).blur());
    expect(getContext().factoryChangesList).toBe(false);
    fireEvent.keyDown(document.body, { key: "l", code: "KeyL", altKey: true });
    fireEvent.keyDown(document.body, { key: "F2", code: "F2" });
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Commit message" })).toBeNull();
    focusOn("OrderService.cs");
    fireEvent.keyDown(document.activeElement!, { key: "l", code: "KeyL", altKey: true });
    await waitFor(() =>
      expect(send).toHaveBeenLastCalledWith({ type: "commitLeaveOut", task: 52, paths: [ORDER_SERVICE] }),
    );
  });

  it("move to a task of their own through the action, but not a secret or a file of a commit", async () => {
    show();
    const move = () => getAction("factory.changes.moveToTask")!;
    expect(isActionEnabled(move())).toBe(false);
    fireEvent.click(row(".env.test"));
    expect(isActionEnabled(move())).toBe(false);
    fireEvent.click(row("OrderMapper.cs"));
    expect(isActionEnabled(move())).toBe(true);
    await act(async () => void (await executeAction("factory.changes.moveToTask")));
    await waitFor(() => expect(send).toHaveBeenLastCalledWith({ type: "commitMoveToTask", task: 52, paths: [MAPPER] }));
  });

  it("are discarded through the action when the host allows it, and Undo is offered", async () => {
    show(sheetOf({ undo: "move-1" }));
    const discard = () => isActionEnabled(getAction("factory.changes.discard")!);
    expect(discard()).toBe(false);
    fireEvent.click(row("Shop.cs"));
    expect(discard()).toBe(false);
    fireEvent.click(row("OrderMapper.cs"));
    expect(discard()).toBe(true);
    await act(async () => void (await executeAction("factory.changes.discard")));
    await waitFor(() => expect(send).toHaveBeenLastCalledWith({ type: "commitDiscard", task: 52, paths: [MAPPER] }));
    await waitFor(() => expect(told().actions?.map((a) => a.label)).toEqual(["Undo"]));
  });

  it("stand with what is left out before the commits are written anew", async () => {
    show();
    send.mockResolvedValueOnce({ revision: 2, task: 52, message: null, made: "m", next: null, repeated: false });
    focusOn("place-an-order.http");
    press(" ");
    await waitFor(() => expect(row("place-an-order.http")).toHaveTextContent("You left it out"));
    // Nothing more can be done with it until then.
    expect(within(list()).queryByRole("button", { name: "Include place-an-order.http" })).toBeNull();
  });

  it("come in again from the bar, which says what happens", async () => {
    show();
    fireEvent.click(row("OrderMapper.cs"));
    const bar = screen.getByRole("group", { name: "Not part of this task" });
    expect(bar).toHaveTextContent("Only reformatted.");
    expect(
      within(bar)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Include", "Move to Its Own Task", "Discard"]);
    fireEvent.click(within(bar).getByRole("button", { name: "Include" }));
    await waitFor(() =>
      expect(told().title).toBe("OrderMapper.cs goes in. The Committer adds a commit, then the Tester starts again."),
    );
    fireEvent.click(row("OrderMapper.cs"));
    expect(screen.getByRole("group", { name: "Being added" })).toHaveTextContent("It gets a commit of its own.");
  });

  it("can't be discarded when the person changed them", () => {
    show();
    fireEvent.click(row("Shop.cs"));
    const bar = screen.getByRole("group", { name: "You changed it yourself" });
    expect(bar).toHaveTextContent("It stays in the folder.");
    expect(bar).not.toHaveTextContent("Yours");
    expect(within(bar).queryByRole("button", { name: "Discard" })).toBeNull();
  });

  it("say that they are too large instead of being laid out", async () => {
    show();
    fireEvent.click(row("app.js"));
    expect(await screen.findByText("Build output, 1.4 MB. Too large to compare.")).toBeInTheDocument();
  });

  it("have no buttons while they are sorted", () => {
    show(sheetOf({ state: "sorting", sorting: [left(MAPPER).file, left(ENV).file], commits: [], left: [] }));
    expect(heads()).toEqual(["Sorting"]);
    expect(within(list()).getAllByRole("img", { name: "Not sorted yet" })).toHaveLength(2);
    const rows = within(list())
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("data-row"));
    expect(rows).toHaveLength(2);
    expect(within(list()).getAllByRole("button")).toHaveLength(3);
    expect(within(list()).getByRole("button", { name: "Group by Directory" })).toBeInTheDocument();
  });

  it("stand under their folders with Group by Directory, and the keys follow that order", () => {
    try {
      show();
      const commit = () =>
        within(list()).getByRole("group", { name: "ORD-733 Refuse orders once the shop has closed" });
      expect(within(list()).queryByRole("group")).toBeNull();

      fireEvent.click(within(list()).getByRole("button", { name: "Group by Directory" }));

      const folders = within(commit())
        .getAllByRole("list")
        .map((l) => l.getAttribute("aria-label"));
      expect(folders).toEqual(["src/Orders", "tests/Orders"]);
      focusOn("OrderService.cs");
      press("ArrowDown");
      expect(shown()).toContain("OrderServiceShould.cs");
    } finally {
      useChangesView.setState({ byDirectory: false });
      localStorage.removeItem("openidea.factory.changes.byDirectory");
    }
  });

  it("have only commits when nothing was left out", () => {
    show(sheetOf({ left: [] }));
    expect(heads()).toEqual(["Commits"]);
  });
});

describe("a project that is a folder of its repository", () => {
  const TOP = "/dev/acme";
  const read = vi.fn<(path: string, rev: string) => string | null>();

  beforeEach(() => {
    read.mockReset();
    setInvokeRoute((command, args) => {
      if (command !== "vcs_file_at") return null;
      const { path, rev } = args as unknown as { path: string; rev: string };
      return Promise.resolve(read(path, rev));
    });
    useProject.setState({ project: { root: `${TOP}/shop` } as never });
  });

  it.each<[string, string[], string, string[]?]>([
    ["the repository above it", [TOP], TOP],
    ["its own repository inside another", [TOP, `${TOP}/shop`], `${TOP}/shop`],
    ["its own folder until the repositories are known", [], `${TOP}/shop`],
    ["the repository above it while Git works in a worktree", [], TOP, [TOP]],
  ])("reads the files of a commit from %s", async (_, roots, top, elsewhere = []) => {
    read.mockImplementation((path, rev) => orderFileAt(path.slice(top.length + 1), rev));
    useVcs.setState((s) => ({ roots, elsewhere: { ...s.elsewhere, roots: elsewhere } }));
    show();
    const commit = task52().candidates.at(-1)!.commit;
    await waitFor(() => expect(read).toHaveBeenCalledWith(`${top}/${ORDER_SERVICE}`, commit), { timeout: 5_000 });
    expect(read.mock.calls.filter(([path]) => !path.startsWith(`${top}/`) || path.startsWith(`${top}/shop/`))).toEqual(
      [],
    );
  });

  it("promises no way to coverage that a worktree does not have", async () => {
    show();
    const said = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-tooltip^="Show Coverage"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(said.dataset.tooltip).toMatch(/Tests run with coverage in the project only$/);
  });

  it("shows the committed change, and coverage of the worktree from its top", async () => {
    read.mockImplementation((path, rev) => orderFileAt(path.slice(TOP.length + 1), rev));
    useVcs.setState({ roots: [TOP] });
    const of = vi.fn<(path: string) => null>(() => null);
    useLineCoverage.setState({ of });
    const { workspace } = task52();
    show(sheetOf(), [], { workspace: { ...workspace, state: "ready", path: "/dev/acme.worktrees/ORD-733/shop" } });
    const texts = () => [...document.querySelectorAll(".cm-content")].map((c) => c.textContent).join("\n");
    await waitFor(() => expect(texts()).toContain('return Refuse("Shop is closed");'), { timeout: 5_000 });
    expect(of).toHaveBeenCalledWith(`/dev/acme.worktrees/ORD-733/${ORDER_SERVICE}`);
    useLineCoverage.setState({ of: null });
  });
});

describe("a secret", () => {
  it("is told by its line, with its value masked", async () => {
    show();
    fireEvent.click(row(".env.test"));
    const bar = screen.getByRole("group", { name: "A secret" });
    expect(bar).toHaveTextContent("Line 2 holds a key. It was never in a commit.");
    expect(within(bar).queryByRole("button", { name: "Include" })).toBeNull();
    expect(await screen.findByText(`PAYMENTS_KEY=${MASKED}`)).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole("button", { name: "Not a Secret" }));
    await waitFor(() =>
      expect(send).toHaveBeenLastCalledWith({ type: "commitNotSecret", task: 52, path: ENV, prints: ["print-1"] }),
    );
    // Space never takes a secret in.
    expect(within(list()).queryByRole("button", { name: "Include .env.test" })).toBeNull();
  });

  it.each([true, false])("is never discarded, also when the host says canDiscard: %s", (canDiscard) => {
    const env = left(ENV, { reason: "secret", why: "Holds a key", secrets: [secretAt(1)], canDiscard });
    show(sheetOf({ left: [left(MAPPER), env] }));
    const can = () => isActionEnabled(getAction("factory.changes.discard")!);
    fireEvent.click(row("OrderMapper.cs"));
    expect(can()).toBe(true);
    fireEvent.click(row(".env.test"));
    expect(can()).toBe(false);
    expect(
      within(screen.getByRole("group", { name: "A secret" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Not a Secret"]);
  });

  it("is said to be none through the action, for a file with a secret alone", async () => {
    show();
    const can = () => isActionEnabled(getAction("factory.changes.notASecret")!);
    fireEvent.click(row("OrderMapper.cs"));
    expect(can()).toBe(false);
    fireEvent.click(row(".env.test"));
    expect(can()).toBe(true);
    await act(async () => void (await executeAction("factory.changes.notASecret")));
    await waitFor(() =>
      expect(send).toHaveBeenLastCalledWith({ type: "commitNotSecret", task: 52, path: ENV, prints: ["print-1"] }),
    );
  });

  it("that holds the hand-over back is asked about above its diff", async () => {
    const ask = decision("commit-2", "Move this key out of the code?", at("15:00"), {
      task: 52,
      kind: "choice",
      by: "Committer",
      why: "`OrderApiShould.cs` holds a payments key on line 9.",
      options: [
        { id: "moveKey", label: "Move It to .env.local", detail: null, recommended: true },
        { id: "notSecret", label: "Not a Secret", detail: null, recommended: false },
      ],
    });
    const api = left(API_TEST, { reason: "secret", why: "Holds a key", secrets: [secretAt(8)] }, { state: "added" });
    show(sheetOf({ state: "heldBack", decision: ask.id, commits: [], left: [api] }), [ask]);
    const bar = screen.getByRole("group", { name: "Move this key out of the code?" });
    fireEvent.click(within(bar).getByRole("button", { name: "Move It to .env.local" }));
    await waitFor(() =>
      expect(told().title).toBe(
        "The Builder moves the key to .env.local. The Committer adds OrderApiShould.cs without it.",
      ),
    );
  });
});

it("a question about a file has its answers above the diff", async () => {
  const ask = decision("commit-1", "Keep the fixed clock in the settings for everyone?", at("15:00"), {
    task: 52,
    kind: "choice",
    by: "Committer",
    options: [
      { id: "leaveOut", label: "Leave It Out", detail: null, recommended: true },
      { id: "include", label: "Include It", detail: null, recommended: false },
      { id: "move", label: "Move to Its Own Task", detail: null, recommended: false },
    ],
  });
  show(sheetOf({ state: "asks", decision: ask.id, left: [left(SETTINGS, { reason: "eitherWay" })] }), [ask]);
  expect(heads()[0]).toBe("Waits for you");
  const bar = screen.getByRole("group", { name: ask.question });
  fireEvent.click(within(bar).getByRole("button", { name: "Leave It Out" }));
  await waitFor(() => expect(told().title).toBe("Left out. The commits stay as they are."));
  expect(row("appsettings.Development.json")).toHaveTextContent("You left it out");
});

describe("the message of a commit", () => {
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Commit message" });
  const FLOW = "place-an-order.http";

  it("is edited with F2 and saved with Enter; what is under it stays", async () => {
    show();
    focusOn("OrderService.cs");
    press("F2");
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: "  ORD-733 Refuse late orders " } });
    press("Enter");
    await waitFor(() =>
      expect(send).toHaveBeenCalledExactlyOnceWith({
        type: "commitMessage",
        task: 52,
        commit: "7c1e04c",
        message: "ORD-733 Refuse late orders\n\nThe clock is read once.",
      }),
    );
    expect(document.activeElement).toBe(row("OrderService.cs"));
    await waitFor(() => expect(told().title).toBe("Message changed. The files are the same, so the checks go on."));
  });

  it("can't be empty, and says so where it is written", () => {
    show();
    focusOn("OrderService.cs");
    press("F2");
    fireEvent.change(field(), { target: { value: "   " } });
    press("Enter");
    expect(field()).toHaveFocus();
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription("A message can't be empty.");
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(field(), { target: { value: "Other words" } });
    expect(field()).toBeValid();
  });

  it("stays as it is after Escape", () => {
    show();
    focusOn("OrderService.cs");
    press("F2");
    fireEvent.change(field(), { target: { value: "Other words" } });
    press("Escape");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(row("OrderService.cs"));
  });

  it("is fixed once it is pushed, and so are its files; others can still come in", () => {
    const sheet = sheetOf();
    show({ ...sheet, pushed: true, commits: sheet.commits.map((c) => ({ ...c, pushed: true })) });
    expect(within(list()).queryByRole("button", { name: /^(Edit|Leave Out)/ })).toBeNull();
    expect(screen.getByText("ORD-733 Try closing time in the order flow").dataset.tooltip).toContain(
      "It is pushed. Only new commits can be added.",
    );
    focusOn(FLOW);
    press(" ");
    press("F2");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(told().title).toBe("It is pushed. Only new commits can be added.");
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(row("OrderMapper.cs"));
    const bar = screen.getByRole("group", { name: "Not part of this task" });
    expect(
      within(bar)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Include"]);
  });
});

describe("the proposed change of a question", () => {
  const proposal: Decision = { ...paymentRule, task: 52 };
  const asked: ChangesAt = { decision: proposal.id };

  it.each<[string, CommitSheet | null]>([
    ["a sorted hand-over", sheetOf()],
    ["a result", null],
  ])("opens although the task has %s, and leads back to it", async (_, sheet) => {
    world.at = asked;
    show(sheet, [proposal]);
    const head = screen.getByRole("group", { name: "The proposed change" });
    expect(head).toHaveTextContent("Proposed by Lead");
    expect(head).toHaveTextContent(proposal.question);
    expect(screen.getByText("Nothing is changed until you answer.")).toBeInTheDocument();
    fireEvent.click(within(head).getByRole("button", { name: "Show the Task's Changes" }));
    expect(screen.queryByRole("group", { name: "The proposed change" })).toBeNull();
    if (sheet) expect(shown()).toContain("OrderService.cs");
    else await screen.findByText(ORDER_FLOW);
  });

  it("gives way to the task's own changes once the question is answered", () => {
    world.at = asked;
    show(sheetOf(), [{ ...proposal, state: "answered" }]);
    expect(list()).toBeInTheDocument();
  });
});

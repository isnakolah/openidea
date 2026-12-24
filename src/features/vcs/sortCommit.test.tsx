import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileStatus, IdeEvent, LeftFile, OwnCommitPlan, SecretFound, SheetFile } from "@/platform/ipc";

const host = vi.hoisted(() => ({
  plan: vi.fn(),
  create: vi.fn(),
  undo: vi.fn(),
  cancel: vi.fn(),
  read: vi.fn(),
  head: vi.fn(),
  events: new Map<string, Set<(event: never) => void>>(),
}));

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  const ok = (data: unknown) => Promise.resolve({ status: "ok" as const, data });
  return {
    ...real,
    isTauri: () => false,
    call: async (answer: Promise<{ data: unknown }>) => (await answer).data,
    onIdeEvent: (type: string, listener: (event: never) => void) => {
      const all = host.events.get(type) ?? new Set();
      host.events.set(type, all.add(listener));
      return () => void all.delete(listener);
    },
    commands: {
      ...real.commands,
      factoryCommitPlan: (...args: unknown[]) => host.plan(...args).then(ok),
      factoryCommitCreate: (...args: unknown[]) => host.create(...args).then(ok),
      factoryCommitUndo: (...args: unknown[]) => host.undo(...args).then(ok),
      cancelRequest: (id: number) => Promise.resolve(host.cancel(id)),
      fsReadText: (path: string) => ok(host.read(path)),
      vcsFileAt: (path: string) => ok(host.head(path)),
      vcsConfigGet: (_root: string | null, key: string) => ok(key === "user.name" ? "Ida Holm" : "ida@example.test"),
    },
  };
});

const diffs = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("./diffInput", async (original) => ({
  ...(await original<typeof import("./diffInput")>()),
  openVcsDiff: async (data: unknown, options: unknown) => void diffs.open(data, options),
}));

const refresh = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./store", async (original) => ({
  ...(await original<typeof import("./store")>()),
  refreshNow: refresh,
}));
vi.mock("./DiffEditor", async (original) => ({
  ...(await original<typeof import("./DiffEditor")>()),
  DiffEditor: ({ counterText }: { counterText?: string }) => <div role="toolbar">{counterText ?? "3/3 files"}</div>,
}));

const drops = vi.hoisted(() => ({ rollback: vi.fn(), remove: vi.fn(async () => {}) }));
vi.mock("./changeOps", async (original) => ({
  ...(await original<typeof import("./changeOps")>()),
  showRollbackDialog: drops.rollback,
  deleteFiles: drops.remove,
}));
vi.mock("./committedDiffs", () => ({ closeCommittedDiffs: vi.fn(async () => {}) }));

import { executeAction, getAction, isActionEnabled } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { IpcError } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  provideNotificationService,
  provideToolWindowService,
  publishWorkPlaces,
  registerCommitCheckProvider,
  useWorkPlaces,
} from "@/workbench/contributions";
import { CommitToolWindow } from "./CommitView";
import { useCommit } from "./commitStore";
import { setCommitTestSelection } from "./commitTests";
import { DiffEditorTab } from "./diff-editor-tab";
import { diffInput, type DiffData } from "./diffInput";
import { LeftOutLine } from "./LeftOutLine";
import { hideSecrets } from "./secretText";
import {
  editOf,
  keepEdits,
  leaveOut,
  putInto,
  sayInstead,
  signedOff,
  trackSortAndCommit,
  useSorting,
} from "./sortCommitStore";
import { useVcs } from "./store";

const ROOT = "/work/orders";
const HEAD = "a".repeat(40);
/** In two pieces, so that nothing here looks like a real one. */
const KEY = ["tk7Qw9", "Zr4Lm2Xc8Vb1"].join("");

const status = (relPath: string, unstaged: FileStatus["unstaged"] = "modified"): FileStatus => ({
  path: `${ROOT}/${relPath}`,
  relPath,
  staged: null,
  unstaged,
  renamedFrom: null,
});
const file = (path: string, added = 1, removed = 0, state: SheetFile["state"] = "modified"): SheetFile => ({
  path,
  from: null,
  state,
  added,
  removed,
});
const found = (line: number, masked = `${KEY.slice(0, 4)}••••••••`): SecretFound => ({
  line,
  masked,
  kind: "token",
  print: "p1",
});
const left = (of: SheetFile, reason: LeftFile["reason"], why: string, secrets: SecretFound[] = []): LeftFile => ({
  file: of,
  reason,
  why,
  by: null,
  secrets,
  decision: null,
  canDiscard: false,
  movedTo: null,
});

const PLAN: OwnCommitPlan = {
  id: "digest",
  branch: "main",
  head: HEAD,
  commits: [
    {
      id: "1",
      subject: "Keep a note with a table booking",
      body: null,
      files: [file("src/Tables/Booking.cs", 3), file("src/Tables/BookingStore.cs", 1, 1)],
    },
    { id: "2", subject: "Show the note in the staff view", body: null, files: [file("web/Staff/staff.css")] },
  ],
  left: [
    left(file("src/Orders/OrderService.cs", 4, 4), "onlySpaces", "Only reformatted"),
    left(file(".env.test", 1, 0, "added"), "secret", "Holds a key", [found(1)]),
  ],
  note: null,
  fallback: null,
  author: null,
  authorDate: null,
  runHooks: null,
};

interface Notice {
  title: string;
  key?: string;
  actions?: Array<{ label: string; run: () => void }>;
}
const notices: Notice[] = [];
const expired: string[] = [];

const heads = (headCommit: string, head = "main") => ({ [ROOT]: { head, headCommit } }) as never;

function withFactory(factory: boolean) {
  useWorkPlaces.setState({ factory, tab: null, kept: null, places: [] });
}

/** A promise that is answered by hand. */
function later<T>() {
  let answer!: (value: T) => void;
  let refuse!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve;
    refuse = reject;
  });
  return { promise, answer, refuse };
}

let stop = () => {};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  notices.length = 0;
  expired.length = 0;
  host.plan.mockResolvedValue(PLAN);
  host.create.mockResolvedValue({ branch: "main", commits: ["c1", "c2"], note: null });
  host.undo.mockResolvedValue(null);
  host.read.mockReturnValue(`PORT=8080\nORDERS_KEY=${KEY}\n`);
  host.head.mockReturnValue(null);
  refresh.mockImplementation(async () => {});
  provideNotificationService({
    notify: (n: Notice) => void notices.push(n),
    expire: (key: string) => void expired.push(key),
  } as never);
  provideToolWindowService({ show: vi.fn(), hide: vi.fn(), toggle: vi.fn(), isVisible: () => true } as never);
  useProject.setState({ project: { root: ROOT, name: "orders", trusted: true } as never });
  useVcs.setState({
    available: true,
    root: ROOT,
    repo: ROOT,
    roots: [ROOT],
    kinds: { [ROOT]: "git" },
    heads: heads(HEAD),
    operations: {},
    branch: null,
    branchRoot: ROOT,
    remoteBusy: null,
    statusLoaded: true,
    status: [
      status("src/Tables/Booking.cs"),
      status("src/Tables/BookingStore.cs"),
      status("web/Staff/staff.css"),
      status("src/Orders/OrderService.cs"),
      status(".env.test", "untracked"),
    ],
  });
  useCommit.setState({
    message: "What I had written",
    amend: false,
    signOff: false,
    runHooks: true,
    author: "",
    authorDate: null,
    checks: new Map(),
    excludedHunks: new Map(),
    operation: null,
    tab: "changes",
    selection: [],
  });
  setContext("vcsAvailable", true);
  withFactory(true);
  stop = trackSortAndCommit();
});

afterEach(() => act(() => stop()));

const sortButton = () => screen.getByRole("button", { name: /Sort and Commit…/ });
const plan = () => screen.findByRole("region", { name: "Sort and Commit" });
const row = (name: RegExp) => screen.getByRole("option", { name });
const createButton = () => screen.getByRole("button", { name: /^Create \d Commits?$/ });
const subjects = () => screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"));

async function openPlan() {
  render(<CommitToolWindow />);
  fireEvent.click(sortButton());
  return plan();
}
const press = (el: Element, key: string, more: object = {}) => fireEvent.keyDown(el, { key, code: key, ...more });
const emit = (event: Partial<IdeEvent> & { type: string }) =>
  act(() => host.events.get(event.type)?.forEach((listener) => listener(event as never)));

describe("the button", () => {
  it("is not there without a factory, and neither is the action", () => {
    act(() => withFactory(false));
    render(<CommitToolWindow />);
    expect(screen.queryByRole("button", { name: /Sort and Commit/ })).toBeNull();
    expect(getAction("vcs.sortAndCommit")).toBeUndefined();
    expect(screen.getByRole("button", { name: "Commit" })).toBeInTheDocument();
  });

  it("is off with a reason", () => {
    render(<CommitToolWindow />);
    const says = (why: RegExp) => {
      expect(sortButton()).toHaveAttribute("aria-disabled", "true");
      expect(sortButton().dataset.tooltip).toMatch(why);
      expect(isActionEnabled(getAction("vcs.sortAndCommit")!)).toBe(false);
      fireEvent.click(sortButton());
      expect(host.plan).not.toHaveBeenCalled();
    };
    expect(sortButton()).not.toHaveAttribute("aria-disabled");
    act(() => useVcs.setState({ operations: { [ROOT]: "rebase" } }));
    says(/merge or rebase/);
    act(() => useVcs.setState({ operations: {}, status: [] }));
    says(/no changes/);
    act(() =>
      useVcs.setState({
        roots: [ROOT, `${ROOT}/menu`],
        kinds: { [ROOT]: "git", [`${ROOT}/menu`]: "git" },
        status: [status("a.cs"), status("menu/b.cs")],
      }),
    );
    says(/more than one repository/);
    act(() => useVcs.setState({ roots: [ROOT], status: [status("a.cs")] }));
    act(() => useCommit.setState({ amend: true }));
    says(/Amend is on/);
    // These go along with the commits.
    const authorDate = "2026-03-02T09:30:00+02:00";
    const author = "Noor Bakr <noor@example.test>";
    act(() => useCommit.setState({ amend: false, author, authorDate, runHooks: false }));
    expect(sortButton()).not.toHaveAttribute("aria-disabled");
  });

  it("never works for another folder than the one the title bar names", () => {
    const root = "/work/orders-crt-733";
    act(() =>
      publishWorkPlaces({
        factory: true,
        tab: "task:52",
        places: [
          { id: "task:52", root, ref: "CRT-733", title: "", branch: "crt-733", task: 52, isProject: false, order: 1 },
        ],
      }),
    );
    render(<CommitToolWindow />);
    expect(sortButton()).toHaveAttribute("aria-disabled", "true");
    expect(sortButton().dataset.tooltip).toMatch(/The title bar shows another/);
  });
});

describe("reading", () => {
  it("takes the ticked files, and all of them when none is ticked", async () => {
    const answer = later<OwnCommitPlan>();
    host.plan.mockReturnValue(answer.promise);
    render(<CommitToolWindow />);
    fireEvent.click(sortButton());
    await waitFor(() => expect(host.plan).toHaveBeenCalledTimes(1));
    // The unversioned file is not ticked.
    expect(host.plan.mock.calls[0]![0]).toHaveLength(4);
    expect(screen.getByRole("button", { name: /Reading 4 files/ })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const none = useVcs.getState().status.map((f) => [f.path, "none"] as const);
    act(() => useCommit.setState({ checks: new Map(none) }));
    fireEvent.click(sortButton());
    await waitFor(() => expect(host.plan).toHaveBeenCalledTimes(2));
    expect(host.plan.mock.calls[1]![0]).toContain(`${ROOT}/.env.test`);
    expect(host.plan.mock.calls[1]![0]).toHaveLength(5);
  });

  it("is really cancelled by Escape, and a late answer changes nothing", async () => {
    const answer = later<OwnCommitPlan>();
    host.plan.mockReturnValue(answer.promise);
    render(<CommitToolWindow />);
    fireEvent.click(sortButton());
    await waitFor(() => expect(host.plan).toHaveBeenCalled());
    press(screen.getByRole("button", { name: /Reading/ }), "Escape");
    expect(host.cancel).toHaveBeenCalledWith(host.plan.mock.calls[0]![1]);
    expect(sortButton()).toHaveFocus();
    await act(async () => answer.answer(PLAN));
    expect(screen.queryByRole("region", { name: "Sort and Commit" })).toBeNull();
  });

  it("says why it could not be done", async () => {
    host.plan.mockRejectedValue(new IpcError({ kind: "invalid", message: "These files have no changes." } as never));
    render(<CommitToolWindow />);
    fireEvent.click(sortButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("These files have no changes.");
  });

  it("starts from the action", async () => {
    render(<CommitToolWindow />);
    await act(async () => void (await executeAction("vcs.sortAndCommit")));
    expect(await plan()).toBeInTheDocument();
  });
});

describe("the plan", () => {
  it("shows the commits and what is left out, and takes the keyboard", async () => {
    await openPlan();
    expect(createButton()).toHaveTextContent("Create 2 Commits");
    expect(createButton()).toHaveFocus();
    expect(subjects()).toEqual(["Keep a note with a table booking", "Show the note in the staff view"]);
    expect(row(/OrderService\.cs, Only reformatted/)).toBeInTheDocument();
    expect(row(/BookingStore\.cs, \+1 −1/)).toBeInTheDocument();
    expect(screen.getByText("Not pushed")).toBeInTheDocument();
  });

  it("edits a message with F2, and Escape in it changes nothing else", async () => {
    await openPlan();
    press(row(/^Booking\.cs/), "F2");
    const field = screen.getByRole("textbox", { name: "Commit message" });
    fireEvent.change(field, { target: { value: "Keep a note with each booking" } });
    press(field, "Enter");
    expect(subjects()[0]).toBe("Keep a note with each booking");
    expect(row(/^Booking\.cs/)).toHaveFocus();
    press(row(/^Booking\.cs/), "F2");
    const again = screen.getByRole("textbox", { name: "Commit message" });
    fireEvent.change(again, { target: { value: "Something else" } });
    press(again, "Escape");
    expect(subjects()[0]).toBe("Keep a note with each booking");
    expect(screen.getByRole("region", { name: "Sort and Commit" })).toBeInTheDocument();
  });

  it("takes a file out and back with Space, and the button counts", async () => {
    await openPlan();
    press(row(/^staff\.css/), " ");
    expect(row(/^staff\.css, You left it out/)).toHaveFocus();
    expect(createButton()).toHaveTextContent("Create 1 Commit");
    press(row(/^staff\.css/), " ");
    expect(createButton()).toHaveTextContent("Create 2 Commits");
    expect(within(screen.getAllByRole("group")[1]!).getByRole("option", { name: /^staff\.css/ })).toHaveFocus();
  });

  it("moves a file to another commit by its menu", () => {
    const moved = putInto(editOf(PLAN), "src/Tables/BookingStore.cs", "2").plan;
    expect(moved.commits.map((c) => c.files.map((f) => f.path))).toEqual([
      ["src/Tables/Booking.cs"],
      ["src/Tables/BookingStore.cs", "web/Staff/staff.css"],
    ]);
  });

  it("keeps every file of the plan, whatever is moved", () => {
    let edit = editOf(PLAN);
    const all = (e: typeof edit) =>
      [...e.plan.commits.flatMap((c) => c.files), ...e.plan.left.map((l) => l.file)].map((f) => f.path).sort();
    const before = all(edit);
    for (const c of PLAN.commits) for (const f of c.files) edit = leaveOut(edit, f.path);
    expect(all(edit)).toEqual(before);
    edit = putInto(edit, "src/Orders/OrderService.cs");
    expect(all(edit)).toEqual(before);
    edit = leaveOut(edit, "src/Orders/OrderService.cs");
    expect(edit.plan.left.find((l) => l.file.path.endsWith("OrderService.cs"))?.why).toBe("Only reformatted");
  });

  it("never puts in a file with a secret", async () => {
    await openPlan();
    press(row(/^\.env\.test/), " ");
    expect(row(/^\.env\.test, Holds a key/)).toBeInTheDocument();
    expect(putInto(editOf(PLAN), ".env.test", "1").plan).toEqual(PLAN);
  });

  it("shows the change of a file, and never the value of a secret", async () => {
    await openPlan();
    fireEvent.click(row(/^\.env\.test/));
    await waitFor(() => expect((diffs.open.mock.lastCall![0] as DiffData).path).toBe(`${ROOT}/.env.test`));
    for (const [data] of diffs.open.mock.calls) expect(JSON.stringify(data)).not.toContain(KEY.slice(4));
    expect(JSON.stringify(diffs.open.mock.lastCall)).toContain("PORT=8080");
    expect(document.body.innerHTML).not.toContain(KEY.slice(4));
  });
});

describe("the line above the diff", () => {
  /** Shows a file as the diff tab does, and gives its line. */
  async function lineOf(name: RegExp, path: string) {
    await openPlan();
    fireEvent.click(row(name));
    await waitFor(() => expect((diffs.open.mock.lastCall![0] as DiffData).path).toBe(`${ROOT}/${path}`));
    render(<LeftOutLine data={diffs.open.mock.lastCall![0] as DiffData} />);
  }
  const line = (name: string) => screen.queryByRole("group", { name });
  const createdNotice = () => notices.find((n) => /Nothing was pushed/.test(n.title));
  const answer = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("says why a file is left out, takes it in, and Undo leaves it out again", async () => {
    await lineOf(/OrderService\.cs/, "src/Orders/OrderService.cs");
    expect(line("Left out")).toHaveTextContent("Left out Only reformatted.");
    answer("Include");
    expect(line("Left out")).toBeNull();
    const first = screen.getByRole("group", { name: "Keep a note with a table booking" });
    expect(within(first).getByRole("option", { name: /^OrderService\.cs/ })).toHaveFocus();
    expect(notices[0]!.title).toBe("OrderService.cs goes into “Keep a note with a table booking”.");
    act(() => notices[0]!.actions![0]!.run());
    expect(line("Left out")).toHaveTextContent("Only reformatted.");
  });

  it("is not there for a file of a commit, and is once the person leaves it out", async () => {
    await lineOf(/^staff\.css/, "web/Staff/staff.css");
    expect(screen.queryByRole("button", { name: "Include" })).toBeNull();
    fireEvent.keyDown(row(/^staff\.css/), { key: " ", code: "Space" });
    expect(line("You left it out")).toHaveTextContent("It stays in the folder.");
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    answer("Include");
    expect(notices[0]!.title).toBe("staff.css is in its commit again.");
  });

  it("is not there for another diff of the same file, or without a plan", async () => {
    await openPlan();
    const path = `${ROOT}/src/Orders/OrderService.cs`;
    const old: DiffData = { path, left: { type: "rev", rev: "b".repeat(40) }, right: { type: "worktree" } };
    const { rerender } = render(<LeftOutLine data={old} />);
    expect(line("Left out")).toBeNull();
    rerender(<LeftOutLine data={{ ...old, left: { type: "rev", rev: "HEAD" } }} />);
    expect(line("Left out")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(line("Left out")).toBeNull();
  });

  it("puts a file in after “Not a Secret”, tells the host, and still hides the value", async () => {
    await lineOf(/^\.env\.test/, ".env.test");
    expect(line("A secret")).toHaveTextContent("Line 2 holds a key. It was never in a commit.");
    expect(screen.queryByRole("button", { name: "Include" })).toBeNull();
    diffs.open.mockClear();
    answer("Not a Secret");
    expect(line("A secret")).toBeNull();
    await waitFor(() => expect(diffs.open).toHaveBeenCalled());
    expect(JSON.stringify(diffs.open.mock.calls)).not.toContain(KEY.slice(4));
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    const sent = host.create.mock.calls[0]![0] as OwnCommitPlan;
    expect(sent.commits[0]!.files.map((f) => f.path)).toContain(".env.test");
    expect(sent.left.find((l) => l.file.path === ".env.test")).toMatchObject({
      decision: "included",
      secrets: [{ print: "p1" }],
    });
    await waitFor(() => expect(notices.map((n) => n.title)).toContain("2 commits on main. Nothing was pushed."));
  });

  it("discards by the window's own Rollback, and deletes a file Git does not know", async () => {
    await lineOf(/OrderService\.cs/, "src/Orders/OrderService.cs");
    answer("Discard");
    expect(drops.rollback.mock.calls[0]![0]).toMatchObject([{ relPath: "src/Orders/OrderService.cs" }]);
    render(
      <LeftOutLine
        data={{
          path: `${ROOT}/.env.test`,
          left: { type: "text", text: "", absent: true, label: "" },
          right: { type: "worktree" },
        }}
      />,
    );
    fireEvent.click(within(line("A secret")!).getByRole("button", { name: "Discard" }));
    expect(drops.remove).toHaveBeenCalledWith([`${ROOT}/.env.test`]);
  });

  it("is in the diff tab, above the diff, which says where the file is", async () => {
    await openPlan();
    fireEvent.click(row(/OrderService\.cs/));
    await waitFor(() => expect((diffs.open.mock.lastCall![0] as DiffData).path).toMatch(/OrderService/));
    const data = diffs.open.mock.lastCall![0] as DiffData;
    // The arrows go on from the commits to what is left out.
    expect(data.chain).toHaveLength(5);
    const tab = render(<DiffEditorTab input={diffInput(data)} />);
    const view = within(tab.container);
    expect(view.getByRole("toolbar")).toHaveTextContent("Left out, 1/2 files");
    const above = view.getByRole("group", { name: "Left out" }).compareDocumentPosition(view.getByRole("toolbar"));
    expect(above & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Include" }));
    expect(view.queryByRole("group")).toBeNull();
    expect(view.getByRole("toolbar")).toHaveTextContent("Commit, 3/4 files");
    tab.rerender(<DiffEditorTab input={diffInput({ ...data, context: { kind: "other" } })} />);
    expect(view.getByRole("toolbar")).toHaveTextContent("3/3 files");
  });

  it("asks about each file by itself, also about the same value", async () => {
    const second = left(file(".env.shop", 1, 0, "added"), "secret", "Holds a key", [found(1)]);
    host.plan.mockResolvedValue({ ...PLAN, left: [...PLAN.left, second] });
    await lineOf(/^\.env\.test/, ".env.test");
    answer("Not a Secret");
    fireEvent.click(row(/^\.env\.shop, Holds a key/));
    await waitFor(() => expect((diffs.open.mock.lastCall![0] as DiffData).path).toBe(`${ROOT}/.env.shop`));
    const data = diffs.open.mock.lastCall![0] as DiffData;
    expect(JSON.stringify(data)).not.toContain(KEY.slice(4));
    render(<LeftOutLine data={data} />);
    expect(line("A secret")).toHaveTextContent("Line 2 holds a key.");
    expect(screen.getByRole("button", { name: "Not a Secret" })).toBeEnabled();
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    const sent = (host.create.mock.calls[0]![0] as OwnCommitPlan).left;
    const said = (path: string) => sent.filter((l) => l.file.path === path).map((l) => l.decision);
    expect([said(".env.test"), said(".env.shop")]).toEqual([["included"], [null]]);
    await waitFor(() => expect(createdNotice()).toBeDefined());
  });

  it("waits while the files are not those that were read", async () => {
    await lineOf(/OrderService\.cs/, "src/Orders/OrderService.cs");
    act(() => useSorting.setState({ stale: true }));
    expect(screen.getByRole("button", { name: "Include" })).toBeDisabled();
  });
});

describe("what the person edited", () => {
  const without = (path: string): OwnCommitPlan => ({
    ...PLAN,
    id: "digest 2",
    // Sorted another way this time.
    commits: [{ id: "1", subject: "Change the shop", body: null, files: PLAN.commits.flatMap((c) => c.files) }],
    left: PLAN.left.filter((l) => l.file.path !== path),
  });
  const service = "src/Orders/OrderService.cs";
  const gone = async () =>
    useVcs.setState((s) => ({ status: s.status.filter((f) => f.relPath !== service), statusLoaded: true }));

  async function editAndDiscard() {
    await openPlan();
    press(row(/^Booking\.cs/), "F2");
    const field = screen.getByRole("textbox", { name: "Commit message" });
    fireEvent.change(field, { target: { value: "Keep a note with each booking" } });
    press(field, "Enter");
    act(() => {
      const { edit } = useSorting.getState();
      useSorting.setState({ edit: putInto(edit!, "src/Tables/BookingStore.cs", "2") });
    });
    const data: DiffData = {
      path: `${ROOT}/${service}`,
      left: { type: "rev", rev: "HEAD" },
      right: { type: "worktree" },
    };
    render(<LeftOutLine data={data} />);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  }
  const paths = () => useSorting.getState().edit?.plan.commits.map((c) => c.files.map((f) => f.path));
  const EDITED = [["src/Tables/Booking.cs"], ["src/Tables/BookingStore.cs", "web/Staff/staff.css"]];

  it("is still there after another file was discarded", async () => {
    await editAndDiscard();
    refresh.mockImplementation(gone);
    host.plan.mockResolvedValue(without(service));
    await act(async () => drops.rollback.mock.calls[0]![1]());
    await waitFor(() => expect(host.plan).toHaveBeenCalledTimes(2));
    expect(host.plan.mock.calls[1]![0]).not.toContain(`${ROOT}/${service}`);
    await plan();
    expect(subjects()).toEqual(["Keep a note with each booking", "Show the note in the staff view"]);
    expect(paths()).toEqual(EDITED);
    expect(screen.queryByRole("option", { name: /OrderService/ })).toBeNull();
    expect(notices).toEqual([]);
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    expect(host.create.mock.calls[0]![0]).toMatchObject({ id: "digest 2" });
    await waitFor(() => expect(notices).toHaveLength(1));
  });

  it("comes back when reading again fails or is cancelled, and stays when nothing was discarded", async () => {
    await editAndDiscard();
    await act(async () => drops.rollback.mock.calls[0]![1]());
    expect(host.plan).toHaveBeenCalledTimes(1);
    refresh.mockImplementation(gone);
    host.plan.mockRejectedValue(new IpcError({ kind: "invalid", message: "This is not possible." } as never));
    await act(async () => drops.rollback.mock.calls[0]![1]());
    expect(await screen.findByRole("alert")).toHaveTextContent("The changes could not be sorted.");
    expect(paths()).toEqual(EDITED);
    host.plan.mockReturnValue(later<OwnCommitPlan>().promise);
    fireEvent.click(screen.getByRole("button", { name: "Read Again" }));
    press(await screen.findByRole("button", { name: /Reading/ }), "Escape");
    await plan();
    expect(subjects()[0]).toBe("Keep a note with each booking");
  });

  it("says when something could not be kept", async () => {
    await editAndDiscard();
    refresh.mockImplementation(gone);
    const holds = left(file("web/Staff/staff.css"), "secret", "Holds a key", [found(0)]);
    const next = without(service);
    const commits = next.commits.map((c) => ({ ...c, files: c.files.filter((f) => f.path !== holds.file.path) }));
    host.plan.mockResolvedValue({ ...next, commits, left: [...next.left, holds] });
    await act(async () => drops.rollback.mock.calls[0]![1]());
    await waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]!.title).toBe("Some of your edits to the plan could not be kept.");
    expect(row(/^staff\.css, Holds a key/)).toBeInTheDocument();
    expect(subjects()[0]).toBe("Keep a note with each booking");
  });

  it("keeps what was left out, and an answer about a secret only for what was found then", () => {
    let old = leaveOut(editOf(PLAN), "web/Staff/staff.css");
    old = putInto(old, ".env.test", "1", true);
    const same = keepEdits(old, PLAN);
    expect(same.whole).toBe(true);
    expect(same.edit.plan.left.map((l) => [l.file.path, l.why])).toEqual([
      ["web/Staff/staff.css", "You left it out"],
      [service, "Only reformatted"],
    ]);
    expect(same.edit.plan.commits[0]!.files.map((f) => f.path)).toContain(".env.test");
    const other = PLAN.left.map((l) => ({ ...l, secrets: l.secrets.map((s) => ({ ...s, print: "p2" })) }));
    const asked = keepEdits(old, { ...PLAN, left: other });
    expect(asked.whole).toBe(false);
    expect(asked.edit.plan.left.map((l) => l.file.path)).toContain(".env.test");
  });

  it("loses a message only with its commit", () => {
    const old = sayInstead(editOf(PLAN), "2", "Show the note", null);
    const kept = keepEdits(old, { ...PLAN, commits: PLAN.commits.slice(0, 1) });
    expect(kept.whole).toBe(false);
    expect(keepEdits(editOf(PLAN), { ...PLAN, commits: PLAN.commits.slice(0, 1) }).whole).toBe(true);
  });
});

describe("a plan nobody sorted", () => {
  const says = {
    notInstalled: /Claude is not installed\. Edit the plan by hand/,
    notSignedIn: /Claude is not signed in\. Sign in/,
    noAnswer: /Claude gave no usable answer\. Read again/,
  };
  it.each(["notInstalled", "notSignedIn", "noAnswer"] as const)("says why: %s", async (fallback) => {
    host.plan.mockResolvedValue({ ...PLAN, commits: PLAN.commits.slice(0, 1), fallback });
    const view = await openPlan();
    expect(within(view).getByText(says[fallback])).toBeInTheDocument();
    const again = screen.queryByRole("button", { name: "Read Again" });
    if (fallback === "notInstalled") return expect(again).toBeNull();
    host.plan.mockResolvedValue(PLAN);
    fireEvent.click(again!);
    await waitFor(() => expect(createButton()).toHaveTextContent("Create 2 Commits"));
    expect(screen.queryByText(says[fallback])).toBeNull();
  });
});

describe("checks that only the Commit button runs", () => {
  const OFF = { analyzeCode: false, checkTodo: false };
  const set = (commit: object) => act(() => useProject.setState({ settings: { vcs: { commit } } as never }));
  const line = () =>
    screen.queryByText(/^Git hooks run/)!.textContent!.replace(/^Git hooks run with each commit\. ?/, "") || null;
  afterEach(() => act(() => useProject.setState({ settings: null })));

  it("are named on the plan while they are on, and only then", async () => {
    set(OFF);
    await openPlan();
    expect(line()).toBeNull();
    set({ ...OFF, reformat: true });
    expect(line()).toBe("Reformat code does not run here.");
    set({ reformat: true, optimizeImports: true, cleanup: true, fixOnCommit: true });
    expect(line()).toBe(
      "Reformat code, Optimize imports, Cleanup, Fix Ruff safe lint issues, Analyze code, Check TODO do not run here.",
    );
    set(OFF);
    expect(line()).toBeNull();
  });

  it("include those that are on by default", async () => {
    await openPlan();
    expect(line()).toBe("Analyze code, Check TODO do not run here.");
  });

  it("include the tests and the checks of plugins", async () => {
    const tests = { id: "all", name: "All tests" };
    const checks = () => [{ key: "sample/licence", title: "Licence header" }];
    const drop = registerCommitCheckProvider({ checks, run: async () => [] });
    try {
      set(OFF);
      await openPlan();
      expect(line()).toBe("Licence header does not run here.");
      act(() => setCommitTestSelection({ ...tests, enabled: true }));
      expect(line()).toBe("Run Tests, Licence header do not run here.");
      set({ ...OFF, disabledPluginChecks: ["sample/licence"] });
      expect(line()).toBe("Run Tests does not run here.");
      // The modal commit interface has no Run Tests.
      set({ ...OFF, nonModal: false, disabledPluginChecks: ["sample/licence"] });
      expect(line()).toBeNull();
    } finally {
      act(() => {
        setCommitTestSelection({ ...tests, enabled: false });
        drop();
      });
    }
  });
});

describe("reading a plan again that nobody sorted", () => {
  const files = PLAN.commits.flatMap((c) => c.files);
  const ONE: OwnCommitPlan = {
    ...PLAN,
    commits: [{ id: "1", subject: "Change 3 files", body: null, files }],
    fallback: "noAnswer",
  };
  const sorted = { ...PLAN, id: "digest 2" };
  const shape = ({ commits }: OwnCommitPlan) =>
    commits.filter((c) => c.files.length).map((c) => [c.subject, ...c.files.map((f) => f.path.split("/").pop())]);

  it("keeps what the person left out, and sorts the rest", async () => {
    host.plan.mockResolvedValue(ONE);
    await openPlan();
    press(row(/^staff\.css/), " ");
    host.plan.mockResolvedValue(sorted);
    fireEvent.click(screen.getByRole("button", { name: "Read Again" }));
    await waitFor(() => expect(row(/^staff\.css, You left it out/)).toBeInTheDocument());
    expect(subjects()).toEqual(["Keep a note with a table booking"]);
    expect(screen.queryByText(/Not sorted/)).toBeNull();
    expect(notices).toEqual([]);
  });

  it("keeps a commit that the person named, with its files", () => {
    const { edit, whole } = keepEdits(sayInstead(editOf(ONE), "1", "Keep a note", "For the staff."), sorted, true);
    expect(whole).toBe(true);
    expect(shape(edit.plan)).toEqual([["Keep a note", "Booking.cs", "BookingStore.cs", "staff.css"]]);
    expect(edit.plan).toMatchObject({ id: "digest 2", fallback: null });
  });

  it("goes on from there when it is read once more", () => {
    const once = keepEdits(leaveOut(editOf(ONE), "web/Staff/staff.css"), sorted, true).edit;
    const again = keepEdits(once, { ...ONE, id: "digest 3" }, true);
    expect(again.whole).toBe(true);
    expect(shape(again.edit.plan)).toEqual([["Change 3 files", "Booking.cs", "BookingStore.cs"]]);
    expect(again.edit.plan.left.map((l) => l.file.path)).toContain("web/Staff/staff.css");
  });

  it("brings the plan back when it is cancelled, and does not say that files changed", async () => {
    host.plan.mockResolvedValue(ONE);
    await openPlan();
    press(row(/^staff\.css/), " ");
    host.plan.mockReturnValue(later<OwnCommitPlan>().promise);
    fireEvent.click(screen.getByRole("button", { name: "Read Again" }));
    press(await screen.findByRole("button", { name: /Reading/ }), "Escape");
    await plan();
    expect(row(/^staff\.css, You left it out/)).toBeInTheDocument();
    expect(screen.queryByText("The files changed since they were read.")).toBeNull();
    expect(screen.getByText(/Not sorted/)).toBeInTheDocument();
  });
});

describe("making the commits", () => {
  it("makes them, says so, and Undo brings the plan back", async () => {
    await openPlan();
    press(row(/^staff\.css/), " ");
    refresh.mockImplementation(async () => useVcs.setState({ heads: heads("c1") }));
    host.create.mockResolvedValue({ branch: "main", commits: ["c1"], note: null });
    press(createButton(), "Enter", { metaKey: true });
    await waitFor(() => expect(notices).toHaveLength(1));
    const sent = host.create.mock.calls[0]![0] as OwnCommitPlan;
    expect(sent.commits.map((c) => c.id)).toEqual(["1"]);
    expect(sent.left.map((l) => l.file.path)).toContain("web/Staff/staff.css");
    expect(notices[0]!.title).toBe("1 commit on main. Nothing was pushed.");
    expect(useCommit.getState()).toMatchObject({ message: "What I had written", operation: null });
    expect(sortButton()).toBeInTheDocument();

    refresh.mockImplementation(async () => useVcs.setState({ heads: heads(HEAD) }));
    await act(async () => notices[0]!.actions![0]!.run());
    await plan();
    expect(host.undo).toHaveBeenCalledWith(["c1"]);
    expect(row(/^staff\.css, You left it out/)).toBeInTheDocument();
  });

  it("offers no Undo after a push", async () => {
    await openPlan();
    refresh.mockImplementation(async () => useVcs.setState({ heads: heads("c2") }));
    fireEvent.click(createButton());
    await waitFor(() => expect(notices).toHaveLength(1));
    const branch = { head: "main", headCommit: "c2", operation: null, upstream: "origin/main", ahead: 2, behind: 0 };
    act(() => useVcs.setState({ branch }));
    expect(expired).toEqual([]);
    act(() => useVcs.setState({ branch: { ...branch, ahead: 0 } }));
    expect(expired).toContain(notices[0]!.key);
    await act(async () => notices[0]!.actions![0]!.run());
    expect(host.undo).not.toHaveBeenCalled();
  });

  it("makes them with the author, the date and the hooks of the window", async () => {
    await openPlan();
    const authorDate = "2026-03-02T09:30:00+02:00";
    act(() => useCommit.setState({ author: " Noor Bakr <noor@example.test> ", authorDate, runHooks: false }));
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    const author = "Noor Bakr <noor@example.test>";
    expect(host.create.mock.calls[0]![0]).toMatchObject({ author, authorDate, runHooks: false });
    await waitFor(() => expect(notices).toHaveLength(1));
  });

  it("makes them as the configured user, with the hooks, when the window says nothing", async () => {
    await openPlan();
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    expect(host.create.mock.calls[0]![0]).toMatchObject({ author: null, authorDate: null, runHooks: true });
    await waitFor(() => expect(notices).toHaveLength(1));
  });

  it.each([
    [true, "Git hooks run with each commit."],
    [false, "Git hooks do not run."],
  ])("says before Create whether hooks run (%s), and sends the same", async (runHooks, says) => {
    act(() => useCommit.setState({ runHooks }));
    expect(await openPlan()).toHaveTextContent(says);
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    expect(host.create.mock.calls[0]![0]).toMatchObject({ runHooks });
    await waitFor(() => expect(notices).toHaveLength(1));
  });

  it("changes the hooks in the commit options, whose Escape leaves the plan open", async () => {
    const shown = await openPlan();
    const options = within(shown).getByRole("button", { name: "Commit Options" });
    options.focus();
    fireEvent.click(options);
    const popup = await screen.findByRole("dialog", { name: "Commit Options" });
    fireEvent.click(within(popup).getByRole("checkbox", { name: "Run Git hooks" }));
    expect(shown).toHaveTextContent("Git hooks do not run.");
    press(within(popup).getByRole("checkbox", { name: "Run Git hooks" }), "Escape");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Commit Options" })).toBeNull());
    expect(shown).toBeInTheDocument();
    expect(options).toHaveFocus();
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    expect(host.create.mock.calls[0]![0]).toMatchObject({ runHooks: false });
    await waitFor(() => expect(notices).toHaveLength(1));
  });

  it("signs off as the window says", async () => {
    act(() => useCommit.setState({ signOff: true }));
    await openPlan();
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    const sent = host.create.mock.calls[0]![0] as OwnCommitPlan;
    expect(sent.commits.map((c) => c.body)).toEqual(Array(2).fill("Signed-off-by: Ida Holm <ida@example.test>"));
    await waitFor(() => expect(notices).toHaveLength(1));
  });

  it("says that the files changed, and reads them again", async () => {
    await openPlan();
    emit({ type: "fsChanged", created: [], modified: [`${ROOT}/README.md`], removed: [] } as never);
    expect(screen.queryByText("The files changed since they were read.")).toBeNull();
    emit({ type: "fsChanged", created: [], modified: [`${ROOT}/web/Staff/staff.css`], removed: [] } as never);
    expect(screen.getByText("The files changed since they were read.")).toBeInTheDocument();
    fireEvent.click(createButton());
    expect(host.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Read Again" }));
    await waitFor(() => expect(host.plan).toHaveBeenCalledTimes(2));
    expect(host.plan.mock.calls[1]![0]).toEqual(host.plan.mock.calls[0]![0]);
    await waitFor(() => expect(createButton()).not.toHaveAttribute("aria-disabled"));
  });

  it("notices another branch, and believes the host when it says so", async () => {
    await openPlan();
    act(() => useVcs.setState({ heads: heads(HEAD, "crt-733") }));
    expect(screen.getByText("The files changed since they were read.")).toBeInTheDocument();
    act(() => useSorting.setState({ stale: false }));
    host.create.mockRejectedValue(new IpcError({ kind: "outOfSync", message: "x" } as never));
    fireEvent.click(createButton());
    expect(await screen.findByText("The files changed since they were read.")).toBeInTheDocument();
  });

  it.each([
    ["secretUnanswered", "web/Staff/staff.css", /staff\.css holds a secret without an answer\. Read again/, true],
    ["secretAdded", "web/Staff/staff.css", /A Git hook put a secret into web\/Staff\/staff\.css\. Take it out/, true],
    ["secretInMessage", null, /message of a commit holds a secret\. Edit the message/, false],
    ["secretInAuthor", null, /Change it in the commit options/, false],
    ["nothingToCommit", null, /Include at least one/, false],
    ["twoRepositories", null, /Use the Commit button instead/, false],
  ] as const)("says what to do when the host refuses: %s", async (why, refused, says, again) => {
    await openPlan();
    const data = { type: "commitRefused", why, file: refused };
    host.create.mockRejectedValue(new IpcError({ kind: "invalidInput", message: "In other words.", data } as never));
    fireEvent.click(createButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Nothing was committed.");
    expect(alert).toHaveTextContent(says);
    expect(alert).not.toHaveTextContent("In other words");
    await waitFor(() => expect(createButton()).not.toHaveAttribute("aria-disabled"));
    const button = within(alert).queryByRole("button", { name: "Read Again" });
    if (!again) return expect(button).toBeNull();
    fireEvent.click(button!);
    await waitFor(() => expect(host.plan).toHaveBeenCalledTimes(2));
    await plan();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says that the files changed when the host refuses for that", async () => {
    await openPlan();
    const data = { type: "commitRefused", why: "changedSincePlan", file: null };
    host.create.mockRejectedValue(new IpcError({ kind: "outOfSync", message: "x", data } as never));
    fireEvent.click(createButton());
    expect(await screen.findByText("The files changed since they were read.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read Again" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows what a hook wrote, and the plan stays", async () => {
    await openPlan();
    const message = "The commit could not be made:\nstaff.css: 2 problems";
    host.create.mockRejectedValue(new IpcError({ kind: "git", message, data: null } as never));
    fireEvent.click(createButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Nothing was committed.");
    expect(alert).toHaveTextContent("The commit could not be made:");
    expect(alert).toHaveTextContent("staff.css: 2 problems");
    expect(within(alert).queryByRole("button", { name: "Read Again" })).toBeNull();
    expect(notices).toEqual([]);
    await waitFor(() => expect(createButton()).not.toHaveAttribute("aria-disabled"));
  });

  it("Escape while they are made stops that and keeps the plan", async () => {
    const answer = later<never>();
    host.create.mockReturnValue(answer.promise);
    await openPlan();
    fireEvent.click(createButton());
    await waitFor(() => expect(host.create).toHaveBeenCalled());
    press(createButton(), "Escape");
    expect(host.cancel).toHaveBeenCalledWith(host.create.mock.calls[0]![1]);
    await act(async () => answer.refuse(new IpcError({ kind: "cancelled", message: "Cancelled" } as never)));
    expect(screen.getByRole("region", { name: "Sort and Commit" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("signing off", () => {
  it("adds one line, next to the other last lines", () => {
    const person = "Ida Holm <ida@example.test>";
    const line = `Signed-off-by: ${person}`;
    expect(signedOff(null, person)).toBe(line);
    expect(signedOff("Staff asked for it.", person)).toBe(`Staff asked for it.\n\n${line}`);
    expect(signedOff("Why.\n\nRefs: CRT-733", person)).toBe(`Why.\n\nRefs: CRT-733\n${line}`);
    expect(signedOff(`Why.\n\n${line}`, person)).toBe(`Why.\n\n${line}`);
  });
});

describe("hiding secrets", () => {
  const old = ["9hTr", "Wq2LmN5pXz"].join("");
  const shown = (before: string | null, after: string | null, secrets: SecretFound[], sure = true) => {
    const sides = hideSecrets({ before, after }, secrets, sure);
    return { ...sides, all: `${sides.before}\n${sides.after}` };
  };

  it("hides the value, its repeats and the one it replaced", () => {
    const after = `PORT=8080\nORDERS_KEY=${KEY}\nURL=https://shop.example.test/?k=${KEY}`;
    const sides = shown(`PORT=8080\nORDERS_KEY=${old}`, after, [found(1)]);
    expect(sides.all).not.toContain(KEY.slice(4));
    expect(sides.all).not.toContain(old.slice(4));
    expect(sides.after).toContain("PORT=8080");
    expect(sides.after).toContain("ORDERS_KEY=");
  });

  it("hides a short value that the host shows nothing of", () => {
    const short = ["pw", "4711x"].join("-");
    const password: SecretFound = { ...found(1, "••••••••"), kind: "password" };
    const sides = shown(null, `user: ida\npassword: "${short}"`, [password]);
    expect(sides.after).toBe("user: ida\npassword: ••••••••");
  });

  it("hides a private key to its end, on both sides", () => {
    const begin = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");
    const end = ["-----END", "PRIVATE KEY-----"].join(" ");
    const block = (body: string) => `first\n${begin}\n${body}\n${end}\nlast`;
    const key: SecretFound = { ...found(1, "••••••••"), kind: "privateKey" };
    const sides = shown(block("b2xkIGxpbmU"), block("bmV3IGxpbmU="), [key]);
    expect(sides.all).not.toMatch(/b2xkIGx|bmV3IGx/);
    expect(sides.after).toMatch(/^first\n[•\n]+\nlast$/);
  });

  it("shows no value at all when it can't tell where they are", () => {
    const text = `ORDERS_KEY=${KEY}\nPORT=8080\n${old}=`;
    const named: SecretFound = { ...found(0, ""), kind: "fileName" };
    for (const sides of [
      shown(text, text, [named]),
      shown(text, text, []),
      shown(text, text, [found(1)]),
      shown(text, text, [found(9)]),
      shown(text, text, [found(0)], false),
    ])
      expect(sides.all).not.toMatch(new RegExp(`${KEY.slice(4)}|${old.slice(4)}|8080`));
  });
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { DiffData } from "@/features/vcs/diffInput";
import type { FactorySnapshot, JiraIssue, TaskDetail } from "@/platform/ipc";
import type { EditorInput } from "@/workbench/contributions";
import { keepSeen, useLooked } from "../board/updates";
import { at } from "../sample/people";
import { lateOrdersFailed } from "../sample/activity";
import { decision, tableForTwo } from "../sample/table";
import { patchAToB, INSET, PAY_FOOTER, ROOT } from "../sample/task-files";
import { holdDecision, task41, task47, task50 } from "../sample/task-others";
import { task42 } from "../sample/task42";
import { usageDetail } from "../sample/usage";
import { useFactory } from "../store";
import { activateChanges } from "./activateChanges";
import { ChangesPage } from "./ChangesPage";
import { forgetPlaces } from "./changesView";
import { rememberTicket } from "./jira";
import { landOn, usePlace } from "./open";
import { beforeIt, candidateOf, tabKey, type TaskView } from "./places";
import { TaskPage } from "./TaskPage";
import { openTaskSubView, registerTaskSubView, type TaskSubViewAt } from "./taskViews";
import { short, tokensOf, turnsOf } from "./usage";

const world = vi.hoisted(() => ({
  opened: vi.fn(),
  shown: vi.fn(),
  diff: vi.fn(),
  work: vi.fn(),
  file: vi.fn(async (path: string) => `now ${path}`),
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
vi.mock("./Activity", () => ({ TaskActivity: ({ last }: { last?: ReactNode }) => <div role="log">{last}</div> }));
vi.mock("@/features/vcs/DiffEditor", () => ({
  DiffEditor: ({ input }: { input: EditorInput }) => {
    world.shown(input.data);
    return <div role="region" aria-label="Diff" />;
  },
}));
vi.mock("../client", () => ({
  factoryClient: () => ({
    candidateDiff: world.diff,
    workDiff: world.work,
    readFile: world.file,
    ticket: async () => Promise.reject(new Error("No Jira here")),
    proof: async () => ({ mime: "text/plain", text: "", base64: null }),
  }),
}));

const show = (detail: TaskDetail) =>
  useFactory.setState({ factory: tableForTwo(), openTask: 42, details: new Map([[42, detail]]) });

beforeEach(() => {
  vi.clearAllMocks();
  world.place = false;
  forgetPlaces();
  world.diff.mockResolvedValue(patchAToB);
  world.work.mockResolvedValue({ base: "", diff: "" });
  useFactory.setState(useFactory.getInitialState(), true);
  usePlace.setState({ from: null, show: null, land: null });
});

describe("what changed", () => {
  it("shows the change a question proposes before anything is built", () => {
    show(task50());
    useFactory.setState({ factory: tableForTwo({ decisions: [holdDecision] }) });
    render(<ChangesPage detail={task50()} />);
    expect(screen.getByText("Nothing is changed until you answer.")).toBeInTheDocument();
  });

  const last = () => world.shown.mock.lastCall![0] as DiffData;
  /** The view as a link opens it. */
  const changes = async (detail: TaskDetail, at?: TaskSubViewAt) => {
    await act(() => openTaskSubView(detail.card.id, "changes", at));
    return render(<ChangesPage detail={detail} />);
  };

  it("compares the real files with the commit the work started from", async () => {
    await changes(task42("10:55"), { letter: "B" });
    await screen.findByRole("region", { name: "Diff" });
    const { left, right, chain } = last();
    expect(left).toMatchObject({ type: "rev", rev: "5d20b7f1", label: "Where it started" });
    expect(right).toMatchObject({ type: "rev", rev: "c81d4b72" });
    expect(chain).toHaveLength(3);
    expect(world.diff).toHaveBeenCalledWith(42, "B", null);
  });

  it("compares with an earlier try", async () => {
    await changes(task42("10:55"), { letter: "B", against: "A" });
    await screen.findByRole("region", { name: "Diff" });
    expect(world.diff).toHaveBeenCalledWith(42, "B", "A");
    expect(last().left).toMatchObject({ type: "rev", label: "Try A" });
  });

  it("offers no diff when the start is not known", async () => {
    const detail = task42("10:55");
    const candidates = detail.candidates.map((c) => ({ ...c, base: "" }));
    await changes({ ...detail, candidates }, { letter: "B" });
    expect(await screen.findByText(PAY_FOOTER)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in the Diff Editor" })).toBeNull();
  });

  it("shows only what was edited under one access", async () => {
    const detail = task42("10:41");
    const grant = detail.grants[0]!;
    const made = candidateOf(detail, grant)!;
    expect([made.letter, beforeIt(detail, made)?.letter]).toEqual(["B", "A"]);
    await changes(detail, { letter: "B", against: "A", grant: grant.id });
    expect(screen.getByText("Edited under a grant from the Lead · ended 10:41")).toBeInTheDocument();
    await screen.findByRole("region", { name: "Diff" });
    expect(last()).toMatchObject({ path: `${ROOT}/${INSET}` });
    // The only file: there is nothing to go on to.
    expect(last().chain).toBeUndefined();
  });

  it("shows an earlier try when a link asks for it, and leads back to the latest", async () => {
    await changes(task42("10:55"), { letter: "A" });
    await screen.findByRole("region", { name: "Diff" });
    expect(world.diff).toHaveBeenLastCalledWith(42, "A", null);
    expect(screen.getByText(/^Try A, handed over .* A later one replaced it\.$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show the Latest Try" }));
    await vi.waitFor(() => expect(world.diff).toHaveBeenLastCalledWith(42, "B", null));
    expect(screen.queryByText(/A later one replaced it/)).toBeNull();
  });

  it("leads from what one access changed to all changes", async () => {
    const detail = task42("10:41");
    await changes(detail, { letter: "B", against: "A", grant: detail.grants[0]!.id });
    fireEvent.click(screen.getByRole("button", { name: "Show All Changes" }));
    await vi.waitFor(() => expect(world.diff).toHaveBeenLastCalledWith(42, "B", null));
    await screen.findByRole("region", { name: "Diff" });
    expect(last().chain).toHaveLength(3);
  });

  it("keeps the try and the file when the reader leaves the view and comes back", async () => {
    const detail = task42("10:55");
    const view = await changes(detail, { letter: "A", path: INSET });
    await screen.findByRole("region", { name: "Diff" });
    view.unmount();
    // The tabs of the task ask for nothing.
    await changes(detail);
    await screen.findByRole("region", { name: "Diff" });
    expect(world.diff).toHaveBeenLastCalledWith(42, "A", null);
    expect(last()).toMatchObject({ path: `${ROOT}/${INSET}` });
  });

  it("says so when nothing was built under the access yet", async () => {
    const detail = task42("10:33");
    await changes(detail, { grant: detail.grants[0]!.id });
    expect(screen.getByText("What was changed there shows here once it is built.")).toBeInTheDocument();
  });
});

/** The tab of `detail`, on `view`. */
const open = (detail: TaskDetail, over: Partial<FactorySnapshot> = {}, view: TaskView = "place") => {
  const { id } = detail.card;
  const base = tableForTwo(over);
  const factory = {
    ...base,
    cards: [...base.cards.filter((c) => c.id !== id), detail.card],
    members: base.members.map((m) => detail.people.find((p) => p.name === m.name) ?? m),
  };
  useFactory.setState({ factory, openTask: id, details: new Map([[id, detail]]) });
  const tab = { task: id, view };
  return render(<TaskPage input={{ kind: "factory.task", key: tabKey(tab), data: tab } as EditorInput} />);
};
const properties = () => screen.getByRole("complementary", { name: "Properties" });

describe("the page of a task", () => {
  it("says what works, and why something does not", () => {
    const { container } = open(task42("10:24"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Finish mobile checkout");
    expect(properties()).toHaveTextContent(/Status.*Building/);
    expect(container.querySelectorAll("[data-check]")).toHaveLength(6);
    expect(screen.getByText("5 of 6, 1 failed")).toBeInTheDocument();
    expect(container.querySelector("[data-check=failed]")).toHaveTextContent("sits on top of Pay");
    expect(container.querySelector("[data-check=passed]")).not.toHaveTextContent("Tested, it passes");
  });

  it("opens a check to what each agent did for it, and a line of it to its proof", () => {
    open(task42("10:24"));
    const check = screen.getByRole("button", { name: /Pay is visible and reachable at 375 px/ });
    expect(check).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(check);
    expect(check).toHaveAttribute("aria-expanded", "true");
    const done = within(check.closest("li")!);
    expect(done.getByText("Built in try A")).toBeInTheDocument();
    const shown = done.getAllByRole("button").find((b) => b !== check)!;
    fireEvent.click(shown);
    expect(world.run).toHaveBeenCalledWith("factory.task.proof", expect.objectContaining({ proof: expect.anything() }));
  });

  it("says that a task that asks is with the person", () => {
    open(task50(), { decisions: [holdDecision] });
    expect(properties()).toHaveTextContent("You, to answer");
  });

  it("opens the ticket in the IDE, by its key", () => {
    const ticket = { key: "CRT-722", title: "Clearer declined-card message", kind: "Bug", url: null };
    open({ ...task42("10:10"), ticket });
    fireEvent.click(within(properties()).getByRole("button", { name: "CRT-722" }));
    expect(world.run).toHaveBeenCalledWith("factory.ticket.open", { key: "CRT-722" });
  });

  it("opens the ticket of a planned task that the team linked by itself, not one that was handed over", () => {
    const ticket = { key: "CRT-801", title: "Clearer declined-card message", kind: "Bug", url: null };
    const planned = { ...task47(), ticket };
    rememberTicket({ key: "CRT-801", description: "The guest sees a code.", acceptance: [] } as unknown as JiraIssue);
    const change = {
      ...task42("10:41").changes[0]!,
      id: "link",
      what: "Linked CRT-801",
      undoable: true,
      undone: false,
    };
    const shown = () => within(screen.getByRole("region", { name: "Jira ticket" }));
    const { unmount } = open({ ...planned, changes: [change] });
    expect(shown().getByRole("button", { name: "Less" })).toHaveAttribute("aria-expanded", "true");
    unmount();
    open({ ...planned, changes: [] });
    expect(shown().getByRole("button", { name: "Read" })).toHaveAttribute("aria-expanded", "false");
  });

  it("names the branch beside the task, but not one that is called what its folder is called", () => {
    const base = task42("10:10");
    const at = (branch: string) => ({ ...base, workspace: { ...base.workspace, path: "/work/task-42", branch } });
    const { unmount } = open(at("task/task-42"));
    expect(within(properties()).queryByText("Branch")).toBeNull();
    expect(properties()).toHaveTextContent("Worktreetask-42");
    unmount();
    open(at("fix/late-orders"));
    expect(properties()).toHaveTextContent("Branchfix/late-orders");
  });

  it("tells what a finished task cost", () => {
    open(task41());
    expect(screen.getByRole("heading", { name: "What works now" })).toBeInTheDocument();
    expect(properties()).toHaveTextContent("Spent$3.20");
    expect(properties()).toHaveTextContent("Nobody, it is done");
  });

  it("says how many tokens the money bought, once its agents have used any", () => {
    const detail = usageDetail();
    const tokens = tokensOf(turnsOf(detail.usage!.sessions)).all;
    open(detail);
    expect(tokens).toBeGreaterThan(0);
    expect(properties()).toHaveTextContent(new RegExp(`Spent\\$\\d+\\.\\d\\d, ${short(tokens)} tokens`));
  });

  it("keeps what changed in Jira on the page of the task that was opened for it", async () => {
    const stop = keepSeen();
    const base = task42("10:10");
    const update = { source: "Jira", kind: "moved" as const, who: "Ida Holm", text: "Moved to Testing", atMs: 0 };
    const ticket = { key: "CRT-722", title: "Clearer declined-card message", kind: "Bug", url: null };
    const detail: TaskDetail = { ...base, card: { ...base.card, ticket: ticket.key, update }, ticket };
    useFactory.setState({ openTask: null });
    open(detail);
    expect(useLooked.getState()).toEqual({ task: 42, update });
    // The record took the change off the card, as it does once it was looked at.
    act(() =>
      useFactory.setState((s) => ({
        factory: { ...s.factory!, cards: s.factory!.cards.map((c) => ({ ...c, update: null })) },
      })),
    );
    expect(screen.getByRole("region", { name: "Jira ticket" })).toHaveTextContent(
      /Changed .* ago: Ida Holm: Moved to Testing/,
    );
    act(() => useFactory.setState({ openTask: null }));
    expect(useLooked.getState().update).toBeNull();
    stop();
  });

  it("leaves out what a planned task does not have yet", () => {
    open(task47());
    expect(properties()).toHaveTextContent("StartedNot yet");
    expect(properties()).toHaveTextContent("Nobody yet");
    for (const label of ["Branch", "Worktree", "Changes", "Pull request"])
      expect(within(properties()).queryByText(label)).toBeNull();
  });

  it("offers to restart whoever does not answer", () => {
    const detail = task42("10:24");
    open({ ...detail, silence: { member: "Builder-1", sinceMs: at("10:18"), restarts: 0 } });
    expect(screen.getByText("Stuck")).toBeInTheDocument();
    const said = within(screen.getByRole("log"));
    expect(said.getByText(/The Builder has not answered since 10:18/)).toBeInTheDocument();
    expect(said.getByRole("button", { name: "Give It to Another Builder" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restart It Now" }));
    expect(world.run).toHaveBeenCalledWith("factory.task.restart", { task: 42 });
  });

  describe("when its branch changed the same lines", () => {
    const conflict = { branch: "main", files: [PAY_FOOTER], atMs: at("10:20"), withPerson: false };
    const asked = decision("merge-42-A-1", "Which ones stay?", at("10:22"), { kind: "stuck", task: 42 });
    const said = () => screen.getByRole("log");

    it("says that the Builder brings both together, and offers the merge", () => {
      open({ ...task42("10:24"), conflict });
      expect(said()).toHaveTextContent(/main changed the same lines as this task.*The Builder is bringing both/);
      expect(said()).toHaveTextContent("PayFooter.tsx");
      fireEvent.click(within(said()).getByRole("button", { name: "Open the Merge" }));
      expect(world.run).toHaveBeenCalledWith("factory.task.merge", { task: 42 });
    });

    it("leaves the answers to the question that waits for the person", () => {
      const detail = task42("10:24");
      open(
        { ...detail, card: { ...detail.card, state: "needsYou" }, conflict: { ...conflict, withPerson: true } },
        { decisions: [asked] },
      );
      expect(said()).toBeEmptyDOMElement();
    });

    it("says that it is checked again once the person merged it", () => {
      const merged = { ...asked, state: "answered" as const, answer: "merged", answeredMs: at("10:23") };
      open({ ...task42("10:24"), conflict, decisions: [merged] });
      expect(said()).toHaveTextContent("You brought main and this task together. It is checked again before it lands.");
      expect(within(said()).queryByRole("button")).toBeNull();
    });
  });
});

describe("the views of a task", () => {
  const made = (count: string) => (detail: TaskDetail) => (detail.candidates.length ? count : null);
  const usage = () => registerTaskSubView({ id: "usage", count: made("412k"), render: () => <p>What it took</p> });
  const changes = () =>
    registerTaskSubView({ id: "changes", count: made("3"), failed: () => true, render: () => null });
  let off: (() => void)[] = [];
  beforeEach(() => (off = [usage(), changes()]));
  afterEach(() => off.forEach((d) => d()));

  it("stand in the header in their order with their counts, and open in the same tab", () => {
    open(task42("10:24"));
    const nav = screen.getByRole("navigation", { name: "Views of the task" });
    const [first, second, ...rest] = within(nav).getAllByRole("button");
    expect([first!.textContent, second!.textContent, rest.length]).toEqual(["Changes3", "Usage412k", 0]);
    first!.focus();
    fireEvent.keyDown(first!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(second);
    fireEvent.click(second!);
    expect(world.opened).toHaveBeenCalledWith(
      expect.objectContaining({ key: "factory.task:42", data: { task: 42, view: "usage" } }),
      expect.anything(),
    );
  });

  it("have no tab while they have nothing to show, but for the one that is open", () => {
    off.push(registerTaskSubView({ id: "flows", count: () => null, render: () => <p>No flows</p> }));
    const { unmount } = open(task42("10:24"));
    expect(screen.queryByRole("button", { name: "Flows" })).toBeNull();
    unmount();
    open(task42("10:24"), {}, "flows");
    expect(screen.getByRole("button", { name: "Flows" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Back to #42" })).toBeInTheDocument();
  });

  it("show their page in place of the overview", () => {
    open(task42("10:24"), {}, "usage");
    expect(screen.getByText("What it took")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Properties" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Usage/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("are not there before anything is made", () => {
    open(task47());
    expect(screen.queryByRole("navigation", { name: "Views of the task" })).toBeNull();
  });
});

describe("work that is not handed over", () => {
  const SERVICE = "src/Orders/OrderService.cs";
  const patch = (path: string, ...added: string[]) =>
    [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, `@@ -1,1 +1,${added.length + 1} @@`, " {"]
      .concat(added.map((l) => `+${l}`))
      .join("\n");
  const first = patch(SERVICE, "var now = clock.Now;", "if (now > shop.ClosesAt)", "    return Refuse();");
  const more = `${first}\n${patch("src/Shops/Shop.cs", "public TimeOnly ClosesAt;")}`;
  const building = (over: Partial<TaskDetail> = {}): TaskDetail => {
    const of = lateOrdersFailed();
    return { ...of, card: { ...of.card, state: "building", candidate: null }, candidates: [], ...over };
  };
  const tab = () => screen.queryByRole("button", { name: /^Changes/ });
  const last = () => world.shown.mock.lastCall![0] as DiffData;
  let off: () => void;
  beforeEach(() => {
    world.work.mockResolvedValue({ base: "9e04c1d7", diff: first });
    off = activateChanges();
  });
  afterEach(() => off());

  it("is counted in the header and beside the task", async () => {
    open(building());
    expect(await within(properties()).findByText("1 file, +3 −0")).toBeInTheDocument();
    expect(tab()).toHaveTextContent("Changes1");
    expect(world.work).toHaveBeenCalledWith(52);
  });

  it("is not asked for once a try is handed over, nor before there is a worktree", async () => {
    const { unmount } = open({ ...building(), candidates: lateOrdersFailed().candidates });
    expect(tab()).toHaveTextContent("Changes3");
    unmount();
    const { workspace } = building();
    open(building({ workspace: { ...workspace, state: "none", path: null } }));
    await act(async () => {});
    expect(world.work).not.toHaveBeenCalled();
    expect(within(properties()).queryByText("Changes")).toBeNull();
  });

  it("reads as not finished, against where it started, with the files as they are now", async () => {
    open(building(), {}, "changes");
    await screen.findByRole("region", { name: "Diff" });
    expect(screen.getByText(/^Not finished\. This is what the worktree holds so far/)).toBeInTheDocument();
    const { path } = building().workspace;
    expect(last()).toMatchObject({
      left: { type: "rev", rev: "9e04c1d7" },
      right: { type: "text", text: `now ${path}/${SERVICE}`, labelDetail: "not finished" },
    });
  });

  it("stays as it was opened until the reader asks for what was written since", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(building(), {}, "changes");
    await screen.findByRole("region", { name: "Diff" });
    const since = () => screen.queryByRole("button", { name: "Show What Was Written Since" });
    expect(since()).toBeNull();
    world.work.mockResolvedValue({ base: "9e04c1d7", diff: more });
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(tab()).toHaveTextContent("Changes2");
    expect(last().chain ?? [last()]).toHaveLength(1);
    fireEvent.click(since()!);
    await vi.waitFor(() => expect(last().chain).toHaveLength(2));
    expect(since()).toBeNull();
    vi.useRealTimers();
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
    expect(document.activeElement).toBe(container.querySelector("[data-task-scroll]"));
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
    expect(document.activeElement).toBe(container.querySelector("[data-task-scroll]"));
  });

  it("stays with the page when the button that had it is gone, and with one that is on again", async () => {
    const detail = task42("10:24");
    show({ ...detail, silence: { member: "Builder-1", sinceMs: at("10:18"), restarts: 0 } });
    let ran = () => {};
    world.run.mockReturnValueOnce(new Promise((done) => (ran = () => done(true))));
    const { container } = render(<TaskPage input={input} />);
    const restart = screen.getByRole("button", { name: "Restart It Now" });
    restart.focus();
    fireEvent.click(restart);
    // As a browser does with a button that is turned off.
    act(() => restart.blur());
    expect(restart).toBeDisabled();
    await act(async () => ran());
    expect(document.activeElement).toBe(restart);
    act(() => show(detail));
    await vi.waitFor(() => expect(document.activeElement).toBe(container.querySelector("[data-task-scroll]")));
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
    open(detail);
    expect(properties()).toHaveTextContent(/Status.*In review/);
    expect(properties()).toHaveTextContent("8768open, 2 comments");
    expect(properties()).toHaveTextContent("Buildbuild running");
    expect(within(properties()).getByRole("button", { name: "8768" })).toBeInTheDocument();
    expect(within(properties()).getByRole("button", { name: "CRT-722" })).toBeInTheDocument();
  });
});

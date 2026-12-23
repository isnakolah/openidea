import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { registerActions } from "@/platform/actions";
import type { TaskDetail } from "@/platform/ipc";
import { useWebRunConfigs } from "@/workbench/contributions";
import {
  CLEARER,
  deposits,
  draftForIda,
  fromIda,
  fromNoor,
  lateOrders,
  lateOrdersFailed,
  noteOnNow,
  orders,
  OWN_WORDS,
} from "../sample/activity";
import { orderPatches } from "../sample/changes";
import { sampleClient } from "../sample/client";
import { at } from "../sample/people";
import { setScene } from "../sample/scene";
import { event, say } from "../sample/task-parts";
import { setCommentBox } from "../shared/comments";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { TaskActivity } from "./Activity";
import { ActivityBox, mentionAt } from "./ActivityBox";
import { focusBox, markSeen, useActivity } from "./activityState";
import { usePlace } from "./open";

const world = vi.hoisted(() => ({ view: vi.fn(async () => {}), ask: vi.fn(), notify: vi.fn() }));
vi.mock("./taskViews", async (load) => ({ ...(await load<object>()), openTaskSubView: world.view }));
vi.mock("../board/leadAsk", () => ({ askLeadAbout: world.ask }));
vi.mock("@/editor/lineTokens", () => ({ previewColors: async () => null }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));

const fresh = useFactory.getInitialState();
let send: MockInstance<typeof sampleClient.act>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setNow(at("15:07"));
  useActivity.setState({ tasks: {}, focus: null, sent: null });
  usePlace.setState({ from: null, show: null, land: null });
  send = vi.spyOn(sampleClient, "act");
});
afterEach(() => {
  setCommentBox(52, null);
  setNow(null);
  setScene(null);
  vi.restoreAllMocks();
});

function Page({ task }: { task: number }) {
  const detail = useFactory((s) => s.details.get(task));
  const factory = useFactory((s) => s.factory);
  if (!detail || !factory) return null;
  return (
    <>
      <TaskActivity detail={detail} />
      <ActivityBox detail={detail} factory={factory} />
    </>
  );
}

async function open(detail: TaskDetail) {
  const task = detail.card.id;
  const factory = orders([detail]);
  setScene({ factory, tasks: { [task]: detail }, texts: orderPatches });
  useFactory.setState({ ...fresh, factory, openTask: task, details: new Map([[task, detail]]) }, true);
  const page = render(<Page task={task} />);
  // The comments are read again when the task opens.
  await settle(() => {});
  return page;
}

const card = (who: string) => screen.getByRole("article", { name: `Comment by ${who}` });
const button = (name: string | RegExp, part: HTMLElement = document.body) => within(part).getByRole("button", { name });
/** Does `what` and waits until the sample has answered. */
const settle = (what: () => void) =>
  act(async () => {
    what();
    await new Promise((done) => setTimeout(done));
  });
/** Presses Undo in the notice that says `title`. */
const undo = (title: string) => {
  const notice = world.notify.mock.calls.map(([n]) => n).find((n) => n.title === title);
  return settle(() => notice.actions[0].run());
};
const click = (el: HTMLElement) => settle(() => void fireEvent.click(el));
const sent = () => send.mock.calls.map(([action]) => action.type);

describe("reading a task", () => {
  it("starts at the last change of state, and shows what came before when asked", async () => {
    await open(lateOrders());
    const more = button("Show 12 earlier");
    expect(screen.queryByText(/It starts when a Builder is free/)).toBeNull();
    await click(more);
    expect(screen.getByText(/It starts when a Builder is free/)).toBeInTheDocument();
    expect(button("Hide 12 earlier")).toHaveAttribute("aria-expanded", "true");
  });

  it("shows who speaks, the change they made and who has it next", async () => {
    await open(lateOrdersFailed());
    const built = screen.getByRole("article", { name: "Builder, 14:31" });
    expect(built).toHaveTextContent("@Tester it is ready.");
    expect(built).toHaveTextContent("Tester picked up, 14:32");
    await waitFor(() => expect(built).toHaveTextContent('return Refuse("Shop is closed");'));
    await click(button(/OrderService\.cs/, built));
    expect(world.view).toHaveBeenCalledWith(52, "changes", { path: "src/Orders/OrderService.cs", line: 57 });
    await click(button(/Worked 26 min/, built));
    expect(within(built).getByText("dotnet test, 311 passed")).toBeInTheDocument();
  });

  it("shows a failed check with what should have happened, which opens it in Checks", async () => {
    await open(lateOrdersFailed());
    const run = screen.getByRole("region", { name: "Place an order, Failed at step 4" });
    expect(run).toHaveTextContent("Expected409 Conflict");
    expect(run).toHaveTextContent("Actual201 Created");
    await click(within(run).getAllByRole("button")[0]!);
    expect(world.view).toHaveBeenCalledWith(52, "checks", { check: "check-2" });
  });

  it("narrows to one kind and says so", async () => {
    await open(lateOrders());
    await click(button("Show in the Activity"));
    await click(screen.getByRole("menuitemcheckbox", { name: "Only Jira and Pull Requests" }));
    expect(screen.getByText("Only Jira and the pull request")).toBeInTheDocument();
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual([
      "Comment by Noor Bakr",
      "Comment by Ida Holm",
    ]);
  });

  it("marks what came since the last look", async () => {
    markSeen("orders", 52, at("15:01"));
    await open(lateOrders());
    expect(screen.getAllByRole("img", { name: "New since you last looked" })).toHaveLength(2);
  });

  it("brings the message somebody asked for, also a folded one", async () => {
    await open(lateOrders());
    await act(async () => usePlace.setState({ show: { message: "a2", turn: 1 } }));
    expect(screen.getByText(/It starts when a Builder is free/)).toBeInTheDocument();
  });

  it("says who is at work, and lets the person watch", async () => {
    const watched = vi.fn();
    const off = registerActions([
      { id: "agents.followSession", title: "Follow", run: ({ arg }) => watched(arg) as undefined },
    ]);
    await open(lateOrdersFailed());
    const members = orders([]).members.map((m) =>
      m.role === "tester"
        ? { ...m, task: 52, state: "working" as const, activity: "Running step 4", session: "s1" }
        : m,
    );
    act(() => useFactory.setState((s) => ({ factory: { ...s.factory!, members } })));
    expect(screen.getByText("Tester is running step 4")).toBeInTheDocument();
    await click(button("Follow"));
    expect(watched).toHaveBeenCalledWith("s1");
    off();
  });

  it("keeps what it has when Jira can't be read, and tries again", async () => {
    const read = vi.spyOn(sampleClient, "readComments");
    read.mockResolvedValueOnce({ jira: "You are signed out.", pullRequest: null });
    await open(lateOrders());
    expect(screen.getByText(/Jira can't be read now: You are signed out\./)).toBeInTheDocument();
    expect(card("Ida Holm")).toBeInTheDocument();
    await click(button("Try Again"));
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Jira can't be read now/)).toBeNull();
  });
});

describe("a question", () => {
  it("is answered where it stands, and stays", async () => {
    await open(deposits());
    const asked = screen.getByRole("article", { name: "Lead, 12:44" });
    expect(asked).toHaveTextContent("@You allow a change to a payment rule?");
    expect(asked).toHaveTextContent("Waits for you");
    await click(button("Allow for #50 Only", asked));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "decide", decision: "deposit", option: "allow" }),
    );
    const after = screen.getByRole("article", { name: "Lead, 12:44" });
    expect(after).toHaveTextContent("You answered, 15:07");
    expect(within(after).queryByRole("button", { name: "Decline" })).toBeNull();
    expect(screen.getByRole("article", { name: "You, 15:07" })).toHaveTextContent("Allow for #50 Only");
  });
});

describe("what the factory did by itself", () => {
  it("is taken back by its name, and the keyboard stays on its line", async () => {
    await open(lateOrders());
    await click(button("Show 12 earlier"));
    const unlink = button("Unlink");
    const line = unlink.closest("p")!;
    expect(line).toHaveTextContent("Linked CRT-733 automatically.");
    unlink.focus();
    await click(unlink);
    expect(send).toHaveBeenLastCalledWith({ type: "undoChange", change: "linked" });
    expect(line).toHaveFocus();
  });
});

describe("a comment", () => {
  it("gets an answer only when the person posts it", async () => {
    await open(lateOrders());
    await click(button("Reply on the Pull Request", card("Noor Bakr")));
    const field = within(card("Noor Bakr")).getByRole("textbox", { name: "Reply to Noor" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "Good catch, we will add that case." } });
    await settle(() => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(sent()).toEqual(["commentReply"]);
    expect(card("Noor Bakr")).toHaveTextContent("Reply waits for you");
    expect(card("Noor Bakr")).toHaveTextContent("Your replynot posted yet");
    await click(button("Post on the Pull Request", card("Noor Bakr")));
    expect(send).toHaveBeenLastCalledWith({ type: "commentPost", task: 52, comment: fromNoor.id, resolve: false });
    expect(card("Noor Bakr")).toHaveTextContent("Answered");
    expect(card("Noor Bakr")).toHaveTextContent("Good catch, we will add that case.");
    expect(world.notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Posted on the pull request as you.", level: "info" }),
    );
  });

  it("keeps the words of a post that failed, and says why", async () => {
    const draft = { ...draftForIda.draft!, failed: "Jira did not answer." };
    await open(lateOrders([{ ...fromIda, ...draftForIda, draft }]));
    expect(within(card("Ida Holm")).getByRole("alert")).toHaveTextContent("It was not posted: Jira did not answer.");
    expect(card("Ida Holm")).toHaveTextContent("Yes, the message will say when the shop opens again.");
    expect(card("Ida Holm")).toHaveTextContent("The Lead checked it: the refusal has no opening time today");
    expect(button("Post in Jira", card("Ida Holm"))).toBeEnabled();
  });

  it("goes back into the box to be changed, and away when it is discarded", async () => {
    await open(lateOrders([{ ...fromIda, ...draftForIda }]));
    await click(button("Change", card("Ida Holm")));
    expect(within(card("Ida Holm")).getByRole("textbox")).toHaveValue(
      "Yes, the message will say when the shop opens again.",
    );
    await click(button("Cancel", card("Ida Holm")));
    await click(button("Discard", card("Ida Holm")));
    expect(sent()).toEqual(["commentDiscard"]);
    expect(card("Ida Holm")).toHaveTextContent("Waits for you");
    await undo("The reply is discarded.");
    expect(within(card("Ida Holm")).getByRole("textbox")).toHaveValue(
      "Yes, the message will say when the shop opens again.",
    );
  });

  it("waits for the answer to its question, also after a reply, and says nothing old afterwards", async () => {
    await open(lateOrders([{ ...fromIda, ...draftForIda }]));
    await click(button("Post in Jira", card("Ida Holm")));
    expect(card("Ida Holm")).toHaveTextContent("Waits for you");
    expect(card("Ida Holm")).toHaveTextContent("The Lead picked it up and asks you.");
    await click(button("Add It"));
    expect(card("Ida Holm")).toHaveTextContent("Answered");
    expect(card("Ida Holm")).not.toHaveTextContent("asks you");
  });

  it("goes to the team with a note", async () => {
    await open(lateOrders());
    await click(button("Send to the Team", card("Noor Bakr")));
    const field = within(card("Noor Bakr")).getByRole("textbox");
    fireEvent.change(field, { target: { value: "01:00 is enough" } });
    await settle(() => void fireEvent.submit(field.closest("form")!));
    expect(send).toHaveBeenLastCalledWith({
      type: "commentSend",
      task: 52,
      comment: fromNoor.id,
      note: "01:00 is enough",
    });
    expect(card("Noor Bakr")).toHaveTextContent("Being worked on");
    expect(card("Noor Bakr")).toHaveTextContent("Your note: 01:00 is enough");
  });

  it("is resolved and reopened", async () => {
    await open(lateOrders());
    await click(button("Resolve", card("Noor Bakr")));
    expect(send).toHaveBeenLastCalledWith({
      type: "commentThread",
      task: 52,
      comment: fromNoor.id,
      status: "resolved",
    });
    expect(within(card("Noor Bakr")).queryByRole("button", { name: "Resolve" })).toBeNull();
    await click(button("Reopen", card("Noor Bakr")));
    expect(card("Noor Bakr")).toHaveTextContent("Active");
  });

  it("is taken to the Lead with its words", async () => {
    await open(lateOrders());
    await click(button("Ask the Lead About This Comment", card("Ida Holm")));
    expect(world.ask).toHaveBeenCalledWith({
      label: "Ida Holm in CRT-733",
      text: fromIda.text,
      task: 52,
      what: "comment",
    });
  });

  it("of the team's Reviewer gets its answer at once: nothing of it leaves the machine", async () => {
    await open(lateOrders([noteOnNow]));
    await click(button("Reply to the Reviewer", card("Reviewer")));
    const field = within(card("Reviewer")).getByRole("textbox");
    fireEvent.change(field, { target: { value: "Keep it." } });
    await settle(() => void fireEvent.submit(field.closest("form")!));
    expect(sent()).toEqual(["commentReply"]);
    expect(card("Reviewer")).toHaveTextContent("Keep it.");
    expect(card("Reviewer")).not.toHaveTextContent("not posted yet");
  });
});

describe("the box", () => {
  const box = () => screen.getByRole("textbox", { name: /Leave a comment|Comment on/ });
  const type = (value: string) =>
    act(() => void fireEvent.change(box(), { target: { value, selectionStart: value.length } }));
  const key = (name: string) => settle(() => void fireEvent.keyDown(box(), { key: name }));

  it("writes to the team, and says who gets it when nobody is named", async () => {
    await open(lateOrders());
    expect(screen.getByText("No @ goes to the Lead")).toBeInTheDocument();
    type("Keep the message short.");
    await key("Enter");
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "post", text: "Keep the message short." }));
    expect(box()).toHaveValue("");
    expect(screen.getByRole("article", { name: "You, 15:07" })).toHaveTextContent("Keep the message short.");
    // A question waits all this time: only its own buttons answer it.
    expect(sent()).toEqual(["post"]);
    expect(button("Add It")).toBeEnabled();
  });

  it("gives the words of a comment that was thrown away back, and has the keyboard", async () => {
    await open(lateOrders());
    await click(button("Where this comment goes: Team"));
    await click(screen.getByRole("menuitemcheckbox", { name: "Jira, CRT-733" }));
    type("Thanks, Ida.");
    await key("Enter");
    act(() => (document.activeElement as HTMLElement).blur());
    await click(button("Discard"));
    expect(screen.queryByText("Thanks, Ida.")).toBeNull();
    expect(box()).toHaveFocus();
    await undo("The comment is discarded.");
    expect(box()).toHaveValue("Thanks, Ida.");
    expect(button("Where this comment goes: CRT-733")).toBeInTheDocument();
  });

  it("finds someone after an @, from the keyboard", async () => {
    await open(lateOrders());
    type("please @t");
    expect(screen.getByRole("option", { name: /Tester/ })).toHaveAttribute("aria-selected", "true");
    await key("Enter");
    expect(box()).toHaveValue("please @Tester-1 ");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("has the caret after the name before the next key comes", async () => {
    await open(lateOrders());
    act(() => void fireEvent.change(box(), { target: { value: "please @t now", selectionStart: 9 } }));
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
    await key("Enter");
    expect(box()).toHaveValue("please @Tester-1 now");
    expect((box() as HTMLTextAreaElement).selectionStart).toBe("please @Tester-1 ".length);
  });

  it("has words for Jira wait until the person confirms them", async () => {
    await open(lateOrders());
    await click(button("Where this comment goes: Team"));
    await click(screen.getByRole("menuitemcheckbox", { name: "Jira, CRT-733" }));
    expect(screen.getByText("Posts in Jira as you, after the team has checked it")).toBeInTheDocument();
    type("Thanks, Ida.");
    await key("Enter");
    expect(sent()).toEqual(["commentWrite"]);
    await click(button("Post in Jira"));
    expect(sent()).toEqual(["commentWrite", "commentPost"]);
    expect(card("You")).toHaveTextContent("Posted in Jira");
  });

  it("improves the words and gives the person's own back", async () => {
    const off = registerActions([
      {
        id: "agents.askAside",
        title: "Ask",
        run: ({ arg }) => (arg as { onAnswer: (a: string) => void }).onAnswer(CLEARER),
      },
    ]);
    await open(lateOrders());
    type(OWN_WORDS);
    await click(button("Improve With Claude"));
    await waitFor(() => expect(box()).toHaveValue(CLEARER));
    await click(button("Undo Improve"));
    expect(box()).toHaveValue(OWN_WORDS);
    expect(send).not.toHaveBeenCalled();
    off();
  });

  it("takes the keyboard when it is asked to, while it is there", async () => {
    const { unmount } = await open(lateOrders());
    act(() => void focusBox(52));
    expect(box()).toHaveFocus();
    unmount();
    expect(focusBox(52)).toBe(false);
  });
});

/** #52 once it is done, with its pull request in this state. */
function finished(state: "merged" | "abandoned" = "merged"): TaskDetail {
  const of = lateOrders([]);
  return {
    ...of,
    card: {
      ...of.card,
      state: "done",
      sinceMs: at("15:30"),
      pullRequest: { ...of.card.pullRequest!, state },
    },
    decisions: [],
    moves: [...of.moves!, { state: "done", atMs: at("15:30") }],
    messages: [
      ...of.messages,
      say("end", "Lead", "15:30", "Merged as Version 8."),
      event("gone", "15:31", "Worktree `CRT-733` removed."),
    ],
    landing: null,
    workspace: { state: "reclaimed", path: null, branch: of.workspace.branch, note: null, running: null },
  };
}

it("ends finished work with the way to what changed, under the Lead's last words", async () => {
  const changes = vi.fn();
  const off = registerActions([{ id: "factory.task.changes", title: "Changes", run: ({ arg }) => changes(arg) }]);
  const { unmount } = await open(lateOrders([]));
  expect(screen.queryByRole("button", { name: "See What Changed" })).toBeNull();
  unmount();
  await open(finished());
  const last = screen.getByRole("article", { name: "Lead, 15:30" });
  await click(within(last).getByRole("button", { name: "See What Changed" }));
  expect(changes).toHaveBeenCalledWith({ task: 52 });
  expect(screen.getAllByRole("button", { name: "See What Changed" })).toHaveLength(1);
  // Nothing of it runs any more and the project says no way to run it, so there is nothing to try.
  expect(screen.queryByRole("button", { name: "Try It Yourself" })).toBeNull();
  off();
});

describe("trying finished work", () => {
  const tryIt = () => screen.queryByRole("button", { name: "Try It Yourself" });
  const dev = { id: "npm:dev", name: "dev", url: "http://localhost:5174/", running: false };
  const browser = vi.fn();
  const address = vi.fn();
  let off: () => void;
  beforeEach(() => {
    off = registerActions([
      { id: "factory.browser.open", title: "Browser", run: ({ arg }) => browser(arg) },
      { id: "browser.openUrl", title: "Open", run: ({ arg }) => address(arg) },
    ]);
  });
  afterEach(() => {
    off();
    useWebRunConfigs.setState(useWebRunConfigs.getInitialState(), true);
  });

  it("leads to the Browser view when it is merged, where the project's app can be started", async () => {
    useWebRunConfigs.setState({ configs: [dev] });
    await open(finished());
    await click(tryIt()!);
    expect(browser).toHaveBeenCalledWith({ task: null });
    expect(address).not.toHaveBeenCalled();
  });

  it("is not offered when the work never reached the main checkout", async () => {
    useWebRunConfigs.setState({ configs: [dev] });
    await open(finished("abandoned"));
    expect(screen.getByRole("button", { name: "See What Changed" })).toBeInTheDocument();
    expect(tryIt()).toBeNull();
  });

  it("does not take the app of another task's worktree for the project's", async () => {
    useWebRunConfigs.setState({ configs: [{ ...dev, id: "factory:50:npm:dev", running: true }] });
    await open(finished());
    expect(tryIt()).toBeNull();
  });

  it("opens the app of the task's own worktree while that runs", async () => {
    useWebRunConfigs.setState({ configs: [dev] });
    const of = finished();
    await open({ ...of, workspace: { ...of.workspace, state: "ready", running: "http://localhost:5190/" } });
    await click(tryIt()!);
    expect(address).toHaveBeenCalledWith({ url: "http://localhost:5190/", focus: true });
    expect(browser).not.toHaveBeenCalled();
  });
});

it("knows a name being typed from an address", () => {
  expect(mentionAt("ask @Bui", 8)).toEqual({ from: 4, query: "bui" });
  expect(mentionAt("mail a@b", 8)).toBeNull();
  expect(mentionAt("@Tester done", 12)).toBeNull();
});

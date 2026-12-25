import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { TaskComment } from "@/platform/ipc";
import { provideNotificationService, type NotificationService } from "@/workbench/contributions";
import { draftForIda, draftForNoor, fromIda, fromNoor, lateOrders, noteOnNow, orders } from "../sample/activity";
import { sampleClient } from "../sample/client";
import { comment, draftOf } from "../sample/comments";
import { at } from "../sample/people";
import { setScene } from "../sample/scene";
import { useFactory } from "../store";
import { activityOf, boxMounted, boxPlace, useActivity } from "../task/activityState";
import { CommentCard, CommentRow, type CommentCardView } from "./CommentCard";
import { setCommentBox } from "./comments";
import { CommentThread } from "./CommentThread";
import { setNow } from "./format";

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn(async () => true) }));
vi.mock("@/workbench/messages", async (load) => ({ ...(await load<object>()), confirm }));

beforeEach(() => setNow(at("15:07")));
afterEach(() => setNow(null));

const view = (over: Partial<CommentCardView> = {}): CommentCardView => ({
  id: "pr:1:2:3",
  source: "pullRequest",
  author: "Noor Bakr",
  whenMs: at("15:00"),
  body: "Please add a case for a shop that closes after midnight.",
  replies: [],
  state: { label: "New", tone: "info" },
  ...over,
});

const card = () => screen.getByRole("article", { name: "Comment by Noor Bakr" });

describe("a comment in a frame", () => {
  it("says who wrote it, when, where, and what it is to the person", () => {
    const openRef = vi.fn();
    const openFile = vi.fn();
    render(
      <CommentCard
        view={view({
          ref: { label: "8768", open: openRef },
          file: { path: "tests/OrderServiceShould.cs", line: 101, open: openFile },
          tag: { label: "Not blocking", tone: "info" },
          thread: { status: "Active", closed: false },
          state: { label: "Waits for you", tone: "warn", note: "The Lead picked it up and asks you." },
        })}
      />,
    );
    expect(card()).toHaveAttribute("data-source", "pullRequest");
    expect(card()).toHaveTextContent("Noor Bakr15:00Not blocking");
    expect(card()).toHaveTextContent("Active");
    expect(card()).toHaveTextContent("Waits for youThe Lead picked it up and asks you.");
    fireEvent.click(screen.getByRole("button", { name: /Pull request\s*8768/ }));
    expect(openRef).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /OrderServiceShould\.cs/ }));
    expect(openFile).toHaveBeenCalledOnce();
  });

  it("offers only what can be done with it", () => {
    const reply = vi.fn();
    const { rerender } = render(<CommentCard view={view({ reply })} />);
    const names = () =>
      within(card())
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label"));
    expect(names()).toEqual(["Reply on the Pull Request"]);
    fireEvent.click(screen.getByRole("button", { name: "Reply on the Pull Request" }));
    expect(reply).toHaveBeenCalledOnce();
    const nothing = () => {};
    rerender(
      <CommentCard
        view={view({
          source: "jira",
          reply,
          sendToTeam: nothing,
          askLead: nothing,
          resolve: nothing,
          more: [{ id: "copy", label: "Copy Link", run: nothing }],
        })}
      />,
    );
    expect(names()).toEqual([
      "Reply in Jira",
      "Send to the Team",
      "Ask the Lead About This Comment",
      "Resolve",
      "More About This Comment",
    ]);
    rerender(<CommentCard view={view({ reopen: nothing })} />);
    expect(names()).toEqual(["Reopen"]);
  });

  it("lists the rest in a menu that says where the thread stands", () => {
    const run = vi.fn();
    render(
      <CommentCard
        view={view({
          more: [
            { id: "active", label: "Active", checked: true, heading: "Thread status", run },
            { id: "resolved", label: "Resolved", checked: false, run },
            { id: "delete", label: "Delete", danger: true, separatorBefore: true, run },
          ],
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More About This Comment" }));
    expect(screen.getByText("Thread status")).toBeInTheDocument();
    expect(screen.getByRole("menuitemcheckbox", { name: "Active" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(run).toHaveBeenCalledOnce();
  });

  it("shows the answers under it, and what the caller puts at its end", () => {
    render(
      <CommentCard
        view={view({
          replies: [{ id: "r", author: "Builder", role: "builder", whenMs: at("15:01"), where: "here", body: "Done." }],
        })}
      >
        <p>Your reply</p>
      </CommentCard>,
    );
    expect(card()).toHaveTextContent("Builder here, 15:01");
    expect(card()).toHaveTextContent("Done.");
    expect(screen.getByText("Your reply").closest("article")).toBe(card());
  });

  it("says where the thread stands once", () => {
    const status = { status: "Active", closed: false };
    const { rerender } = render(
      <CommentCard view={view({ thread: status, state: { label: "Active", tone: "info" } })} />,
    );
    expect(screen.getAllByText("Active")).toHaveLength(1);
    rerender(<CommentCard view={view({ thread: status, state: { label: "Waits for you", tone: "warn" } })} />);
    expect(screen.getAllByText("Active")).toHaveLength(1);
  });

  it("mentions people by their names, in the comment and in an answer", () => {
    const people = new Map([["noor.bakr", "Noor Bakr"]]);
    const replies = [{ id: "r", author: "Ida Holm", whenMs: null, body: "Yes, @noor.bakr, and @sam.okoro." }];
    for (const Comment of [CommentCard, CommentRow]) {
      const { container, unmount } = render(
        <Comment view={view({ source: "jira", body: "Ask @noor.bakr.", replies, people })} />,
      );
      expect(container).toHaveTextContent("Ask @Noor Bakr.");
      expect(container).toHaveTextContent("Yes, @Noor Bakr, and @sam.okoro.");
      unmount();
    }
  });
});

describe("a comment as a row", () => {
  const row = () => screen.getByRole("article", { name: "Comment by Noor Bakr" });
  const nothing = () => {};
  const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "More About This Comment" }));
  const items = () => [...screen.getByRole("menu").querySelectorAll("[role^=menuitem]")].map((i) => i.textContent);

  it("says who, when and where in one line, and its state as one icon", () => {
    const openRef = vi.fn();
    const openFile = vi.fn();
    render(
      <CommentRow
        view={view({
          ref: { label: "8768", tip: "Written on pull request 8768", open: openRef },
          file: { path: "tests/OrderServiceShould.cs", line: 101, open: openFile },
          state: { label: "Waits for you", tone: "warn", note: "The Lead picked it up and asks you." },
        })}
      />,
    );
    expect(within(row()).getByRole("img", { name: "Waits for you" })).toBeInTheDocument();
    expect(row()).toHaveAttribute("data-edge", "waits");
    expect(row()).toHaveTextContent("The Lead picked it up and asks you.");
    fireEvent.click(screen.getByRole("button", { name: "Pull request 8768" }));
    expect(openRef).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /OrderServiceShould\.cs:101/ }));
    expect(openFile).toHaveBeenCalledOnce();
  });

  it("has an edge for something new, and none for what is done", () => {
    const { rerender } = render(<CommentRow view={view()} />);
    expect(within(row()).getByRole("img", { name: "New" })).toBeInTheDocument();
    expect(row()).toHaveAttribute("data-edge", "new");
    rerender(<CommentRow view={view({ state: { label: "Resolved", tone: "ok" } })} />);
    expect(within(row()).getByRole("img", { name: "Resolved" })).toBeInTheDocument();
    expect(row()).not.toHaveAttribute("data-edge");
  });

  it("has two buttons, and both take the keyboard", () => {
    const onAsk = vi.fn();
    render(<CommentRow view={view({ reply: nothing })} onAsk={onAsk} />);
    const buttons = ["Reply or Ask About It", "More About This Comment"].map((name) =>
      within(row()).getByRole("button", { name }),
    );
    for (const button of buttons) {
      button.focus();
      expect(button).toHaveFocus();
      expect(button.tabIndex).toBe(0);
    }
    fireEvent.click(buttons[0]!);
    expect(onAsk).toHaveBeenCalledWith({
      place: "comment",
      of: "pr:1:2:3",
      who: "Noor Bakr",
      text: "Please add a case for a shop that closes after midnight.",
      source: "pullRequest",
    });
  });

  it("answers right here where there is no box to bring it to", () => {
    const reply = vi.fn();
    render(<CommentRow view={view({ reply })} />);
    fireEvent.click(screen.getByRole("button", { name: "Reply on the Pull Request" }));
    expect(reply).toHaveBeenCalledOnce();
  });

  it("holds everything else in its menu, and gives the keyboard back", () => {
    const resolve = vi.fn();
    render(
      <CommentRow
        view={view({
          sendToTeam: nothing,
          askLead: nothing,
          resolve,
          more: [
            { id: "active", label: "Active", checked: true, heading: "Thread status", run: nothing },
            { id: "copyLink", label: "Copy Link", run: nothing },
          ],
        })}
        onAsk={nothing}
      />,
    );
    const more = screen.getByRole("button", { name: "More About This Comment" });
    more.focus();
    openMenu();
    expect(items()).toEqual(["Send to the Team", "Resolve", "Active", "Copy Link", "Copy Text"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Resolve" }));
    expect(resolve).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(more).toHaveFocus();
  });

  it("asks about what somebody answered under the person's own words", () => {
    const onAsk = vi.fn();
    const own = view({ author: "You", body: "Is this right?" });
    const { rerender } = render(<CommentRow view={own} onAsk={onAsk} />);
    expect(screen.queryByRole("button", { name: "Reply or Ask About It" })).toBeNull();
    const replies = [{ id: "r", author: "Noor Bakr", whenMs: at("15:01"), body: "Not quite." }];
    rerender(<CommentRow view={{ ...own, replies }} onAsk={onAsk} />);
    fireEvent.click(screen.getByRole("button", { name: "Reply or Ask About It" }));
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ who: "Noor Bakr", text: "Not quite." }));
  });
});

describe("what the person does with a comment of a task", () => {
  const notify = vi.fn<NotificationService["notify"]>();
  const fresh = useFactory.getInitialState();
  let send: MockInstance<typeof sampleClient.act>;

  beforeEach(() => {
    notify.mockReset();
    confirm.mockClear();
    provideNotificationService({ notify } as never);
    useActivity.setState(useActivity.getInitialState(), true);
    send = vi.spyOn(sampleClient, "act");
  });
  afterEach(() => {
    setCommentBox(52, null);
    setScene(null);
    useFactory.setState(fresh, true);
    vi.restoreAllMocks();
  });

  function Comments() {
    const detail = useFactory((s) => s.details.get(52));
    return detail?.comments?.map((c) => <CommentThread key={c.id} detail={detail} comment={c} />);
  }

  function open(...comments: TaskComment[]) {
    const detail = lateOrders(comments);
    const factory = orders([detail]);
    setScene({ factory, tasks: { 52: detail } });
    useFactory.setState({ ...fresh, factory, openTask: 52, details: new Map([[52, detail]]) }, true);
    render(<Comments />);
  }

  /** Does `what` and waits until the sample has answered. */
  const settle = (what: () => unknown) =>
    act(async () => {
      what();
      await new Promise((done) => setTimeout(done));
    });
  const row = (who: string) => screen.getByRole("article", { name: `Comment by ${who}` });
  const press = (name: string, who: string) =>
    settle(() => fireEvent.click(within(row(who)).getByRole("button", { name })));
  const choose = async (name: string, who: string, menu = "More About This Comment") => {
    await press(menu, who);
    await settle(() => fireEvent.click(screen.getByRole("menuitem", { name })));
  };
  const field = (who: string) => within(row(who)).getByRole("textbox");
  const write = async (who: string, value: string) => {
    fireEvent.change(field(who), { target: { value } });
    await settle(() => fireEvent.submit(field(who).closest("form")!));
  };
  const isShownAs = (who: string, state: string) =>
    expect(within(row(who)).getByRole("img", { name: state })).toBeInTheDocument();
  const sent = () => send.mock.calls.map(([action]) => action);
  /** Presses Undo in the notice that says `title`. */
  const undo = (title: string) => {
    const notice = notify.mock.calls.map(([n]) => n).find((n) => n.title === title);
    return settle(() => notice!.actions![0]!.run());
  };

  it("brings it to the box below, for where it was written", async () => {
    open(fromIda);
    await press("Reply or Ask About It", "Ida Holm");
    expect(activityOf(52)).toMatchObject({
      attached: { place: "comment", of: fromIda.id, who: "Ida Holm", text: fromIda.text, source: "jira" },
      to: "jira",
    });
    expect(sent()).toEqual([]);
  });

  it("posts what the team drafted, only when asked", async () => {
    open({ ...fromIda, ...draftForIda });
    isShownAs("Ida Holm", "Reply waits for you");
    expect(row("Ida Holm")).toHaveTextContent("not posted yet");
    await press("Post in CRT-733", "Ida Holm");
    expect(sent()).toEqual([{ type: "commentPost", task: 52, comment: fromIda.id, resolve: false }]);
    expect(row("Ida Holm")).toHaveTextContent("Yes, the message will say when the shop opens again.");
    expect(row("Ida Holm")).not.toHaveTextContent("not posted yet");
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Posted in Jira as you." }));
  });

  it("posts a reply and resolves its thread", async () => {
    open({ ...fromNoor, ...draftForNoor });
    await choose("Post and Resolve", "Noor Bakr", "More for This Reply");
    expect(sent()).toEqual([{ type: "commentPost", task: 52, comment: fromNoor.id, resolve: true }]);
    isShownAs("Noor Bakr", "Resolved");
  });

  it("keeps the words of a post that failed, and says why", () => {
    open({ ...fromIda, ...draftForIda, draft: draftOf("At 22:00 sharp.", { failed: "Jira did not answer." }) });
    expect(within(row("Ida Holm")).getByRole("alert")).toHaveTextContent("It was not posted: Jira did not answer.");
    expect(row("Ida Holm")).toHaveTextContent("At 22:00 sharp.");
    expect(within(row("Ida Holm")).getByRole("button", { name: "Post in CRT-733" })).toBeEnabled();
  });

  it("puts what the Lead drafted into the box below, with the comment it answers", async () => {
    const gone = boxMounted(52);
    const words = "Agreed. The Tester is adding a case for a shop that closes at 01:00.";
    open({ ...fromNoor, ...draftForNoor });
    await press("Edit First", "Noor Bakr");
    await press("Edit First", "Noor Bakr");
    expect(useFactory.getState().drafts[boxPlace(52)]).toBe(words);
    expect(activityOf(52)).toMatchObject({
      attached: { place: "comment", of: fromNoor.id, who: "Noor Bakr", text: fromNoor.text, source: "pullRequest" },
      to: "pullRequest",
    });
    expect(useActivity.getState().focus?.task).toBe(52);
    expect(within(row("Noor Bakr")).queryByRole("textbox")).toBeNull();
    // The draft stands until the new words are posted.
    expect(row("Noor Bakr")).toHaveTextContent("not posted yet");
    expect(sent()).toEqual([]);
    gone();
  });

  it("writes to Jira from the box for a comment there, before what is in it already", async () => {
    const gone = boxMounted(52);
    open({ ...fromIda, ...draftForIda, draft: draftOf("At 22:00 sharp.", { by: "Lead", role: "lead" }) });
    useFactory.setState({ drafts: { [boxPlace(52)]: "Thanks, Ida." } });
    await press("Edit First", "Ida Holm");
    expect(useFactory.getState().drafts[boxPlace(52)]).toBe("At 22:00 sharp.\n\nThanks, Ida.");
    expect(activityOf(52)).toMatchObject({ attached: { of: fromIda.id, source: "jira" }, to: "jira" });
    gone();
  });

  it("changes what the Lead drafted under the comment where there is no box, as in a review", async () => {
    open({ ...fromNoor, ...draftForNoor });
    await press("Edit First", "Noor Bakr");
    expect(field("Noor Bakr")).toHaveValue("Agreed. The Tester is adding a case for a shop that closes at 01:00.");
    expect(activityOf(52).attached ?? null).toBeNull();
  });

  it("changes the person's own waiting reply under the comment", async () => {
    const gone = boxMounted(52);
    open({ ...fromIda, ...draftForIda });
    await press("Edit First", "Ida Holm");
    expect(field("Ida Holm")).toHaveFocus();
    expect(field("Ida Holm")).toHaveValue("Yes, the message will say when the shop opens again.");
    await write("Ida Holm", "We decide that today.");
    expect(sent()).toEqual([{ type: "commentReply", task: 52, comment: fromIda.id, text: "We decide that today." }]);
    expect(row("Ida Holm")).toHaveTextContent("We decide that today.");
    expect(row("Ida Holm")).toHaveTextContent("not posted yet");
    gone();
  });

  it("keeps a change of the person's own comment until it is saved", async () => {
    const own = { ...fromIda, author: "You", own: true, text: "At 22:00 sharp." };
    open(own);
    const edit = () => act(() => setCommentBox(52, { comment: own.id, mode: "edit", reply: null }));
    edit();
    expect(field("You")).toHaveValue("At 22:00 sharp.");
    fireEvent.change(field("You"), { target: { value: "At 22:00, and" } });
    fireEvent.keyDown(field("You"), { key: "Escape" });
    expect(within(row("You")).queryByRole("textbox")).toBeNull();
    edit();
    expect(field("You")).toHaveValue("At 22:00, and");
    await write("You", "At 22:00, and not later.");
    expect(sent()).toContainEqual(expect.objectContaining({ type: "commentEdit", text: "At 22:00, and not later." }));
    expect(useFactory.getState().drafts).toEqual({});
  });

  it("discards a drafted reply, and Undo brings its words back", async () => {
    open({ ...fromIda, ...draftForIda });
    await choose("Discard", "Ida Holm", "More for This Reply");
    expect(sent()).toEqual([{ type: "commentDiscard", task: 52, comment: fromIda.id }]);
    isShownAs("Ida Holm", "Waits for you");
    await undo("The reply is discarded.");
    expect(field("Ida Holm")).toHaveValue("Yes, the message will say when the shop opens again.");
  });

  it("goes to the team with a note", async () => {
    open(fromNoor);
    await choose("Send to the Team", "Noor Bakr");
    await write("Noor Bakr", "01:00 is enough");
    expect(sent()).toEqual([{ type: "commentSend", task: 52, comment: fromNoor.id, note: "01:00 is enough" }]);
    isShownAs("Noor Bakr", "Being worked on");
    expect(row("Noor Bakr")).toHaveTextContent("Your note: 01:00 is enough");
  });

  it("is resolved, and opened again by Undo or from its menu", async () => {
    const thread = (status: string) => ({ type: "commentThread", task: 52, comment: fromNoor.id, status });
    open(fromNoor);
    await choose("Resolve", "Noor Bakr");
    isShownAs("Noor Bakr", "Resolved");
    await undo("Resolved on the pull request.");
    expect(sent()).toEqual([thread("resolved"), thread("active")]);
    await choose("Resolve", "Noor Bakr");
    await choose("Reopen", "Noor Bakr");
    expect(sent().at(-1)).toEqual(thread("active"));
  });

  it("is liked", async () => {
    open(fromNoor);
    await choose("Like", "Noor Bakr");
    expect(sent()).toEqual([{ type: "commentLike", task: 52, comment: fromNoor.id, liked: true }]);
  });

  it("of the team's Reviewer gets its answer at once: nothing of it leaves the machine", async () => {
    open(noteOnNow);
    await choose("Reply to the Reviewer", "Reviewer");
    await write("Reviewer", "Keep it.");
    expect(sent()).toEqual([{ type: "commentReply", task: 52, comment: noteOnNow.id, text: "Keep it." }]);
    expect(row("Reviewer")).toHaveTextContent("Keep it.");
    expect(row("Reviewer")).not.toHaveTextContent("not posted yet");
  });

  describe("that is their own", () => {
    const own = comment("jira:90300", "jira", "You", at("15:03"), "Thanks, Ida.", { own: true, state: "posted" });

    it("is changed where it was posted", async () => {
      open(own);
      await choose("Edit", "You");
      expect(field("You")).toHaveValue("Thanks, Ida.");
      await write("You", "Thank you, Ida.");
      expect(sent()).toEqual([
        { type: "commentEdit", task: 52, comment: own.id, reply: null, text: "Thank you, Ida." },
      ]);
      expect(row("You")).toHaveTextContent("Thank you, Ida.");
    });

    it("is deleted only when they are sure", async () => {
      open(own);
      confirm.mockResolvedValueOnce(false);
      await choose("Delete", "You");
      expect(confirm).toHaveBeenCalledOnce();
      expect(sent()).toEqual([]);
      await choose("Delete", "You");
      expect(sent()).toEqual([{ type: "commentDelete", task: 52, comment: own.id, reply: null }]);
      expect(screen.queryByRole("article", { name: "Comment by You" })).toBeNull();
    });

    it("is changed and deleted also as a reply", async () => {
      const reply = { id: "jira:90301", author: "You", role: null, atMs: at("15:04"), text: "At 22:00.", own: true };
      open({ ...fromIda, state: "answered", decision: null, doing: null, replies: [reply] });
      await choose("Edit Your Reply", "Ida Holm");
      await write("Ida Holm", "At 22:00 sharp.");
      await choose("Delete Your Reply", "Ida Holm");
      expect(sent()).toEqual([
        { type: "commentEdit", task: 52, comment: fromIda.id, reply: reply.id, text: "At 22:00 sharp." },
        { type: "commentDelete", task: 52, comment: fromIda.id, reply: reply.id },
      ]);
      expect(row("Ida Holm")).not.toHaveTextContent("At 22:00");
    });
  });
});

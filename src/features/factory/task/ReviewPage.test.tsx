import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, TaskDetail } from "@/platform/ipc";
import { onComment } from "../sample/comments";
import { draftedReview, followed, REVIEW, reviewed, sentReview } from "../sample/review";
import { tableForTwo } from "../sample/table";
import type { CommentCardView } from "../shared/CommentCard";
import { useFactory } from "../store";
import { ReviewPage } from "./ReviewPage";

const world = vi.hoisted(() => ({ run: vi.fn(async () => true), act: vi.fn(), notify: vi.fn(), improve: vi.fn() }));
vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));
vi.mock("../client", () => ({
  factoryClient: () => ({
    act: world.act,
    snapshot: async () => useFactory.getState().factory,
    task: async (id: number) => useFactory.getState().details.get(id),
  }),
}));
vi.mock("../shared/improve", async (load) => ({ ...(await load<object>()), improve: world.improve }));
// The card has its own tests; here it is what the page gives it.
vi.mock("../shared/CommentCard", async (load) => ({
  ...(await load<object>()),
  CommentCard: ({ view, children }: { view: CommentCardView; children?: ReactNode }) => (
    <article aria-label={view.body}>
      <span>{view.state.label}</span>
      {view.reply && <button onClick={view.reply}>Reply</button>}
      {view.resolve && <button onClick={view.resolve}>Resolve</button>}
      {children}
    </article>
  ),
}));

const put = (detail: TaskDetail) => useFactory.setState({ details: new Map([[REVIEW, detail]]) });

function Shown() {
  const detail = useFactory((s) => s.details.get(REVIEW));
  return detail ? <ReviewPage detail={detail} /> : null;
}

const show = (detail: TaskDetail) => {
  put(detail);
  return render(<Shown />);
};
const asked = () => world.act.mock.calls.map(([a]) => a as FactoryAction);

beforeEach(() => {
  vi.clearAllMocks();
  useFactory.setState({ ...useFactory.getInitialState(), factory: tableForTwo() }, true);
  world.act.mockImplementation(async (action: FactoryAction) => {
    const detail = useFactory.getState().details.get(REVIEW)!;
    // As the sample does it: a comment is changed, and the review's threads follow.
    const tasks = { [REVIEW]: detail };
    const commented = onComment(tasks, action);
    const next = commented ? followed(tasks[REVIEW]!) : reviewed(detail, action);
    if (next) put(next);
    return { revision: 1, task: REVIEW, message: null, made: commented?.made ?? null, next: null, repeated: false };
  });
});

describe("before it is sent", () => {
  const boxes = () => screen.getAllByRole<HTMLInputElement>("checkbox");

  it("shows the drafts, with the question left out", () => {
    show(draftedReview());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Show allergens on the menu");
    expect(boxes().map((b) => b.checked)).toEqual([true, true, true, false]);
    expect(screen.getByText("4 drafted, 3 to send")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send 3 Comments" })).toBeEnabled();
    expect(screen.getByText("Posts to pull request 8790 in Azure DevOps, as you")).toBeInTheDocument();
  });

  it("opens its ticket on the ticket's own page", () => {
    show(draftedReview());
    fireEvent.click(screen.getAllByRole("button", { name: /^CRT-752/ })[0]!);
    expect(world.run).toHaveBeenCalledWith("factory.ticket.open", "CRT-752");
  });

  it("sends only what is kept, and nothing before", async () => {
    show(draftedReview());
    fireEvent.click(boxes()[1]!);
    fireEvent.click(await screen.findByRole("button", { name: "Send 2 Comments" }));
    expect(await screen.findByText(/^Sent to Azure DevOps at/)).toBeInTheDocument();
    expect(asked().map((a) => a.type)).toEqual(["editFinding", "sendReview"]);
    // What went out is a thread now; the list keeps the rest.
    expect(screen.getByText("2 sent, 2 kept back")).toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("has a box as high as the words in it", () => {
    // Three lines of 20 px where one fits.
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(60);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(20);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
    show(draftedReview());
    fireEvent.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    expect(screen.getByRole("textbox", { name: "Comment" }).style.height).toBe("60px");
    vi.restoreAllMocks();
  });

  it("changes the words in place, and Escape keeps what is not saved", async () => {
    show(draftedReview());
    const change = () => screen.getAllByRole("button", { name: "Change" })[0]!;
    fireEvent.click(change());
    const field = screen.getByRole("textbox", { name: "Comment" });
    fireEvent.change(field, { target: { value: "Return an empty list." } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(world.act).not.toHaveBeenCalled();
    const finish = screen.getByRole("button", { name: "Finish Your Change" });
    expect(finish).toHaveFocus();
    fireEvent.click(finish);
    expect(screen.getByRole("textbox", { name: "Comment" })).toHaveValue("Return an empty list.");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Changed by you")).toBeInTheDocument();
    expect(asked()).toEqual([
      {
        type: "editFinding",
        task: REVIEW,
        finding: "f1",
        change: { keep: null, text: "Return an empty list.", tag: null },
      },
    ]);
  });

  it("takes a comment of the person's own", async () => {
    show(draftedReview());
    fireEvent.click(screen.getByRole("button", { name: "Write a Comment" }));
    fireEvent.change(screen.getByRole("textbox", { name: "File and line" }), { target: { value: "src/Menu.cs:9" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Your comment" }), { target: { value: "Why twice?" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "Send 4 Comments" })).toBeInTheDocument();
    expect(asked()[0]).toMatchObject({ finding: { path: "src/Menu.cs", line: 8, text: "Why twice?" } });
  });

  const write = (text: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Write a Comment" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Your comment" }), { target: { value: text } });
  };

  it("sends the comment that is being written and a change that is not saved", async () => {
    show(draftedReview());
    write("Why twice?");
    fireEvent.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), { target: { value: "Return an empty list." } });
    // The button and the line beside it say so before it is pressed.
    expect(screen.getByText("Sends the comment you are writing too")).toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Send 4 Comments" });
    send.focus();
    fireEvent.click(send);
    fireEvent.click(send);
    const line = await screen.findByText(/^Sent to Azure DevOps at/);
    expect(asked().map((a) => a.type)).toEqual(["addFinding", "editFinding", "sendReview"]);
    expect(screen.getByRole("article", { name: "Why twice?" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Return an empty list." })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your comment" })).toBeNull();
    await waitFor(() => expect(line).toHaveFocus());
  });

  it("sends nothing when what is being written can't be saved", async () => {
    show(draftedReview());
    write("Why twice?");
    world.act.mockRejectedValueOnce(new Error("No network"));
    fireEvent.click(screen.getByRole("button", { name: "Send 4 Comments" }));
    await waitFor(() => expect(world.notify).toHaveBeenCalled());
    expect(asked().map((a) => a.type)).toEqual(["addFinding"]);
    expect(screen.getByRole("textbox", { name: "Your comment" })).toHaveValue("Why twice?");
  });

  it("keeps the comment being written while the page is away", () => {
    const page = show(draftedReview());
    write("Why twice?");
    page.unmount();
    render(<Shown />);
    expect(screen.getByRole("textbox", { name: "Your comment" })).toHaveValue("Why twice?");
  });

  it("leaves the own comment with Escape from each of its fields", async () => {
    show(draftedReview());
    for (const name of ["File and line", "Your comment"]) {
      write("");
      fireEvent.keyDown(screen.getByRole("textbox", { name }), { key: "Escape" });
      expect(screen.queryByRole("textbox", { name })).toBeNull();
      expect(screen.getByRole("button", { name: "Write a Comment" })).toHaveFocus();
    }
  });

  it("keeps the own comment and its place through Escape and Cancel", () => {
    show(draftedReview());
    fireEvent.click(screen.getByRole("button", { name: "Write a Comment" }));
    const place = () => screen.getByRole("textbox", { name: "File and line" });
    const words = () => screen.getByRole("textbox", { name: "Your comment" });
    fireEvent.change(place(), { target: { value: "src/Menu.cs:9" } });
    fireEvent.change(words(), { target: { value: "Why twice?" } });
    fireEvent.keyDown(words(), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Finish Your Comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Finish Your Comment" }));
    expect(place()).toHaveValue("src/Menu.cs:9");
    expect(words()).toHaveValue("Why twice?");
  });

  it("takes the keyboard back from the page once a change is saved", async () => {
    show(draftedReview());
    const change = () => screen.getAllByRole("button", { name: "Change" })[0]!;
    fireEvent.click(change());
    const field = screen.getByRole("textbox", { name: "Comment" });
    fireEvent.change(field, { target: { value: "Return an empty list." } });
    // The task's tab gives it to the page when what had it goes away.
    document.querySelector<HTMLElement>("[data-task-scroll]")!.focus();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(field).not.toBeInTheDocument());
    expect(change()).toHaveFocus();
  });

  it("says why a comment matters while it is changed", () => {
    show(draftedReview());
    expect(screen.queryByText("Why it matters")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Change" })[0]!);
    expect(screen.getByText("Why it matters")).toBeInTheDocument();
  });

  it("has a part the task's tab gives the keyboard", () => {
    show(draftedReview());
    const page = document.querySelector<HTMLElement>("[data-task-scroll]")!;
    page.focus();
    expect(page).toHaveFocus();
    expect(page).toHaveTextContent("Comments from the pre-review");
  });

  it("asks again before a must fix goes out with an approval", async () => {
    const detail = draftedReview();
    show({ ...detail, review: { ...detail.review!, vote: "approve" } });
    expect(screen.getByText("A must fix is among them. Approve anyway?")).toBeInTheDocument();
    fireEvent.click(boxes()[0]!);
    await waitFor(() => expect(screen.queryByText(/Approve anyway/)).toBeNull());
  });

  it("says why it could not be read, and tries again", () => {
    const detail = draftedReview();
    show({ ...detail, review: { ...detail.review!, commit: null, findings: [], problem: "No network" } });
    expect(screen.getByRole("alert")).toHaveTextContent("The pull request could not be read. No network");
    expect(screen.getByRole("button", { name: "Send Vote" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(asked()).toEqual([{ type: "readReviewAgain", task: REVIEW }]);
  });
});

describe("after it was sent", () => {
  it("keeps only what was held back, and lists the threads", () => {
    show(sentReview());
    expect(screen.getByText("3 sent, 1 kept back")).toBeInTheDocument();
    expect(screen.getByText("4 comments, 3 of yours open")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-finding]")).toHaveLength(1);
    expect(screen.getByText("Replied to you")).toBeInTheDocument();
    expect(screen.getAllByText("Waits for the author")).toHaveLength(2);
  });

  it("is ready to merge once its threads are resolved", async () => {
    show(sentReview());
    const merge = () => screen.getByRole("region", { name: "To merge" });
    expect(within(merge()).getByRole("status")).toHaveTextContent("3 comments open");
    // Three of the person's own, then the other reviewer's.
    for (const left of ["2 comments open", "1 comment open", "1 comment open", "Ready"]) {
      fireEvent.click(screen.getAllByRole("button", { name: "Resolve" })[0]!);
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      await waitFor(() => expect(within(merge()).getByRole("status")).toHaveTextContent(left));
    }
    expect(asked()).toHaveLength(4);
  });

  const answer = (text: string) => {
    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[0]!);
    const field = screen.getByRole("textbox", { name: "Reply to Noor" });
    fireEvent.change(field, { target: { value: text } });
    return field;
  };

  it("keeps a reply that was not taken", async () => {
    show(sentReview());
    const field = answer("Thanks");
    world.act.mockRejectedValueOnce(new Error("No network"));
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(world.act).toHaveBeenCalledTimes(1));
    expect(field).toHaveValue("Thanks");
  });

  it("holds a reply as a draft until the person posts it, and can resolve the thread with it", async () => {
    show(sentReview());
    const merge = () => within(screen.getByRole("region", { name: "To merge" })).getByRole("status");
    fireEvent.keyDown(answer("Thanks"), { key: "Enter" });
    const waits = await screen.findByRole("region", { name: "Not posted yet" });
    expect(waits).toHaveTextContent("Your reply");
    expect(waits).toHaveTextContent("Thanks");
    // Nobody of the team reads what the person writes on somebody else's pull request.
    expect(waits).not.toHaveTextContent("The Lead");
    expect(asked()).toEqual([{ type: "commentReply", task: REVIEW, comment: "pr:8790:311:1", text: "Thanks" }]);
    expect(merge()).toHaveTextContent("3 comments open");
    fireEvent.click(within(waits).getByRole("button", { name: "More for This Reply" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Post and Resolve" }));
    await waitFor(() => expect(merge()).toHaveTextContent("2 comments open"));
    expect(asked().at(-1)).toEqual({ type: "commentPost", task: REVIEW, comment: "pr:8790:311:1", resolve: true });
    expect(screen.queryByRole("region", { name: "Not posted yet" })).toBeNull();
    expect(world.notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Posted on the pull request as you, and the thread is resolved." }),
    );
  });
});

describe("a comment that is deleted", () => {
  it("hands the keyboard to the one that takes its place", async () => {
    show(sentReview());
    const thread = (id: number) => document.querySelector<HTMLElement>(`[data-thread="pr:8790:${id}:1"]`)!;
    within(thread(312)).getByRole("button", { name: "Resolve" }).focus();
    const detail = useFactory.getState().details.get(REVIEW)!;
    act(() => put(followed({ ...detail, comments: detail.comments!.filter((c) => c.id !== "pr:8790:312:1") })));
    expect(thread(312)).toBeNull();
    expect(thread(313)).toHaveFocus();
  });
});

describe("the page of a review", () => {
  it("opens the pull request from its menu, and says a task in a problem by its name", async () => {
    const detail = draftedReview();
    const factory = tableForTwo();
    const cards = factory.cards.map((c) => (c.id === 52 ? { ...c, ticket: "CRT-733" } : c));
    useFactory.setState({ factory: { ...factory, cards } });
    show({ ...detail, review: { ...detail.review!, problem: "The work of #52 is in the way" } });
    expect(screen.getByRole("alert")).toHaveTextContent("The work of CRT-733 is in the way");
    fireEvent.click(screen.getByRole("button", { name: "More About This Pull Request" }));
    expect(await screen.findByRole("menuitem", { name: "Open on the Pull Request" })).toBeInTheDocument();
  });
});

describe("the box", () => {
  const box = () => screen.getByRole("textbox", { name: /Ask the Reviewer|Comment on pull request/ });

  it("asks the Reviewer, and posts nothing", async () => {
    show(draftedReview());
    fireEvent.change(box(), { target: { value: "Is the enum worth it?" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(box()).toHaveValue(""));
    expect(box()).toHaveFocus();
    expect(asked()).toEqual([
      { type: "post", task: REVIEW, text: "@Reviewer Is the enum worth it?", replyTo: null, proof: [], pin: null },
    ]);
  });

  it("writes on the pull request when it is sent there", async () => {
    show(sentReview());
    fireEvent.click(screen.getByRole("button", { name: "Where this comment goes" }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: /Pull Request 8790/ }));
    fireEvent.change(box(), { target: { value: "Looks good" } });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(world.act).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(box()).toHaveValue(""));
    // It is the person's own word on the pull request: written and posted in one go.
    expect(asked()).toEqual([
      { type: "commentWrite", task: REVIEW, source: "pullRequest", text: "Looks good" },
      { type: "commentPost", task: REVIEW, comment: expect.stringMatching(/^new:/), resolve: false },
    ]);
    expect(await screen.findByText("5 comments, 4 of yours open")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Looks good" })).toHaveTextContent("Waits for the author");
  });

  it("brings what was sent into view", async () => {
    const shown: (string | undefined)[] = [];
    const scroll = vi.fn(function (this: HTMLElement) {
      shown.push(this.dataset.thread ?? this.dataset.said);
    });
    Object.assign(HTMLElement.prototype, { scrollIntoView: scroll });
    try {
      show(sentReview());
      const say = (text: string) => {
        fireEvent.change(box(), { target: { value: text } });
        fireEvent.keyDown(box(), { key: "Enter" });
      };
      // What a person writes to the Reviewer is a message of the task.
      const take = world.act.getMockImplementation()!;
      world.act.mockImplementationOnce(async (action: FactoryAction) => {
        const detail = useFactory.getState().details.get(REVIEW)!;
        const text = action.type === "post" ? action.text : "";
        put({ ...detail, messages: [...detail.messages, { ...detail.messages[2]!, id: "mine", author: "You", text }] });
        return take({ type: "readReviewAgain", task: REVIEW });
      });
      say("Is the enum worth it?");
      await waitFor(() => expect(shown).toEqual(["mine"]));
      expect(document.querySelector("[data-said=mine]")).toHaveTextContent("Is the enum worth it?");
      expect(document.querySelector("[data-said=mine]")).not.toHaveTextContent("@Reviewer");
      fireEvent.click(screen.getByRole("button", { name: "Where this comment goes" }));
      fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: /Pull Request 8790/ }));
      // Files go only to the Reviewer.
      expect(screen.getByRole("button", { name: "Add Files" })).toBeDisabled();
      say("Looks good");
      await waitFor(() => expect(shown).toEqual(["mine", expect.stringMatching(/^pr:8790:/)]));
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    }
  });

  it("improves the words, and gives the person's own back", async () => {
    world.improve.mockResolvedValueOnce("Is the enum worth it?");
    show(draftedReview());
    const improve = () => screen.getByRole("button", { name: "Improve With Claude" });
    expect(improve()).toBeDisabled();
    fireEvent.change(box(), { target: { value: "enum worth it??" } });
    fireEvent.click(improve());
    await waitFor(() => expect(box()).toHaveValue("Is the enum worth it?"));
    expect(world.act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Undo Improve" }));
    expect(box()).toHaveValue("enum worth it??");
  });

  it("keeps what could not be posted as a draft that says why", async () => {
    show(sentReview());
    fireEvent.click(screen.getByRole("button", { name: "Where this comment goes" }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: /Pull Request 8790/ }));
    fireEvent.change(box(), { target: { value: "Looks good" } });
    world.act.mockImplementationOnce(world.act.getMockImplementation()!);
    world.act.mockRejectedValueOnce(new Error("No network"));
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(world.act).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(box()).toHaveValue(""));
    expect(await screen.findByRole("button", { name: "Post on the Pull Request" })).toBeEnabled();
    expect(screen.getByText("4 comments, 3 of yours open")).toBeInTheDocument();
  });
});

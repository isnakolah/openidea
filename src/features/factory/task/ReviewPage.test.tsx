import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, TaskDetail } from "@/platform/ipc";
import { onComment } from "../sample/comments";
import { draftedReview, followed, REVIEW, reviewed, sentReview } from "../sample/review";
import { tableForTwo } from "../sample/table";
import type { CommentCardView } from "../shared/CommentCard";
import { useFactory } from "../store";
import { ReviewPage } from "./ReviewPage";

const world = vi.hoisted(() => ({ run: vi.fn(async () => true), act: vi.fn(), notify: vi.fn() }));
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
// The card has its own tests; here it is what the page gives it.
vi.mock("../shared/CommentCard", () => ({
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

  it("changes the words in place, and Escape leaves them", async () => {
    show(draftedReview());
    const change = () => screen.getAllByRole("button", { name: "Change" })[0]!;
    fireEvent.click(change());
    const field = screen.getByRole("textbox", { name: "Comment" });
    fireEvent.change(field, { target: { value: "Return an empty list." } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(world.act).not.toHaveBeenCalled();
    fireEvent.click(change());
    fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), { target: { value: "Return an empty list." } });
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
    for (const left of ["2 comments open", "1 comment open", "Ready"]) {
      fireEvent.click(screen.getAllByRole("button", { name: "Resolve" })[0]!);
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      await waitFor(() => expect(within(merge()).getByRole("status")).toHaveTextContent(left));
    }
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
    fireEvent.click(within(waits).getByRole("button", { name: "Post and Resolve" }));
    await waitFor(() => expect(merge()).toHaveTextContent("2 comments open"));
    expect(asked().at(-1)).toEqual({ type: "commentPost", task: REVIEW, comment: "pr:8790:311:1", resolve: true });
    expect(screen.queryByRole("region", { name: "Not posted yet" })).toBeNull();
    expect(world.notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Posted on the pull request as you, and the thread is resolved." }),
    );
  });
});

describe("the box", () => {
  const box = () => screen.getByRole("textbox", { name: /Ask the Reviewer|Comment on pull request/ });

  it("asks the Reviewer, and posts nothing", async () => {
    show(draftedReview());
    fireEvent.change(box(), { target: { value: "Is the enum worth it?" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(box()).toHaveValue(""));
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

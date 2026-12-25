import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { registerActions } from "@/platform/actions";
import type { JiraComment, Mirror, TaskDetail } from "@/platform/ipc";
import { CLEARER, fromIda, fromNoor, lateOrders, orders, OWN_WORDS } from "../sample/activity";
import { sampleClient } from "../sample/client";
import { draftOf } from "../sample/comments";
import { at } from "../sample/people";
import { setScene, type Scene } from "../sample/scene";
import { lateTicketAt } from "../sample/story";
import { setNow } from "../shared/format";
import { setDraft, useFactory } from "../store";
import { Activity } from "./Activity";
import { Chat, mentionAt } from "./ActivityBox";
import { attach, boxPlace, focusBox, rewrite, setActivity, useActivity, type Attached } from "./activityState";
import { useStanding } from "./exchange";
import type { PageOf } from "./pageOf";

const world = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("@/editor/lineTokens", () => ({ previewColors: async () => null }));
vi.mock("./jiraHistory", async (load) => ({
  ...(await load<object>()),
  useJiraHistory: () => [],
  useJiraHistoryState: () => "read",
}));
vi.mock("@/workbench/contributions", async (load) => ({
  ...(await load<object>()),
  notifications: () => ({ notify: world.notify }),
}));

const fresh = useFactory.getInitialState();
let send: MockInstance<typeof sampleClient.act>;

beforeEach(() => {
  vi.clearAllMocks();
  setNow(at("15:07"));
  useActivity.setState(useActivity.getInitialState(), true);
  useStanding.setState({ pages: {} });
  send = vi.spyOn(sampleClient, "act");
});
afterEach(() => {
  setNow(null);
  setScene(null);
  vi.restoreAllMocks();
});

function Page({ page, rows = false }: { page: PageOf | null; rows?: boolean }) {
  const detail = useFactory((s) => s.details.get(52));
  const shown = page ?? (detail && { kind: "task" as const, detail });
  return (
    <div data-factory-task={52}>
      <div data-task-scroll="" data-testid="page" tabIndex={-1}>
        {shown && rows && <Activity page={shown} />}
      </div>
      {shown && <Chat page={shown} />}
    </div>
  );
}

const settle = (what: () => void) =>
  act(async () => {
    what();
    await new Promise((done) => setTimeout(done));
  });

async function open(
  detail: TaskDetail = lateOrders(),
  over: Partial<Scene> = {},
  page: PageOf | null = null,
  rows = false,
) {
  const factory = orders([detail]);
  setScene({ factory, tasks: { 52: detail }, ...over });
  useFactory.setState({ ...fresh, factory, openTask: 52, details: new Map([[52, detail]]) }, true);
  const drawn = render(<Page page={page} rows={rows} />);
  await settle(() => {});
  return drawn;
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^(Write to the team|Comment)/ });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const pill = (name: string) =>
  within(screen.getByRole("group", { name: "Where this comment goes" })).getByRole("button", { name });
const chat = () => screen.getByRole("log", { name: "Your message and its answer" });
const type = (value: string) =>
  act(() => void fireEvent.change(box(), { target: { value, selectionStart: value.length } }));
const key = (name: string) => settle(() => void fireEvent.keyDown(box(), { key: name }));
const click = (el: HTMLElement) => settle(() => void fireEvent.click(el));
const sent = () => send.mock.calls.map(([action]) => action.type);

const ida: Attached = { place: "comment", of: fromIda.id, who: "Ida Holm", text: fromIda.text, source: "jira" };
const builder: Attached = {
  place: "comment",
  of: "a8",
  who: "Builder",
  text: "It compared with `>`, so 22:00 exactly got through.",
  source: null,
};

/** A question about Ida Holm's comment that waits, and the reply the Lead drafted for it. */
function withDraft(): TaskDetail {
  const asked = { label: "#52", task: 52, ticket: "CRT-733", file: null, place: "comment", of: fromIda.id } as const;
  const detail = lateOrders([
    fromNoor,
    { ...fromIda, draft: draftOf("Yes, from the next version.", { by: "Lead", role: "lead", atMs: at("15:08") }) },
  ]);
  const question = {
    ...detail.messages[0]!,
    id: "q1",
    text: "Can we?",
    atMs: at("15:07"),
    about: { ...asked, quote: { label: "Ida Holm", text: fromIda.text, task: 52 } },
    deliveries: [
      { id: "d1", to: "Lead", member: "Lead", state: "pickedUp", atMs: 0, reason: null, answer: null, attempts: 1 },
    ],
  } satisfies TaskDetail["messages"][number];
  return { ...detail, messages: [...detail.messages, question] };
}

describe("where the words go", () => {
  it("offers what there is, the team first", async () => {
    await open();
    expect(pill("Team")).toHaveAttribute("aria-pressed", "true");
    expect(box()).toHaveAttribute("placeholder", "Write to the team about CRT-733, or @ someone");
    expect(screen.getByText("To the Lead")).toHaveAttribute("data-tooltip", "Goes to the Lead unless you @ someone");
    await click(pill("Jira"));
    expect(box()).toHaveAttribute("placeholder", "Comment in CRT-733");
    expect(screen.getByText("As you")).toHaveAttribute("data-tooltip", "Posts in CRT-733 as you");
    await click(pill("PR"));
    expect(box()).toHaveAttribute("placeholder", "Comment on the pull request");
    expect(screen.getByText("As you")).toHaveAttribute("data-tooltip", "Posts on pull request 8768 as you");
  });

  it("has no pills on a ticket without a card: it is written on in Jira", async () => {
    await open(lateOrders(), {}, { kind: "ticket", key: "CRT-806", card: null, dossier: null });
    expect(screen.queryByRole("group", { name: "Where this comment goes" })).toBeNull();
    expect(box()).toHaveAttribute("placeholder", "Comment in CRT-806");
  });

  it("says whom an @ calls", async () => {
    await open();
    type("@Builder is it done?");
    expect(screen.getByText("To the Builder")).toHaveAttribute("data-tooltip", "Goes to the Builder");
  });

  it("says why an @ finds nobody", async () => {
    await open();
    type("@ida");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByText("Not on the team")).toHaveAttribute("data-tooltip", "Only the team is called with an @");
  });

  it("follows what is attached", async () => {
    await open();
    act(() => attach(52, ida));
    expect(pill("Jira")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("To Ida Holm")).toBeInTheDocument();
    expect(box()).toHaveFocus();
    act(() => attach(52, builder));
    expect(pill("Team")).toHaveAttribute("aria-pressed", "true");
    expect(box()).toHaveValue("@Builder-1 ");
    expect(screen.getByText("To the Builder")).toHaveAttribute("data-tooltip", "Goes to the Builder, with the comment");
  });
});

describe("what is attached", () => {
  it("goes with Escape first, then the keyboard leaves the box", async () => {
    await open();
    act(() => attach(52, ida));
    await click(pill("Team"));
    type("please @t");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await key("Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(button("Remove the attached comment")).toBeInTheDocument();
    await key("Escape");
    expect(screen.queryByRole("button", { name: "Remove the attached comment" })).toBeNull();
    expect(box()).toHaveFocus();
    await key("Escape");
    expect(screen.getByTestId("page")).toHaveFocus();
    expect(box()).toHaveValue("please @t");
  });

  it("takes along a name that only it put there", async () => {
    await open();
    act(() => attach(52, builder));
    await click(button("Remove the attached comment"));
    expect(box()).toHaveValue("");
    expect(box()).toHaveFocus();
  });

  it("is kept with the words while another page is open", async () => {
    const { unmount } = await open();
    act(() => attach(52, ida));
    type("Thanks, Ida.");
    unmount();
    render(<Page page={null} />);
    expect(box()).toHaveValue("Thanks, Ida.");
    expect(button("Remove the attached comment")).toBeInTheDocument();
    expect(pill("Jira")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("asking the team", () => {
  it("shows the words over the box at once, then the answer, until it is closed", async () => {
    await open(lateOrders(), { replies: () => "Yes, in the refusal itself." });
    act(() => attach(52, ida));
    await click(pill("Team"));
    type("Can we?");
    await key("Enter");
    expect(box()).toHaveValue("");
    expect(chat()).toHaveTextContent("Can we?");
    expect(chat()).toHaveTextContent("Ida Holm: Can the message tell guests when the shop opens again?");
    expect(chat()).toHaveTextContent("The Lead is reading…");
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "askInTask",
        task: 52,
        text: "Can we?",
        about: expect.objectContaining({
          label: "CRT-733 Refuse orders after closing",
          place: "comment",
          of: fromIda.id,
          quote: { label: "Ida Holm", text: fromIda.text, task: 52 },
        }),
      }),
    );
    await waitFor(() => expect(chat()).toHaveTextContent("Yes, in the refusal itself."));
    expect(chat()).not.toHaveTextContent("The Lead is reading…");
    await click(button("Close"));
    expect(screen.queryByRole("log")).toBeNull();
    expect(box()).toHaveFocus();
  });

  it("goes up into its rows of the activity when it is closed", async () => {
    await open(lateOrders(), { replies: () => "Yes, in the refusal itself." }, null, true);
    type("Can we?");
    await key("Enter");
    await waitFor(() => expect(chat()).toHaveTextContent("Yes, in the refusal itself."));
    const activity = screen.getByRole("region", { name: "Activity" });
    expect(activity).not.toHaveTextContent("Can we?");
    expect(activity).not.toHaveTextContent("Yes, in the refusal itself.");
    const parts = [...chat().querySelectorAll<HTMLElement>("[data-mo-to]")].map((el) => ({ ...el.dataset }));
    expect(parts).toHaveLength(2);
    await click(button("Close"));
    expect(activity).toHaveTextContent("Can we?");
    expect(activity).toHaveTextContent("Yes, in the refusal itself.");
    // Each part leaves for the row that says it came from there.
    for (const { mo, moTo } of parts)
      expect(activity.querySelector(`[data-mo="${moTo}"]`)).toHaveAttribute("data-mo-from", mo);
  });

  it("goes to the team while a question waits, which stays open", async () => {
    await open(lateOrders(), {}, null, true);
    type("Keep the message short.");
    await key("Enter");
    expect(chat()).toHaveTextContent("Keep the message short.");
    expect(sent()).toEqual(["askInTask"]);
    expect(button("Add It")).toBeEnabled();
  });

  it("comes back with the page while nobody has answered", async () => {
    const { unmount } = await open();
    type("Can we?");
    await key("Enter");
    unmount();
    useStanding.setState({ pages: {} });
    render(<Page page={null} />);
    expect(chat()).toHaveTextContent("Can we?");
  });

  it("gives the words back when they were not taken", async () => {
    await open();
    act(() => attach(52, ida));
    await click(pill("Team"));
    type("Can we?");
    send.mockRejectedValueOnce(new Error("The factory is busy."));
    await key("Enter");
    expect(screen.queryByRole("log")).toBeNull();
    expect(box()).toHaveValue("Can we?");
    expect(button("Remove the attached comment")).toBeInTheDocument();
    expect(world.notify).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
  });

  it("posts the reply the Lead drafted, or puts it in the box first", async () => {
    await open(withDraft());
    expect(chat()).toHaveTextContent("Reply drafted for Ida Holm, in CRT-733");
    await click(button("Edit First"));
    expect(box()).toHaveValue("Yes, from the next version.");
    expect(box()).toHaveFocus();
    expect(pill("Jira")).toHaveAttribute("aria-pressed", "true");
    expect(button("Remove the attached comment")).toBeInTheDocument();
    await click(button("Post in CRT-733"));
    expect(sent()).toContain("commentPost");
    expect(chat()).toHaveTextContent("Posted in CRT-733 as you");
  });
});

describe("the page over a chat that grows", () => {
  const grow = async (oldestFirst: boolean) => {
    const told: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(tell: () => void) {
          told.push(tell);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    let height = 80;
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
    await open();
    await settle(() => setActivity(52, { oldestFirst }));
    const page = screen.getByTestId("page");
    // Read near its end, as a page that hardly scrolls always is.
    Object.defineProperties(page, { scrollHeight: { value: 900 }, clientHeight: { value: 650 } });
    page.scrollTop = 240;
    const moved = vi.fn();
    page.scrollBy = moved;
    height = 230;
    act(() => told.forEach((tell) => tell()));
    vi.unstubAllGlobals();
    return moved;
  };

  it("stays where it is read", async () => expect(await grow(false)).not.toHaveBeenCalled());

  it("goes on with the newest rows when they are at its end", async () =>
    expect(await grow(true)).toHaveBeenCalledWith({ top: 150, behavior: "instant" }));
});

describe("posting outside", () => {
  it("brings the words back on a ticket that has no card too", async () => {
    await open(lateOrders(), {}, { kind: "ticket", key: "CRT-806", card: null, dossier: null });
    vi.spyOn(sampleClient, "ticketComment").mockResolvedValue({ id: "90400" } as never);
    vi.spyOn(sampleClient, "ticketCommentDelete").mockResolvedValue(undefined);
    type("Is this still open?");
    await key("Enter");
    expect(box()).toHaveValue("");
    const undo = world.notify.mock.calls.map(([n]) => n).find((n) => n.title === "Posted in Jira as you.");
    await settle(() => undo.actions[0].run());
    expect(box()).toHaveValue("Is this still open?");
  });

  it("is done at once, with a way back", async () => {
    await open();
    act(() => attach(52, ida));
    type("Thanks, Ida.");
    await key("Enter");
    expect(send).toHaveBeenLastCalledWith({
      type: "commentPostNow",
      task: 52,
      source: "jira",
      text: "Thanks, Ida.",
      replyTo: fromIda.id,
    });
    expect(box()).toHaveValue("");
    const replies = () =>
      useFactory
        .getState()
        .details.get(52)!
        .comments!.find((c) => c.id === fromIda.id)!.replies;
    expect(replies().map((r) => r.text)).toEqual(["Thanks, Ida."]);
    const notice = world.notify.mock.calls.map(([n]) => n).find((n) => n.title === "Posted in Jira as you.");
    await settle(() => notice.actions[0].run());
    expect(sent().at(-1)).toBe("commentDelete");
    expect(replies()).toEqual([]);
  });

  it("has the words in the box again when they are taken back, before what was written since", async () => {
    await open();
    act(() => attach(52, ida));
    type("Thanks, Ida.");
    await key("Enter");
    await click(pill("Team"));
    type("one more thing");
    const undo = () => world.notify.mock.calls.map(([n]) => n).find((n) => n.title === "Posted in Jira as you.");
    await settle(() => undo().actions[0].run());
    expect(box()).toHaveValue("Thanks, Ida.\n\none more thing");
    expect(box()).toHaveFocus();
    expect(pill("Jira")).toHaveAttribute("aria-pressed", "true");
    expect(useActivity.getState().tasks[52]!.attached).toEqual(ida);
  });

  it("is on the page of a ticket the team does not have, which shows what Jira holds, and leaves it with Undo", async () => {
    const detail = lateOrders();
    const mirror: Mirror = {
      kind: "assigned",
      key: "CRT-733",
      status: "To Do",
      category: "new",
      issueType: "Bug",
      assignee: null,
      updated: null,
      pullRequests: [],
    };
    const card = { ...detail.card, ticket: null, mirror };
    const dossier = lateTicketAt("review");
    await open(
      { ...detail, card },
      { tickets: { "CRT-733": dossier } },
      { kind: "ticket", key: "CRT-733", card, dossier },
    );
    const read = vi.spyOn(sampleClient, "ticket");
    const shown = async () => (await read.mock.results.at(-1)?.value)?.comments.map((c: JiraComment) => c.markdown);
    await click(pill("Jira"));
    type("We look at it today.");
    await key("Enter");
    expect(await shown()).toContain("We look at it today.");
    const undo = world.notify.mock.calls.map(([n]) => n).find((n) => n.title === "Posted in Jira as you.");
    await settle(() => undo.actions[0].run());
    expect(read).toHaveBeenCalledTimes(2);
    expect(await shown()).not.toContain("We look at it today.");
    expect(box()).toHaveValue("We look at it today.");
  });

  it("keeps the words out of the box when they could not be taken back", async () => {
    await open();
    await click(pill("Jira"));
    type("Thanks, Ida.");
    await key("Enter");
    const undo = world.notify.mock.calls.map(([n]) => n).find((n) => n.title === "Posted in Jira as you.");
    send.mockRejectedValueOnce(new Error("Jira is down"));
    await settle(() => undo.actions[0].run());
    expect(box()).toHaveValue("");
  });

  it("is a comment of its own when it goes somewhere else than what is attached", async () => {
    await open();
    act(() => attach(52, ida));
    await click(pill("PR"));
    type("Ready for another look.");
    await key("Enter");
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ source: "pullRequest", replyTo: null }));
  });

  it("sends what was asked before up into the activity", async () => {
    await open(withDraft(), {}, null, true);
    const activity = screen.getByRole("region", { name: "Activity" });
    expect(chat()).toHaveTextContent("Can we?");
    expect(activity).not.toHaveTextContent("Can we?");
    act(() => attach(52, ida));
    type("Good idea. It is being added.");
    await key("Enter");
    expect(sent()).toEqual(["commentPostNow"]);
    expect(screen.queryByRole("log")).toBeNull();
    expect(activity).toHaveTextContent("Can we?");
    expect(activity).toHaveTextContent("Good idea. It is being added.");
  });

  it("loses nothing over the Lead's draft when it fails", async () => {
    await open(withDraft());
    act(() => attach(52, ida));
    type("Good idea. It is being added.");
    send.mockRejectedValueOnce(new Error("Jira did not respond in time"));
    await key("Enter");
    expect(sent()).toEqual(["commentPostNow"]);
    expect(box()).toHaveValue("Good idea. It is being added.");
    expect(button("Remove the attached comment")).toBeInTheDocument();
    expect(pill("Jira")).toHaveAttribute("aria-pressed", "true");
    expect(world.notify).toHaveBeenCalledWith(
      expect.objectContaining({ level: "error", body: "Jira did not respond in time" }),
    );
    const { draft } = useFactory
      .getState()
      .details.get(52)!
      .comments!.find((c) => c.id === fromIda.id)!;
    expect(draft).toMatchObject({ by: "Lead", text: "Yes, from the next version." });
    expect(chat()).toHaveTextContent("Can we?");
    expect(within(chat()).getByRole("button", { name: "Post in CRT-733" })).toBeEnabled();
  });

  it("keeps the words that could not be posted", async () => {
    await open();
    await click(pill("Jira"));
    type("Thanks, Ida.");
    send.mockRejectedValueOnce(new Error("Jira is out of reach."));
    await key("Enter");
    expect(box()).toHaveValue("Thanks, Ida.");
  });
});

describe("the words in the box", () => {
  it("find someone after an @, from the keyboard", async () => {
    await open();
    type("please @t");
    expect(screen.getByRole("option", { name: /Tester/ })).toHaveAttribute("aria-selected", "true");
    await key("Enter");
    expect(box()).toHaveValue("please @Tester-1 ");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("have the caret after the name before the next key comes", async () => {
    await open();
    act(() => void fireEvent.change(box(), { target: { value: "please @t now", selectionStart: 9 } }));
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
    await key("Enter");
    expect(box()).toHaveValue("please @Tester-1 now");
    expect(box().selectionStart).toBe("please @Tester-1 ".length);
  });

  it("are improved, and the person's own come back", async () => {
    const off = registerActions([
      {
        id: "agents.askAside",
        title: "Ask",
        run: ({ arg }) => (arg as { onAnswer: (a: string) => void }).onAnswer(CLEARER),
      },
    ]);
    await open();
    type(OWN_WORDS);
    await click(button("Improve With Claude"));
    await waitFor(() => expect(box()).toHaveValue(CLEARER));
    const undo = button("Undo Improve");
    expect(undo.textContent).toBe("");
    expect(undo).toHaveAttribute("data-tooltip", "Undo Improve: your own words come back");
    await click(undo);
    expect(box()).toHaveValue(OWN_WORDS);
    expect(send).not.toHaveBeenCalled();
    off();
  });

  it("are the Lead's when it drafted them, and are not posted by one key", async () => {
    await open(lateOrders(), { leadDrafts: { "CRT-733": "Summary so far." } });
    act(() => setActivity(52, { to: "jira" }));
    await click(button("Lead Drafts It"));
    await waitFor(() => expect(box()).toHaveValue("Summary so far."));
    expect(screen.getByText("Lead's draft")).toBeInTheDocument();
    await key("Enter");
    expect(sent()).toEqual(["askAboutTicket"]);
    type("Summary so far, with numbers.");
    await key("Enter");
    expect(sent()).toContain("commentPostNow");
    expect(box()).toHaveValue("");
  });

  it("are not for the pull request while files are with them", async () => {
    await open();
    act(() => setDraft(boxPlace(52), "Look"));
    const picture = new File(["x"], "late.png", { type: "image/png" });
    await settle(() => void fireEvent.paste(box(), { clipboardData: { files: [picture] } }));
    await waitFor(() => expect(screen.getByText("late.png")).toBeInTheDocument());
    await click(pill("PR"));
    expect(screen.getByText("Files go only to the team")).toBeInTheDocument();
    expect(button("Send")).toBeDisabled();
  });

  it("come back when a comment is thrown away, before what was written since", async () => {
    await open();
    type("And at noon?");
    await settle(() => rewrite(52, "jira", "Thanks, Ida."));
    expect(box()).toHaveValue("Thanks, Ida.\n\nAnd at noon?");
    expect(pill("Jira")).toHaveAttribute("aria-pressed", "true");
    expect(box()).toHaveFocus();
  });

  it("have the keyboard when it is asked for, while they are there", async () => {
    const { unmount } = await open();
    act(() => void focusBox(52));
    expect(box()).toHaveFocus();
    unmount();
    expect(focusBox(52)).toBe(false);
  });
});

it("knows a name being typed from an address", () => {
  expect(mentionAt("ask @Bui", 8)).toEqual({ from: 4, query: "bui" });
  expect(mentionAt("mail a@b", 8)).toBeNull();
  expect(mentionAt("@Tester done", 12)).toBeNull();
});

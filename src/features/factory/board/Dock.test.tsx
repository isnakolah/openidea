import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import type { Decision } from "@/platform/ipc";
import { installKeyboardDispatcher, useKeymap } from "@/platform/keymap";
import { at } from "../sample/people";
import { sampleClient } from "../sample/client";
import { comment, draftOf } from "../sample/comments";
import { setScene } from "../sample/scene";
import { card, decision, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import { useCommentBox } from "../shared/comments";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { Dock } from "./Dock";
import { needYou } from "./model";
import { useWaits } from "./waits";

const world = vi.hoisted(() => ({ show: vi.fn(async () => undefined) }));
vi.mock("../task/open", async (load) => ({ ...(await load<object>()), showMessage: world.show }));

const options = [
  { id: "add", label: "Add It", detail: null, recommended: true },
  { id: "no", label: "Keep As Is", detail: null, recommended: false },
];
const refusal = decision("a", "Add the opening time?", at("15:03"), {
  task: 52,
  why: "It changes the API.",
  options,
  blocks: [52],
});
const deposit = decision("b", "Change the payment rule?", at("15:04"), { task: 50, options, blocks: [50] });
const photos = decision("c", "Keep the old photos?", at("14:00"), { task: 53, options });

function Shown() {
  const factory = useFactory((s) => s.factory);
  return factory ? <Dock factory={factory} /> : null;
}
function show(...decisions: Decision[]) {
  const factory = {
    ...tableForTwo(),
    cards: [
      card(50, { state: "building", title: "Deposits" }),
      card(52, { state: "review", title: "Refuse orders" }),
      card(53, { state: "building", title: "Staff view" }),
    ],
    decisions,
  };
  setScene({ factory });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
  render(<Shown />);
}
const dock = () => screen.getByRole("region", { name: "Needs you" });
const open = (question: string) => within(dock()).getByRole("group", { name: question });
const shut = () =>
  within(dock())
    .queryAllByRole("button", { expanded: false })
    .map((b) => b.textContent);

beforeEach(() => {
  setNow(at("15:07"));
  localStorage.clear();
  useWaits.setState({ open: null, later: [] });
});
afterEach(() => {
  cleanup();
  setScene(null);
  setNow(null);
  vi.restoreAllMocks();
});

describe("the dock", () => {
  it("opens what is most urgent, has the rest in one line each, and counts as the board does", () => {
    show(photos, deposit, refusal);
    // The board's own number, in the board's own words.
    expect(within(dock()).getByRole("heading", { level: 4 })).toHaveTextContent(/^3 need you$/);
    expect(needYou(useFactory.getState().factory!).count).toBe(3);
    const first = open("Change the payment rule?");
    expect(first).toHaveTextContent("Blocks it");
    expect(shut()).toEqual(["#52Add the opening time?", "#53Keep the old photos?"]);
    fireEvent.click(screen.getByRole("button", { name: /Keep the old photos/ }));
    expect(within(open("Keep the old photos?")).getByText("Not blocking")).toHaveAttribute(
      "data-tooltip",
      "The work goes on without your answer",
    );
    fireEvent.click(screen.getByRole("button", { name: /Add the opening time/ }));
    expect(open("Add the opening time?")).toHaveTextContent("It changes the API.");
  });

  it("has the Committer's question after what blocks, by the key of its ticket and with its own answers", () => {
    const words = ["Leave It Out", "Include It", "Move to Its Own Task"];
    const either = decision("commit-52-1", "Keep the fixed clock?", at("14:00"), {
      task: 52,
      options: words.map((label, i) => ({ id: `o${i}`, label, detail: null, recommended: i === 0 })),
      blocks: [],
    });
    show(either, deposit);
    act(() =>
      useFactory.setState((s) => ({
        factory: {
          ...s.factory!,
          cards: s.factory!.cards.map((c) => (c.id === 52 ? { ...c, ticket: "CRT-733" } : c)),
        },
      })),
    );
    expect(within(dock()).getByText("2 need you")).toBeInTheDocument();
    expect(open("Change the payment rule?")).toHaveTextContent("Blocks it");
    expect(shut()).toEqual(["CRT-733Keep the fixed clock?"]);
    fireEvent.click(screen.getByRole("button", { name: /Keep the fixed clock/ }));
    const question = open("Keep the fixed clock?");
    expect(within(question).getByText("Not blocking")).toHaveAttribute(
      "data-tooltip",
      "It is left out until you answer. The work goes on",
    );
    expect(
      within(question)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["CRT-733", ...words]);
  });

  it("names the task of a closed question once", () => {
    show(refusal, deposit, { ...photos, question: "#53 has old photos. Keep them?", blocks: [53] });
    expect(shut()).toContain("#52Add the opening time?");
    expect(shut()).toContain("#53 has old photos. Keep them?");
  });

  it("is not there when nothing waits", () => {
    show();
    expect(screen.queryByRole("region", { name: "Needs you" })).toBeNull();
  });

  it("has who asks in Jira with Reply and Later, and a draft that waits with Open", () => {
    show();
    const asked = comment("jira:1", "jira", "Anna Lind", at("15:00"), "Does it hold at 23:00 too?");
    const waits = comment("jira:2", "jira", "Ida Holm", at("15:01"), "When?", {
      state: "replyWaits",
      draft: draftOf("On Friday.", { id: "d1" }),
    });
    const read = detailOf(card(50, { state: "building", title: "Deposits" }), { comments: [asked, waits] });
    act(() => useFactory.setState({ details: new Map([[50, read]]) }));
    expect(within(dock()).getByRole("heading", { level: 4 })).toHaveTextContent(/^Needs you$/);
    expect(within(dock()).getByText("2 comments to see to")).toBeInTheDocument();
    const draft = open("Your reply to Ida Holm waits for your OK");
    expect(within(draft).getByRole("button", { name: "Open" })).toHaveAttribute("title", "Open it in #50");
    expect(within(draft).getByRole("button", { name: "Later" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Anna Lind asks in Jira/ }));
    const question = open("Anna Lind asks in Jira: Does it hold at 23:00 too?");
    fireEvent.click(within(question).getByRole("button", { name: "Reply" }));
    expect(useCommentBox.getState().boxes[50]).toEqual({ comment: "jira:1", mode: "reply" });
    expect(world.show).toHaveBeenLastCalledWith("jira:1", 50);
    fireEvent.click(within(question).getByRole("button", { name: "Later" }));
    expect(shut()).toEqual([]);
    expect(within(dock()).getByText("1 comment to see to")).toBeInTheDocument();
  });

  it("opens another in place, and the keyboard goes to its question", () => {
    show(refusal, deposit);
    fireEvent.click(screen.getByRole("button", { name: /Add the opening time/ }));
    expect(open("Add the opening time?")).toBeInTheDocument();
    expect(shut()).toEqual(["#50Change the payment rule?"]);
    expect(document.activeElement).toHaveTextContent("Add the opening time?");
  });

  it("answers, and goes on to the next question", async () => {
    const act = vi.spyOn(sampleClient, "act");
    show(refusal, deposit);
    fireEvent.click(screen.getByRole("button", { name: "Add It" }));
    await waitFor(() => expect(open("Add the opening time?")).toBeInTheDocument());
    expect(act).toHaveBeenCalledWith({ type: "decide", decision: "b", revision: 1, option: "add", note: null });
    expect(document.activeElement).toHaveTextContent("Add the opening time?");
  });

  it("takes an answer in the person's own words", async () => {
    const act = vi.spyOn(sampleClient, "act");
    show(refusal);
    fireEvent.click(screen.getByRole("button", { name: "Other…" }));
    const box = screen.getByRole("textbox", { name: "Your answer" });
    fireEvent.change(box, { target: { value: "Only for web orders" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(act).toHaveBeenCalledWith(expect.objectContaining({ option: "own", note: "Only for web orders" })),
    );
  });

  it("goes from the words back to the answers with Escape, and the window stays", async () => {
    const leave = vi.fn();
    useKeymap.setState({ overrides: { "t.leave": ["Escape"] } });
    const stop = [
      registerAction({ id: "t.leave", title: "Leave the Window", run: leave }),
      installKeyboardDispatcher(window),
    ];
    try {
      show(refusal);
      fireEvent.click(screen.getByRole("button", { name: "Other…" }));
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Your answer" }), { key: "Escape", code: "Escape" });
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.getByRole("button", { name: "Other…" })).toHaveFocus();
      expect(leave).not.toHaveBeenCalled();
    } finally {
      stop.forEach((s) => s());
      useKeymap.setState({ overrides: {} });
    }
  });

  it("says when the question changed, and decides nothing", async () => {
    vi.spyOn(sampleClient, "act").mockRejectedValue(new Error("changed"));
    show(refusal);
    setScene({ factory: { ...useFactory.getState().factory!, decisions: [{ ...refusal, revision: 2 }] } });
    fireEvent.click(screen.getByRole("button", { name: "Add It" }));
    expect(await screen.findByText(/The question changed in the meantime/)).toBeInTheDocument();
    expect(open("Add the opening time?")).toBeInTheDocument();
  });

  it("puts off only what does not block", () => {
    show(refusal, photos);
    expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Keep the old photos/ }));
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(shut()).toEqual([]);
    expect(open("Add the opening time?")).toBeInTheDocument();
    // Put off is not answered: the number stays the board's.
    expect(within(dock()).getByText("2 need you")).toBeInTheDocument();
    fireEvent.click(within(dock()).getByRole("button", { name: "1 put off" }));
    expect(open("Keep the old photos?")).toBeInTheDocument();
    expect(within(dock()).queryByRole("button", { name: /put off/ })).toBeNull();
  });

  it("stays to say what was put off when nothing else waits", () => {
    show(photos);
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(
      within(dock())
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["1 put off"]);
  });

  it("reads the tasks others can write on, so that who asks there waits here", async () => {
    const task = vi.spyOn(sampleClient, "task");
    show(refusal);
    expect(task).not.toHaveBeenCalled();
    const { factory } = useFactory.getState();
    const cards = factory!.cards.map((c) => (c.id === 50 ? { ...c, ticket: "CRT-1" } : c));
    act(() => useFactory.setState({ factory: { ...factory!, cards } }));
    await waitFor(() => expect(task).toHaveBeenCalledTimes(1));
    expect(task).toHaveBeenCalledWith(50);
  });
});

it("says that more questions follow under the fold, and shows plain words on its buttons and in its tooltips", () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
  show(
    { ...deposit, options: [{ id: "add", label: "Add `opensAt`", detail: "In `POST /orders`", recommended: true }] },
    { ...refusal, question: "Change `PaymentRule`?" },
  );
  expect(dock().querySelector("ul")).toHaveAttribute("data-more-below");
  const answer = within(dock()).getByRole("button", { name: "Add opensAt" });
  expect(answer).toHaveAttribute("title", "In POST /orders");
  expect(within(dock()).getByRole("button", { expanded: false })).toHaveAttribute(
    "data-tooltip",
    "Change PaymentRule?",
  );
  vi.restoreAllMocks();
});

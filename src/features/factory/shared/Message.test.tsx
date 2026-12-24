import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { DeliveryState, Message, TaskDetail } from "@/platform/ipc";
import { lateOrders, lateOrdersFailed } from "../sample/activity";
import { at, builder1, lead } from "../sample/people";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { delivery, grant, proof, say } from "../sample/task-parts";
import { useFactory } from "../store";
import { activityOf, attach } from "../task/activityState";
import * as views from "../task/taskViews";
import { declining, dockKey, inOrder } from "./decide";
import { setNow } from "./format";
import { AccessRecord, DeliveryLine, LeadRecord, MessageRow, MessageView, ProofChip, ProofTag } from "./Message";

const fresh = useFactory.getInitialState();
beforeEach(() => {
  useFactory.setState({ ...fresh, factory: tableForTwo() }, true);
  setNow(at("10:10"));
});
afterEach(() => {
  setNow(null);
  setScene(null);
  vi.restoreAllMocks();
});

const options = [
  { id: "decline", label: "Decline", detail: null, recommended: false },
  { id: "changes", label: "Ask for Changes", detail: null, recommended: false },
  { id: "allow", label: "Allow", detail: null, recommended: true },
];

describe("delivery", () => {
  it.each<[DeliveryState, string]>([
    ["queued", "Queued"],
    ["pickedUp", "Picked up"],
    ["answered", "Answered"],
    ["blocked", "Blocked"],
    ["passedOn", "Passed on"],
    ["forInformation", "For information"],
    ["notDelivered", "Not delivered"],
  ])("says %s in words, with its reason", (state, word) => {
    render(<DeliveryLine delivery={delivery("Builder-1", "Builder-1", state, "09:59", { reason: "behind #46" })} />);
    expect(screen.getByRole("status")).toHaveTextContent(`The team${word}09:59 · behind #46`);
  });

  it("keeps one line while its state changes", () => {
    const d = delivery("Tester", null, "queued", "09:58");
    const { rerender } = render(<DeliveryLine delivery={d} />);
    const line = screen.getByRole("status");
    rerender(<DeliveryLine delivery={{ ...d, member: "Tester-1", state: "pickedUp" }} />);
    expect(screen.getByRole("status")).toBe(line);
    expect(line).toHaveTextContent("The teamPicked up");
  });
});

describe("a message", () => {
  it("keeps the earlier wording of an edited one", () => {
    const m = say("e", "You", "10:00", "Try 150 %", { editedMs: at("10:02"), earlier: ["Try 125 %"] });
    render(<MessageView message={m} members={[]} />);
    expect(screen.getByText(/edited 10:02/)).toBeInTheDocument();
    expect(screen.queryByText("Try 125 %")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show Earlier Wording" }));
    expect(screen.getByText("Try 125 %")).toBeInTheDocument();
  });

  it("reads as an opening line, a list and a labelled aside", () => {
    const text =
      "Two of three tasks are on main; the last is not.\n- #1 jar: landed (7aafd0e).\n- #2 moths: failed, back to Builder-1.\nWorth knowing: game_test has never run.";
    render(<MessageView message={say("s", "Lead", "10:00", text)} members={[lead, builder1]} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "#1 jar: landed (7aafd0e).",
      "#2 moths: failed, back to the team.",
    ]);
    expect(screen.getByText("Worth knowing:").closest("li")).toBeNull();
    expect(screen.getByText("game_test").tagName).toBe("CODE");
  });

  it("marks a task with its state only when it was in it by then", () => {
    const [card] = tableForTwo().cards.filter((c) => c.state === "done");
    const m = (id: string, atMs: number) => ({ ...say(id, "Lead", "10:00", `- #${card!.id} it`), atMs });
    const { rerender } = render(<MessageView message={m("a", card!.sinceMs + 1)} members={[]} />);
    expect(screen.getByRole("img", { name: "Done" })).toBeInTheDocument();
    rerender(<MessageView message={m("b", card!.sinceMs - 1)} members={[]} />);
    expect(screen.queryByRole("img", { name: "Done" })).toBeNull();
  });

  it("has the face, the name and the time of who speaks, the person's like the others", () => {
    for (const [author, name] of [
      ["Lead", "Lead"],
      ["You", "You"],
    ] as const) {
      render(<MessageView message={say(author, author, "10:00", "Good.")} members={[lead]} />);
      const row = screen.getByRole("article");
      expect(row).toHaveTextContent(`${name}10:00`);
      expect(row.querySelector("svg")).not.toBeNull();
      cleanup();
    }
  });

  it("quotes what it answers only when that is not right above", () => {
    const asked = say("q", "You", "10:00", "What is late?");
    const answer = say("a", "Lead", "10:01", "Nothing.", { replyTo: "q" });
    useFactory.setState({ factory: tableForTwo({ leadTalk: [asked, answer] }) });
    const { rerender } = render(<MessageView message={answer} members={[lead]} above="other" />);
    expect(screen.getByRole("article")).toHaveTextContent("What is late?");
    rerender(<MessageView message={answer} members={[lead]} above="q" />);
    expect(screen.getByRole("article")).not.toHaveTextContent("What is late?");
  });

  it("links the tickets the board knows", () => {
    const f = tableForTwo();
    const cards = f.cards.map((c, i) => (i === 0 ? { ...c, ticket: "CRT-733" } : c));
    useFactory.setState({ factory: { ...f, cards } });
    render(<MessageView message={say("t", "Lead", "10:00", "CRT-733 and UTF-8 moved.")} members={[lead]} />);
    expect(screen.getByRole("button", { name: "CRT-733" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "UTF-8" })).toBeNull();
  });

  it("says that it was written under Health, and about what", async () => {
    const about = {
      label: "Health",
      task: null,
      ticket: null,
      file: null,
      quote: { label: "Two tries for the same test", text: "It came back twice.", task: null },
      place: "health" as const,
      of: "s-1",
    };
    const asked = say("h", "You", "10:00", "Why is that?", { about });
    render(<MessageView message={asked} members={[lead]} />);
    const row = screen.getByRole("article", { name: "You, 10:00, from Health" });
    expect(row).toHaveTextContent("About “Two tries for the same test”: Why is that?");
    // What is changed is what the person wrote.
    fireEvent.click(screen.getByRole("button", { name: "More for This Message" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(await screen.findByRole("textbox", { name: "Edit the message" })).toHaveValue("Why is that?");
    cleanup();
    render(<MessageView message={{ ...asked, about: { ...about, quote: null } }} members={[lead]} />);
    expect(screen.getByRole("article", { name: "You, 10:00, from Health" })).not.toHaveTextContent("About");
    cleanup();
    render(<MessageView message={{ ...asked, about: { ...about, place: "comment" } }} members={[lead]} />);
    expect(screen.getByRole("article", { name: "You, 10:00" })).not.toHaveTextContent("About");
  });

  it("folds a very long one and opens it again", () => {
    const text = Array.from({ length: 60 }, (_, i) => `- item ${i}`).join("\n");
    render(<MessageView message={say("l", "Lead", "10:00", text)} members={[]} />);
    expect(screen.queryByText("item 59")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show More" }));
    expect(screen.getByText("item 59")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show Less" })).toHaveAttribute("aria-expanded", "true");
  });

  it("has a menu whose link leads back to it", () => {
    const m = say("m-1", "Builder-1", "10:35", "The Terms link is broken.", { task: 42 });
    render(<MessageView message={m} members={[builder1]} />);
    fireEvent.click(screen.getByRole("button", { name: "More for This Message" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Make This a Linked Task",
      "Add as Criterion",
      "Copy Text",
      "Copy Link to This Message",
    ]);
  });

  it("shows access as one record coloured by its state", () => {
    const g = grant("g", 42, "Builder-1", "a.ts", "It measures it.", "10:00");
    const { container, rerender } = render(<AccessRecord grant={g} />);
    expect(container.querySelector("[data-access=waiting]")).toHaveTextContent("Asked");
    rerender(
      <AccessRecord
        grant={{ ...g, state: "ended", answeredMs: at("10:01"), answeredBy: "Lead", endedMs: at("10:16") }}
      />,
    );
    expect(container.querySelectorAll("[data-access]")).toHaveLength(1);
    expect(container.querySelector("[data-access=ended]")).toHaveTextContent("After 15 min.");
  });
});

describe("the dock's keys", () => {
  it("puts the recommendation first and declining last", () => {
    expect(inOrder(options).map((o) => o.id)).toEqual(["allow", "changes", "decline"]);
    expect(declining(options)?.id).toBe("decline");
  });

  it("reads Return, digits and Escape", () => {
    const shown = inOrder(options);
    const chosen = (key: string) => dockKey(key, shown)?.option.id;
    expect(["Enter", "2", "3", "Escape", "4", "a"].map(chosen)).toEqual([
      "allow",
      "changes",
      "decline",
      "decline",
      undefined,
      undefined,
    ]);
    expect(dockKey("Escape", [options[2]!])).toBeNull();
  });
});

describe("in a task's activity", () => {
  const team = [lead, builder1];
  let detail: TaskDetail;
  beforeEach(() => {
    useFactory.setState({ factory: tableForTwo({ members: team }) });
    detail = lateOrders();
  });
  const row = (message: Message, over: { answered?: boolean; unread?: boolean } = {}) =>
    render(<MessageRow message={message} detail={detail} answered={false} unread={false} {...over} />);
  const state = () => screen.queryByRole("article")?.querySelector("[data-mark]")?.getAttribute("aria-label") ?? null;

  it("names whom a message asks in the person's language", async () => {
    await setLocale("zh");
    row(say("t", "Lead", "10:00", "@You and @Tester please look."));
    expect(screen.getByRole("article")).toHaveTextContent("@你 and @测试者 please look.");
    cleanup();
    await setLocale("en");
  });

  it("everybody speaks under their own name, and a mention keeps it", () => {
    row(say("t", "Builder-1", "10:00", "@Lead the deposit changes a rule."));
    const said = screen.getByRole("article", { name: "Builder, 10:00" });
    expect(said).toHaveTextContent("@Lead the deposit changes a rule.");
  });

  it.each<[DeliveryState, string]>([
    ["queued", "Queued for Builder. behind #46"],
    ["blocked", "Builder is blocked, 09:59. behind #46"],
    ["notDelivered", "Not delivered to Builder. behind #46"],
  ])("says in words that a message is %s, and why", (state, words) => {
    const deliveries = [delivery("Builder-1", "Builder-1", state, "09:59", { reason: "behind #46" })];
    row(say("t", "Lead", "09:58", "@Builder this one is yours.", { deliveries }));
    expect(screen.getByRole("article")).toHaveTextContent(words);
  });

  it("has one icon for what became of the person's own words", () => {
    const own = (state: DeliveryState) =>
      say("o", "You", "09:58", "Why so late?", { deliveries: [delivery("Lead", "Lead", state, "09:59")] });
    row(own("pickedUp"));
    expect(state()).toBe("Read by the Lead");
    expect(screen.getByRole("article")).not.toHaveTextContent("picked up");
    cleanup();
    row(own("answered"));
    expect(state()).toBe("Answered");
    cleanup();
    row(own("queued"));
    expect(state()).toBeNull();
  });

  it("marks what is new, and a question that waits for the person", () => {
    row(say("n", "Builder-1", "10:00", "Done."), { unread: true });
    expect(state()).toBe("New");
    expect(screen.getByRole("article")).toHaveAttribute("data-edge", "new");
    cleanup();
    const asks = say("q", "Builder-1", "10:00", "@You which one?", { kind: "question" });
    row(asks, { unread: true });
    expect(state()).toBe("Waits for you");
    expect(screen.getByRole("article")).toHaveAttribute("data-edge", "waits");
    cleanup();
    row(asks, { answered: true });
    expect(state()).toBe("Answered");
  });

  it("says over the person's words which comment they are about", () => {
    const quote = { label: "Ida Holm in CRT-733", text: "When does it open again?", task: 52 };
    const about = { label: quote.label, task: 52, ticket: "CRT-733", file: null, quote, place: "comment" as const };
    row(say("o", "You", "10:00", "Can we say that?", { about: { ...about, of: "jira:90210" } }));
    expect(screen.getByRole("article")).toHaveTextContent("Ida Holm in CRT-733: When does it open again?");
  });

  it("brings a message to the box, and never the person's own", () => {
    attach(detail.card.id, null);
    row(say("m", "Builder-1", "10:00", "Closing time counts as closed."));
    fireEvent.click(screen.getByRole("button", { name: "Reply or Ask About It" }));
    expect(activityOf(detail.card.id).attached).toEqual({
      place: "comment",
      of: "m",
      who: "Builder",
      text: "Closing time counts as closed.",
      source: null,
    });
    attach(detail.card.id, null);
    cleanup();
    row(say("o", "You", "10:00", "Good."));
    expect(screen.queryByRole("button", { name: "Reply or Ask About It" })).toBeNull();
    expect(screen.getByRole("button", { name: "More for This Message" })).toBeInTheDocument();
  });

  it("gives the keyboard back to the menu after an edit", async () => {
    row(say("o", "You", "10:00", "Good."));
    const more = screen.getByRole("button", { name: "More for This Message" });
    fireEvent.click(more);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const field = await screen.findByRole("textbox", { name: "Edit the message" });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    await waitFor(() => expect(more).toHaveFocus());
  });

  it("opens the step of the flow that failed, without a table of values", () => {
    const open = vi.spyOn(views, "openTaskSubView").mockResolvedValue();
    detail = lateOrdersFailed();
    const result = detail.messages.findLast((m) => m.kind === "result")!;
    row(result);
    const said = screen.getByRole("article");
    expect(said).toHaveAttribute("data-edge", "bad");
    expect(said).not.toHaveTextContent("Expected");
    fireEvent.click(within(said).getByRole("button", { name: /step \d+ failed/ }));
    expect(open).toHaveBeenCalledWith(detail.card.id, "flows", expect.objectContaining({ step: expect.any(Number) }));
  });

  it("opens what was left out of the commits in Changes", () => {
    const open = vi.spyOn(views, "openTaskSubView").mockResolvedValue();
    row(say("c", "Committer", "10:00", "Left out 5 files, among them `a.log`. None of them is needed here."));
    fireEvent.click(screen.getByRole("button", { name: /Left out\s*5 files/ }));
    expect(open).toHaveBeenCalledWith(detail.card.id, "changes");
  });

  it("keeps whom the person wrote to, also where the others speak with one voice", () => {
    const own = say("o", "You", "10:00", "@Builder keep cash as it is. Tester-1 looks after that.");
    render(<MessageView message={own} members={team} />);
    expect(screen.getByRole("article")).toHaveTextContent("@Builder keep cash as it is. Tester-1 looks after that.");
    cleanup();
    render(<MessageView message={say("l", "Lead", "10:01", "@Builder keep cash as it is.")} members={team} />);
    expect(screen.getByRole("article")).toHaveTextContent("Keep cash as it is.");
    expect(screen.getByRole("article")).not.toHaveTextContent("@Builder");
  });

  it("says in the person's language what the factory wrote, never what the person typed", async () => {
    await setLocale("zh");
    const shown = (kind: "text" | "change" | "decision", text: string, decision: string | null = null) => {
      cleanup();
      render(<MessageView message={say("z", "You", "10:00", text, { kind, decision })} members={team} />);
      return screen.getByRole("article");
    };
    expect(shown("change", "Undone: Set #3 aside")).toHaveTextContent("已撤销：搁置了 #3");
    expect(shown("decision", "Allow for #50 Only.", "grant-1")).toHaveTextContent("仅允许 #50");
    expect(shown("decision", "Ask for Changes: Make it blue", "result-1")).toHaveTextContent("要求修改：Make it blue");
    expect(shown("text", "Nothing is being built.")).toHaveTextContent("Nothing is being built.");
    await setLocale("en");
  });

  it("says in the person's language how recorded evidence ended", async () => {
    await setLocale("zh");
    const run = proof("p1", "log", "pnpm test", "failed, 3.2 s, commit 1a2b3c4d");
    render(
      <>
        <ProofChip proof={run} />
        <ProofTag proof={proof("p2", "log", "Play tests on the merged result", "exit code 1, on the merged result")} />
      </>,
    );
    expect(screen.getByRole("button", { name: /pnpm test/ })).toHaveTextContent("失败 · 3.2 秒");
    expect(screen.getByRole("button", { name: /对合并结果的试玩测试/ })).toHaveTextContent(
      "退出代码 1 · 针对合并后的结果",
    );
    cleanup();
    await setLocale("en");
  });

  it("gives the person's words to the person when the Lead passed them on", () => {
    const passed = say("t", "Lead", "10:00", "@Builder cash stays as it is.", { through: { message: "l", task: 52 } });
    row(passed);
    expect(screen.getByRole("article", { name: "You, 10:00" })).toHaveTextContent("through the Lead, from #52");
  });
});

it("says of what the person ordered that they did, in their words", () => {
  const change = {
    id: "c7",
    what: "#3 marked done by you, through the Lead",
    why: "",
    task: 3,
    atMs: at("10:00"),
    undoable: true,
    undone: false,
    wouldAsk: null,
    before: null,
    after: null,
    asked: { message: "m7", words: "move those tasks to done" },
    ticket: null,
  };
  render(<LeadRecord change={change} />);
  expect(screen.getByRole("region", { name: "Done because you asked" })).toHaveTextContent("move those tasks to done");
  expect(screen.queryByText(/Decided by the Lead/)).toBeNull();
  expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
});

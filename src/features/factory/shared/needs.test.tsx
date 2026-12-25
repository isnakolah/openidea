import { act, fireEvent, render, screen } from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale, useTx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, TaskDetail, TaskState } from "@/platform/ipc";
import { comment, draftOf } from "../sample/comments";
import { at } from "../sample/people";
import { sentReview } from "../sample/review";
import { card, decision, paymentRule, tableForTwo } from "../sample/table";
import { task50 } from "../sample/task-others";
import { detailOf } from "../sample/task-parts";
import { useCommentBox } from "./comments";
import * as badge from "./NeedsBadge";
import { needsOf } from "./needs";
import { NeedsYou } from "./NeedsYou";

const world = vi.hoisted(() => ({ run: vi.fn(async () => true), show: vi.fn(async () => undefined) }));
vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("../task/open", async (load) => ({ ...(await load<object>()), showMessage: world.show }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  useCommentBox.setState({ boxes: {} });
});

const ask = (id: string, time: string, over: Partial<Decision> = {}) =>
  decision(id, `${id}?`, at(time), { task: 52, ...over });
const table = (state: TaskState, decisions: Decision[]) => tableForTwo({ cards: [card(52, { state })], decisions });

it("puts what holds work up first, the oldest question before the next", () => {
  const factory = table("building", [
    ask("grant", "09:00"),
    ask("later", "09:40", { blocks: [52] }),
    ask("first", "09:20", { blocks: [52] }),
    ask("other", "09:30", { blocks: [47] }),
  ]);
  expect(needsOf(factory, 52).map((n) => [n.text, n.sub, n.blocking])).toEqual([
    ["first?", "Blocks #52 until you answer", true],
    ["other?", "Blocks #47 until you answer", true],
    ["later?", "Blocks #52 until you answer", true],
    ["grant?", "Not blocking", false],
  ]);
});

it("says that a task nobody works on waits, whatever the question names", () => {
  expect(needsOf(table("needsYou", [ask("stuck", "09:00")]), 52)[0]).toMatchObject({
    sub: "Blocks #52 until you answer",
    blocking: true,
  });
});

it("leaves out what is settled, what is about another task, and boards that only read", () => {
  const settled = [ask("done", "09:00", { state: "answered" }), ask("else", "09:00", { task: 47 }), paymentRule];
  expect(needsOf(table("building", settled), 52)).toEqual([]);
  const factory = tableForTwo();
  expect(needsOf(factory, 50)).toHaveLength(1);
  expect(needsOf({ ...factory, external: "inspect" }, 50)).toEqual([]);
  expect(needsOf({ ...factory, host: { ...factory.host, connected: false } }, 50)).toEqual([]);
});

it("finds a question that only the opened task knows, once", () => {
  expect(needsOf(tableForTwo({ decisions: [] }), 50, task50())).toHaveLength(1);
  expect(needsOf(tableForTwo(), 50, task50())).toHaveLength(1);
});

it("lists them, each opening its question over its own row", () => {
  const open = vi.spyOn(badge, "openNeed").mockImplementation(() => {});
  const factory = tableForTwo();
  render(<NeedsYou needs={needsOf(factory, 50)} />);
  expect(screen.getByRole("region", { name: "Needs you" })).toHaveTextContent("Needs you1");
  const row = screen.getByRole("button", { name: /^Allow the change to the payment rule\?/ });
  expect(row).toHaveAttribute("aria-haspopup", "dialog");
  fireEvent.click(row);
  expect(open).toHaveBeenCalledWith(factory.decisions[0], row);
});

it("is not there when nothing waits", () => {
  const { container } = render(<NeedsYou needs={[]} />);
  expect(container).toBeEmptyDOMElement();
});

describe("what waits in Jira and on the pull request", () => {
  const anna = comment("jira:1", "jira", "Anna Lind", at("09:10"), "Does it hold at `23:00` too?");
  const told = comment("jira:2", "jira", "Omar Reyes", at("09:20"), "Seen.", { state: "answered" });
  const mine = comment("pr:8768:12:1", "pullRequest", "Noor Bakr", at("09:30"), "Why twice?", {
    state: "replyWaits",
    draft: draftOf("Once is enough.", { id: "d1" }),
  });
  const drafted = comment("jira:3", "jira", "Ida Holm", at("09:40"), "When?", {
    state: "replyWaits",
    draft: draftOf("On Friday.", { id: "d2", by: "Lead", role: "lead" }),
  });
  const fresh = comment("new:1", "jira", "You", null, "", {
    own: true,
    state: "replyWaits",
    draft: draftOf("One more thing.", { id: "d3" }),
  });
  const posting = { ...fresh, id: "new:2", draft: draftOf("Going out.", { id: "d4", postingMs: at("09:50") }) };
  const note = comment("note:1", "teamReview", "Reviewer", at("09:45"), "Guard it.", { role: "reviewer" });
  const built = (comments = [anna, told, mine, drafted, fresh, posting, note]) =>
    detailOf(card(52, { state: "building" }), { comments });
  const factory = () => table("building", [ask("first", "09:20", { blocks: [52] })]);

  it("lists the team's questions first, then what waits for the person's OK, then who asks", () => {
    expect(needsOf(factory(), 52, built()).map((n) => [n.kind, n.text, n.sub, n.blocking])).toEqual([
      ["question", "first?", "Blocks #52 until you answer", true],
      ["draft", "Your reply to Noor Bakr waits for your OK", "Not posted on the pull request yet", false],
      ["draft", "A reply to Ida Holm waits for your OK", "Not posted in Jira yet", false],
      ["draft", "Your comment waits for your OK", "Not posted in Jira yet", false],
      ["asks", "Anna Lind asks in Jira", "Not blocking", false],
    ]);
  });

  it("knows them only where the task was read, and says nothing on a board that only reads", () => {
    expect(needsOf(factory(), 52).map((n) => n.kind)).toEqual(["question"]);
    expect(needsOf(factory(), 50, built())).toEqual([]);
    expect(needsOf({ ...factory(), external: "inspect" }, 52, built())).toEqual([]);
  });

  it("opens a draft where it waits, and a comment with the answer begun", () => {
    const needs = needsOf(factory(), 52, built());
    const waits = needs[1]!;
    expect([waits.tip, waits.popup]).toEqual(["Open it in #52", false]);
    waits.run(document.body);
    expect(world.show).toHaveBeenLastCalledWith("pr:8768:12:1", 52);
    expect(useCommentBox.getState().boxes[52]).toBeUndefined();
    const asks = needs[4]!;
    expect([asks.tip, asks.words]).toEqual(["Does it hold at 23:00 too?", "Does it hold at 23:00 too?"]);
    asks.run(document.body);
    expect(world.show).toHaveBeenLastCalledWith("jira:1", 52);
    expect(useCommentBox.getState().boxes[52]).toEqual({ comment: "jira:1", mode: "reply" });
  });

  it("calls a task with a ticket by the ticket's key", () => {
    const named = { ...factory(), cards: [card(52, { state: "building", ticket: "CRT-733" })] };
    const needs = needsOf(named, 52, built());
    expect(needs[0]!.sub).toBe("Blocks CRT-733 until you answer");
    expect(needs[1]!.tip).toBe("Open it in CRT-733");
  });

  it("has the comment the Lead drafted for the task's ticket", () => {
    const linked = { ...factory(), cards: [card(52, { state: "building", ticket: "CRT-733" })], decisions: [] };
    const notes = { key: "CRT-733", draft: { text: "Done on Friday.", atMs: 7 }, draftingMs: null };
    const other = { ...notes, key: "CRT-1" };
    const needs = needsOf(
      { ...linked, tickets: [other, notes].map((n) => ({ ...n, touches: null, lookingMs: null })) },
      52,
    );
    expect(needs.map((n) => [n.key, n.kind, n.text, n.sub, n.tip])).toEqual([
      [
        "ticket:CRT-733:7",
        "draft",
        "The Lead's comment for CRT-733 waits for your OK",
        "Not posted in Jira yet",
        "Open CRT-733",
      ],
    ]);
    needs[0]!.run(document.body);
    expect(world.run).toHaveBeenLastCalledWith("factory.ticket.open", { key: "CRT-733" });
    const none = { ...linked, tickets: [{ ...notes, draft: null, touches: null, lookingMs: null }] };
    expect(needsOf(none, 52)).toEqual([]);
  });

  it("has the answer to the person's own comment on a pull request they review, not what others write there", () => {
    const review = sentReview();
    const board = tableForTwo({ cards: [review.card], decisions: [] });
    const needs = needsOf(board, review.card.id, review);
    expect(needs.map((n) => [n.key, n.kind, n.text, n.words])).toEqual([
      [
        "asks:pr:8790:311:2",
        "asks",
        "Noor Bakr replied to you on the pull request",
        "Good catch. It returns an empty list in the next push.",
      ],
    ]);
    needs[0]!.run(document.body);
    expect(useCommentBox.getState().boxes[review.card.id]).toEqual({ comment: "pr:8790:311:1", mode: "reply" });
    const [ida] = review.comments!;
    const open = { ...review, comments: [{ ...ida!, thread: "active" as const, state: "new" as const }] };
    expect(needsOf(board, review.card.id, open)).toEqual([]);
    const named = { ...open, comments: [{ ...open.comments[0]!, namesYou: true }] };
    expect(needsOf(board, review.card.id, named).map((n) => n.text)).toEqual(["Ida Holm asks on the pull request"]);
    // It is on one line here, so what Markdown means to draw goes.
    const text = "**Make `Place` say why** it refuses\r\n\r\nSee \\<reason\\>.";
    const marked = { ...open, comments: [{ ...named.comments[0]!, text }] };
    expect(needsOf(board, review.card.id, marked)[0]!.words).toBe("Make Place say why it refuses See <reason>.");
  });

  it("names whom the reply is to under the person's own comment, not its author", () => {
    const answer = { id: "r1", author: "Noor Bakr", role: null, atMs: at("09:35"), text: "Which one?", own: false };
    const asked = comment("pr:8790:1:1", "pullRequest", "You", at("09:30"), "Guard it.", {
      own: true,
      state: "replyWaits",
      replies: [answer],
      draft: draftOf("The first.", { id: "d5" }),
    });
    const alone = { ...asked, id: "pr:8790:2:1", replies: [], draft: draftOf("And here.", { id: "d6" }) };
    expect(needsOf(table("building", []), 52, built([asked, alone])).map((n) => n.text)).toEqual([
      "Your reply to Noor Bakr waits for your OK",
      "Your comment waits for your OK",
    ]);
  });

  it("follows the language while it is shown", async () => {
    function Kept({ factory, detail }: { factory: FactorySnapshot; detail: TaskDetail }) {
      const tx = useTx();
      const needs = useMemo(() => needsOf(factory, 52, detail, tx), [factory, detail, tx]);
      return <NeedsYou needs={needs} />;
    }
    render(<Kept factory={factory()} detail={built([mine, anna])} />);
    const rows = () => screen.getAllByRole("button").map((r) => r.textContent);
    const english = rows();
    try {
      await act(async () => void (await setLocale("zh")));
      expect(rows()).toEqual([
        "first?在你回答之前，#52 无法继续",
        "你给 Noor Bakr 的回复等待你确认尚未发布到拉取请求",
        "Anna Lind 在 Jira 中提问不阻塞工作",
      ]);
    } finally {
      await act(async () => void (await setLocale("en")));
    }
    expect(rows()).toEqual(english);
  });

  it("marks what waits for the person's OK as theirs to do", () => {
    render(<NeedsYou needs={needsOf(factory(), 52, built([mine, anna]))} />);
    const rows = screen.getAllByRole("button");
    expect(rows.map((r) => r.querySelector("i")!.className.includes("blocking"))).toEqual([true, true, false]);
    expect(rows[1]).not.toHaveAttribute("aria-haspopup");
  });
});

it("opens the page for the first work in a repository, from every task that waits for it", () => {
  const asked = ask("first", "09:00", { kind: "firstWork", blocks: [52, 47] });
  const factory = table("planned", [asked]);
  for (const task of [52, 47]) {
    const [need] = needsOf(factory, task);
    expect(need).toMatchObject({ popup: false, blocking: true });
    need!.run(document.body);
    expect(world.run).toHaveBeenLastCalledWith("factory.task.open", { task });
  }
});

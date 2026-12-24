import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { OwnWork, TaskCard } from "@/platform/ipc";
import { card, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { linkTo } from "./mentions";
import {
  aboutTask,
  namedOnce,
  nameOf,
  namesTask,
  plainNames,
  taskName,
  taskTitle,
  titleBeside,
  useTaskName,
  withNames,
} from "./names";

const mirror = (key: string): NonNullable<TaskCard["mirror"]> => ({
  kind: "assigned",
  key,
  status: "To Do",
  category: "new",
  issueType: null,
  assignee: null,
  updated: null,
  pullRequests: [],
});

const own = (over: Partial<OwnWork>): OwnWork => ({
  kind: "branch",
  label: "",
  branch: null,
  commit: null,
  commits: 0,
  uncommitted: 0,
  lastMs: null,
  session: null,
  agent: null,
  pullRequest: null,
  url: null,
  threads: 0,
  author: null,
  asksReview: false,
  ...over,
});

const review: NonNullable<TaskCard["review"]> = {
  pullRequest: 8790,
  author: "Noor Bakr",
  url: "https://git.example.org/pr/8790",
  stage: "drafted",
  drafted: 0,
  kept: 0,
  sent: 0,
  open: 0,
  replied: 0,
  vote: null,
  state: "open",
};

const late = card(52, { title: "Refuse orders after closing", ticket: "ORD-733" });
const staff = card(53, { title: "Staff view of the day" });
const factory = {
  cards: [
    late,
    staff,
    card(45, { external: { provider: "Jira", label: "ORD-741", url: null, state: null, pending: null } }),
    card(60, { mirror: mirror("ORD-7331") }),
    card(61, { review, ticket: "ORD-733" }),
    card(62, { own: own({ branch: "guest-notes", pullRequest: 8791 }) }),
    card(63, { external: { provider: "github", label: "#1044", url: null, state: null, pending: null } }),
  ],
  setAside: [card(39, { title: "Gift cards", ticket: "ORD-690" })],
};

afterEach(() => useFactory.setState({ factory: undefined }));

describe("the name of a card", () => {
  it.each([
    [52, "ORD-733"],
    [45, "ORD-741"],
    [60, "ORD-7331"],
    [61, "PR 8790"],
    [62, "guest-notes"],
    [53, "#53"],
    [63, "#63"],
    [39, "ORD-690"],
    [999, "#999"],
  ])("calls #%i %s", (id, name) => expect(taskName(id, factory)).toBe(name));

  it("names work of the person's own by its pull request where it is one, and by its number without either", () => {
    const named = (over: Partial<OwnWork>) => nameOf(card(64, { own: own(over) }));
    expect(named({ kind: "pullRequest", branch: "guest-notes", pullRequest: 8791 })).toBe("PR 8791");
    expect(named({ kind: "conversation", pullRequest: 8791 })).toBe("PR 8791");
    expect(named({ kind: "conversation" })).toBe("#64");
  });

  it("tells two conversations without a branch apart, also under one title", () => {
    const talk = (id: number) =>
      card(id, { title: "Waiting list", own: own({ kind: "conversation", label: "Waiting list" }) });
    const both = { cards: [talk(64), talk(65)], setAside: [] };
    expect([taskName(64, both), taskName(65, both)]).toEqual(["#64", "#65"]);
    expect(taskTitle(talk(64))).toBe("#64 Waiting list");
  });

  it("calls every card of a Jira issue by its key alone", () => {
    const second = card(57, { ticket: "ORD-733", title: "Say when the shop opens again" });
    const both = { cards: [second, ...factory.cards], setAside: [] };
    expect([taskName(52, both), taskName(57, both)]).toEqual(["ORD-733", "ORD-733"]);
    expect(taskTitle(second)).toBe("ORD-733 Say when the shop opens again");
  });

  it.each([
    ["ORD-733 Refuse orders", "Refuse orders"],
    ["Refuse orders (ORD-733)", "Refuse orders"],
    ["ORD-7331 comes first", "ORD-7331 comes first"],
  ])("says the key of “%s” once", (title, rest) => {
    expect(titleBeside({ ...late, title })).toBe(rest);
    expect(taskTitle({ ...late, title })).toBe(`ORD-733 ${rest}`);
  });

  it("keeps a title that is the name, and a number that is a word of a title", () => {
    const bare = { ...late, title: "ORD-733" };
    expect([titleBeside(bare), taskTitle(bare)]).toEqual(["ORD-733", "ORD-733"]);
    expect(titleBeside({ ...staff, title: "#53 on the menu" })).toBe("#53 on the menu");
  });

  it("leads a sentence with the name unless it has it", () => {
    expect(aboutTask("ORD-733", "Add the file?")).toBe("ORD-733 Add the file?");
    expect(aboutTask("ORD-733", "May ORD-733 add the file?")).toBe("May ORD-733 add the file?");
    expect(aboutTask("ORD-733", "After ORD-7331?")).toBe("ORD-733 After ORD-7331?");
  });

  it.each([
    ["ORD-733", true],
    ["ORD-733 is ready", true],
    ["Is it ready (ORD-733)?", true],
    ["See [ORD-733]", true],
    ["Ready: ORD-733.", true],
    ["XORD-733 is ready", false],
    ["1ORD-733 is ready", false],
    ["OLD-ORD-733 is ready", false],
    ["ORD-7331 is ready", false],
    ["ORD-733-a is ready", false],
  ])("finds the name in “%s” only as a word of its own", (text, there) => {
    useFactory.setState({ factory: tableForTwo({ cards: [late], setAside: [] }) });
    expect(namesTask(text, 52)).toBe(there);
    expect(aboutTask("ORD-733", text)).toBe(there ? text : `ORD-733 ${text}`);
  });

  it("drops only a second name that stands beside the same one", () => {
    const said = (text: string) => withNames(text, factory);
    expect(said("ORD-733 #52 waits")).toBe("ORD-733 waits");
    expect(said("(ORD-733 #52)")).toBe("(ORD-733)");
    expect(said("#52 (ORD-733) waits")).toBe("ORD-733 waits");
    expect(said("XORD-733 #52 waits")).toBe("XORD-733 ORD-733 waits");
    expect(said("OLD-ORD-733 #52 waits")).toBe("OLD-ORD-733 ORD-733 waits");
  });

  it("puts the title behind the name", () => {
    expect(taskTitle(late)).toBe("ORD-733 Refuse orders after closing");
    expect(taskTitle(staff)).toBe("#53 Staff view of the day");
  });

  it("follows the card in the store", () => {
    const { result } = renderHook(() => useTaskName(53));
    expect(result.current).toBe("#53");
    const linked = { ...staff, ticket: "ORD-750" };
    act(() => useFactory.setState({ factory: tableForTwo({ cards: [linked], setAside: [] }) }));
    expect(result.current).toBe("ORD-750");
    expect(taskName(53)).toBe("ORD-750");
    expect(withNames("#53 waits.")).toBe("ORD-750 waits.");
  });
});

describe("names in a sentence", () => {
  const named = (text: string) => withNames(text, factory);

  it("puts names in place of known numbers", () => {
    expect(named("#52, #53 and #39: (#61) waits for #52.")).toBe(
      "ORD-733, #53 and ORD-690: (PR 8790) waits for ORD-733.",
    );
    expect(named("等待#52。")).toBe("等待ORD-733。");
  });

  it.each([
    ["a number nobody knows", "#1044 is still open."],
    ["code", "Run `git log #52` first."],
    ["a block of code", "```\n#52\n```"],
    ["a block of code that does not end", "Look:\n```\n#52"],
    ["the way to a message", `See ${linkTo(52, "a1")}.`],
    ["a heading", "## About #52"],
    ["a number of another tracker", "GitHub #52, shop#52, https://git.example.org/#52 and PR #52"],
    ["a colour", "#52aabb"],
    ["a key", "ORD-7331 comes after ORD-733."],
  ])("leaves %s alone", (_, text) => expect(named(text)).toBe(text));

  it("still names the numbers beside code and under a heading", () => {
    expect(named("# Notes\n`#52` is #52")).toBe("# Notes\n`#52` is ORD-733");
  });

  it("changes nothing the second time", () => {
    const both = { cards: [...factory.cards, card(57, { ticket: "ORD-733" })], setAside: [] };
    const once = withNames("#57 follows #52", both);
    expect(once).toBe("ORD-733 follows ORD-733");
    expect(withNames(once, both)).toBe(once);
  });

  it.each([
    ["ORD-733 #52 waits.", "ORD-733 waits."],
    ["#52 (ORD-733) waits.", "ORD-733 waits."],
    ["ORD-733 (#52) waits.", "ORD-733 waits."],
    ["#52 ORD-733: Refuse orders is done.", "ORD-733: Refuse orders is done."],
    ["#52 ORD-7331 waits.", "ORD-733 ORD-7331 waits."],
  ])("says a key once in “%s”", (text, said) => expect(named(text)).toBe(said));

  it("leaves everything alone without a factory", () => {
    expect(withNames("#52 waits", null)).toBe("#52 waits");
  });
});

it("finds a task in a text by its number or its ticket, and nothing that only begins like it", () => {
  const f = tableForTwo();
  useFactory.setState({ factory: { ...f, cards: [{ ...card(5), ticket: "ORD-73" }] } });
  for (const text of ["Look at #5.", "ORD-73 is ready", "(ord-73)"]) expect(namesTask(text, 5)).toBe(true);
  for (const text of ["#52", "ORD-733", "fix/ORD-73-late", ""]) expect(namesTask(text, 5)).toBe(false);
});

describe("one thing under its key and its number", () => {
  it.each([
    ["Ida Holm commented on ORD-733; it is on #52.", "Ida Holm commented on ORD-733."],
    ["ORD-733 was raised, which is on #52, so it goes first.", "ORD-733 was raised, so it goes first."],
    ["Look at ORD-733 and it is now on task #52", "Look at ORD-733"],
    // Another task, or one that was not named right before, is said.
    ["ORD-733 waits; it is on #53.", "ORD-733 waits; it is on #53."],
    ["ORD-733 blocks ORD-900; it is on #52.", "ORD-733 blocks ORD-900; it is on ORD-733."],
    ["ORD-733 is late; it is on #52 that we wait.", "ORD-733 is late; it is on ORD-733 that we wait."],
  ])("says it once in “%s”", (text, said) => {
    expect(withNames(text, factory)).toBe(said);
    expect(withNames(namedOnce(text, factory), factory)).toBe(said);
  });

  it("changes nothing without a factory", () =>
    expect(namedOnce("ORD-733; it is on #52.", null)).toBe("ORD-733; it is on #52."));
});

it("has no marks of code or bold where only plain words are shown", () => {
  expect(plainNames("Add `opensAt` to **#52** and `POST /orders`?", factory)).toBe(
    "Add opensAt to ORD-733 and POST /orders?",
  );
  expect(plainNames("a ` alone stays", null)).toBe("a ` alone stays");
});

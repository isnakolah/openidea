import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message, TaskDetail } from "@/platform/ipc";
import { tableForTwo } from "../sample/table";
import { holdDecision, task41, task47, task50 } from "../sample/task-others";
import { say } from "../sample/task-parts";
import { task42 } from "../sample/task42";
import { at, lead } from "../sample/people";
import { ticketIn } from "../shared/decide";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { registerTaskSubView } from "../task/taskViews";
import { rowsOf } from "./rows";
import { factorySource } from "./source";
import { asksBack, standing, talkOf } from "./talk";
import { leadViews, taskViews } from "./views";

vi.mock("@/platform/actions", async (load) => ({
  ...(await load<object>()),
  getAction: (id: string) => (id === "game.place" || id === "browser.show" ? {} : undefined),
}));

const NAMES = /Builder|Tester|Designer/;
beforeEach(() => {
  setNow(at("10:10"));
  useFactory.setState({ ...useFactory.getInitialState(), factory: tableForTwo() }, true);
});

describe("the list", () => {
  it("has the Lead with its tasks, what needs the person first, and nobody of the team", () => {
    const rows = rowsOf(tableForTwo());
    expect(rows.find((r) => r.key === "lead")).toBeDefined();
    const asking = tableForTwo()
      .cards.filter((c) => c.state === "needsYou")
      .map((c) => `task:${c.id}`);
    expect(rows.filter((r) => r.group === "needs").map((r) => r.key)).toEqual(expect.arrayContaining(asking));
    for (const r of rows) expect(`${r.title} ${r.note ?? ""} ${r.end ?? ""}`).not.toMatch(NAMES);
  });

  it("writes to the Lead and to nobody else", () => {
    expect(factorySource.recipients!().map((r) => r.title)).toEqual(["Lead"]);
  });
});

describe("the views of the whole project", () => {
  it("end where the product runs: the game for a game, else the browser", () => {
    const last = (surface: string) => leadViews(surface).at(-1)!.title;
    expect([last("game"), last("browser"), last("terminal")]).toEqual(["Game", "Browser", "Browser"]);
  });
});

describe("the views of a task", () => {
  const of = (detail: TaskDetail, factory = tableForTwo()) => {
    const members = factory.members.map((m) => detail.people.find((p) => p.name === m.name) ?? m);
    return taskViews({ factory: { ...factory, members }, card: detail.card, detail }).map((v) => v.title);
  };

  it("are the page alone before it is started", () => {
    expect(of(task47())).toEqual(["Overview"]);
  });

  it("are the page, the live work and what the other areas show of it while it is made", () => {
    const off = registerTaskSubView({ id: "changes", render: () => null });
    expect(of(task42("10:10"))).toEqual(["Overview", "Live", "Changes"]);
    off();
  });

  it("have no live work once it is done", () => {
    expect(of(task41())).toEqual(["Overview"]);
  });

  it("have the place where it is played, for what is played", () => {
    const factory = tableForTwo();
    expect(of(task42("10:10"), { ...factory, kind: { ...factory.kind, surface: "game" } })).toContain("Play");
  });

  it("always begin with the page", () => {
    expect(factorySource.first("task:42")).toBe("overview");
  });
});

describe("the conversation", () => {
  const talk = (messages: Message[], about: number | null = 42) => talkOf(messages, [], [lead], about);

  it("leaves out what the team says to each other", () => {
    const messages = [
      say("a", "Builder-1", "10:00", "@Tester-1 Try it."),
      say("b", "Tester-1", "10:01", "It jumps."),
      say("c", "Lead", "10:02", "The page jumps when the keyboard opens. I am putting that right.", { kind: "told" }),
    ];
    expect(talk(messages).map((l) => l.id)).toEqual(["c"]);
  });

  it("leaves out what the Lead answers the factory itself", () => {
    const messages = [
      say("a", "Factory", "10:00", "The plan is approved.", { task: null }),
      say("b", "Lead", "10:01", "Two tasks, closed with finishGoal.", { task: null, replyTo: "a" }),
      say("c", "Lead", "10:02", "I start with the menu.", { task: null }),
    ];
    expect(talk(messages, null).map((l) => l.id)).toEqual(["c"]);
  });

  it("has the person's own words and the Lead's answer to them", () => {
    const messages = [
      say("a", "You", "10:00", "@Lead Is it done?"),
      say("b", "Lead", "10:01", "Nearly.", { replyTo: "a" }),
    ];
    expect(talk(messages).map((l) => l.kind !== "answered" && [l.kind, l.text])).toEqual([
      ["you", "Is it done?"],
      ["them", "Nearly."],
    ]);
  });

  it("keeps a settled question with the words it was settled with", () => {
    const { messages } = task50();
    const settled = { ...holdDecision, state: "answered" as const, answer: "own" };
    const words = say("w", "You", "10:20", "Only for groups of six.", { decision: settled.id, task: 50 });
    const lines = talkOf([...messages.filter((m) => m.author !== "You"), words], [settled], [lead], 50);
    expect(lines.find((l) => l.kind === "answered")).toMatchObject({ answer: "Only for groups of six." });
  });

  it("is never empty on a task", () => {
    expect(standing(task47().card)).toBe("I haven't started on this yet.");
    expect(standing(task41().card)).toMatch(/This is done/);
  });

  it("tells a question back from an answer", () => {
    expect(["What does it cost?", "Yes, but only on Mondays."].map(asksBack)).toEqual([true, false]);
  });
});

describe("a ticket's key in an answer", () => {
  it("is the whole answer in any case, or named in it", () => {
    expect(ticketIn(" crt-719 ")).toBe("CRT-719");
    expect(ticketIn("It is for CRT-719, I think")).toBe("CRT-719");
    expect(ticketIn("no idea, sorry")).toBeNull();
  });
});

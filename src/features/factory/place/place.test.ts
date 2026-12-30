import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Decision, Message, Setup, TaskCard, TaskDetail } from "@/platform/ipc";
import { decision, gameKind, tableForTwo, webKind } from "../sample/table";
import { task41, task47 } from "../sample/task-others";
import { say } from "../sample/task-parts";
import { task42 } from "../sample/task42";
import { at, lead } from "../sample/people";
import { viewOf } from "../board/view";
import { setNow } from "../shared/format";
import { useSetup } from "../setup/store";
import { pickAgent, provideNotificationService, registerAgentSource, useAgentPlace } from "@/workbench/contributions";
import { notificationServiceImpl } from "@/workbench/notificationStore";
import * as store from "../store";
import { useFactory } from "../store";
import { registerTaskSubView } from "../task/taskViews";
import { rowsOf } from "./rows";
import { factorySource } from "./source";
import { passedBy, talkOf } from "./talk";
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

  it("says where each task is with the state the board has, beside what its agent does", () => {
    const f = tableForTwo();
    const cards = f.cards.map((c) => (c.state === "testing" ? { ...c, checksFailed: 1 } : c));
    const rows = rowsOf({ ...f, cards });
    const kinds = { building: "progress", testing: "failed", done: "done" } as const;
    let seen = 0;
    for (const card of cards) {
      const row = rows.find((r) => r.key === `task:${card.id}`);
      if (row?.group === "needs" || !row) continue;
      seen++;
      expect(row.state?.kind).toBe(kinds[card.state as keyof typeof kinds]);
    }
    expect(seen).toBeGreaterThan(1);
    // The Lead and what asks you are no state of a task: their own marks say it.
    expect(rows.filter((r) => (r.group === "needs" || r.key === "lead") && r.state)).toEqual([]);
  });

  it("leaves out tickets that only show how they stand in Jira", () => {
    const f = tableForTwo();
    const mirror = { kind: "following", key: "ORD-806" } as TaskCard["mirror"];
    const shown = { ...f, cards: f.cards.map((c) => (c.state === "building" ? { ...c, mirror } : c)) };
    const building = f.cards.filter((c) => c.state === "building").map((c) => `task:${c.id}`);
    expect(building).not.toEqual([]);
    expect(rowsOf(shown).filter((r) => r.group === "now" && building.includes(r.key))).toEqual([]);
  });

  it("calls a task by the key of its ticket", () => {
    const f = tableForTwo();
    const cards = f.cards.map((c) => (c.state === "building" ? { ...c, ticket: `ORD-${c.id}` } : c));
    const building = cards.filter((c) => c.state === "building");
    const titles = rowsOf({ ...f, cards }).map((r) => r.title);
    expect(titles).toEqual(expect.arrayContaining(building.map((c) => `ORD-${c.id} ${c.title}`)));
    useFactory.setState({ factory: { ...f, cards } });
    expect(factorySource.tabTitle!(`task:${building[0]!.id}`)).toBe(`ORD-${building[0]!.id} ${building[0]!.title}`);
  });

  it("says why a task can't be opened by the key of its ticket", async () => {
    const f = tableForTwo();
    const { id } = f.cards[0]!;
    const cards = f.cards.map((c) => (c.id === id ? { ...c, ticket: "ORD-733" } : c));
    useFactory.setState({ factory: { ...f, cards } });
    vi.spyOn(store, "loadTask").mockRejectedValueOnce(new Error(`Nobody works on #${id} now.`));
    const notify = vi.fn();
    provideNotificationService({ notify });
    factorySource.onPick!(`task:${id}`);
    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Can't open ORD-733", body: "Nobody works on ORD-733 now." }),
      ),
    );
    provideNotificationService(notificationServiceImpl);
    vi.restoreAllMocks();
  });

  it("has only the Lead while a factory is set up, and nothing without that", () => {
    useFactory.setState({ factory: null });
    expect([factorySource.rows(), factorySource.home!(), factorySource.owns("lead")]).toEqual([[], null, false]);
    useSetup.setState({ setup: { id: "setup-1", reading: true } as Setup });
    expect(factorySource.rows()).toMatchObject([{ key: "lead", mark: "working", note: "only reads until you start" }]);
    expect([factorySource.home!(), factorySource.owns("lead"), factorySource.owns("task:42")]).toEqual([
      "lead",
      true,
      false,
    ]);
    useSetup.setState(useSetup.getInitialState(), true);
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

  it("follow the kind of a started factory; one it no longer has leaves the board", () => {
    const off = registerAgentSource(factorySource);
    const ids = () => factorySource.views("lead").map((v) => v.id);
    try {
      useFactory.setState({ factory: tableForTwo({ kind: gameKind }) });
      expect(ids()).toContain("game");
      expect(factorySource.takes({ kind: "game", key: "game" })).toBe(true);
      useAgentPlace.setState({ views: { lead: "game" } });

      useFactory.setState({ factory: tableForTwo({ kind: webKind }) });
      expect(ids()).not.toContain("game");
      expect(factorySource.takes({ kind: "game", key: "game" })).toBe(false);
      pickAgent("lead");
      expect(useAgentPlace.getState().views.lead).toBe("board");
    } finally {
      off();
      useAgentPlace.setState(useAgentPlace.getInitialState(), true);
    }
  });

  it("begin at the board when what was kept is no view", () => {
    localStorage.setItem("openidea.factory.board.once-a-game", JSON.stringify({ view: "game" }));
    expect(viewOf("once-a-game").view).toBe("board");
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

  it("are the page and what the other areas show of it while it is made", () => {
    const off = registerTaskSubView({ id: "changes", render: () => null });
    expect(of(task42("10:10"))).toEqual(["Overview", "Changes"]);
    off();
  });

  it("are the page alone once it is done", () => {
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
  const whole = { task: null };
  const talk = (messages: Message[], decisions: Decision[] = []) => talkOf(messages, decisions, [lead]);

  it("leaves out what the team says to each other", () => {
    const messages = [
      say("a", "Builder-1", "10:00", "@Tester-1 Try it.", whole),
      say("b", "Tester-1", "10:01", "It jumps.", whole),
      say("c", "Lead", "10:02", "The page jumps when the keyboard opens. I am putting that right.", { kind: "told" }),
    ];
    expect(talk(messages).map((l) => l.id)).toEqual(["c"]);
  });

  it("leaves what is answered on a task to its activity", () => {
    const messages = [
      say("a", "Lead", "10:01", "Because of the keyboard.", { kind: "told", task: 42, replyTo: "x" }),
      say("b", "Lead", "10:02", "#42 is done.", { kind: "told", task: 42 }),
    ];
    expect(talk(messages).map((l) => l.id)).toEqual(["b"]);
  });

  it("leaves out what the Lead answers the factory itself", () => {
    const messages = [
      say("a", "Factory", "10:00", "The plan is approved.", whole),
      say("b", "Lead", "10:01", "Two tasks, closed with finishGoal.", { ...whole, replyTo: "a" }),
      say("c", "Lead", "10:02", "I start with the menu.", whole),
    ];
    expect(talk(messages).map((l) => l.id)).toEqual(["c"]);
  });

  it("has the person's own words and the Lead's answer to them", () => {
    const messages = [
      say("a", "You", "10:00", "Is it done?", whole),
      say("b", "Lead", "10:01", "Nearly.", { ...whole, replyTo: "a" }),
    ];
    expect(talk(messages).map((l) => [l.kind, l.id])).toEqual([
      ["you", "a"],
      ["them", "b"],
    ]);
  });

  it("has a question once it is settled, with the words it was settled with", () => {
    const asked = decision("d", "Publish it?", at("10:10"));
    const messages = [
      say("q", "Lead", "10:10", "Publish it?", { ...whole, kind: "decision", decision: "d" }),
      say("w", "You", "10:20", "Only on Monday.", { ...whole, decision: "d" }),
    ];
    expect(talk(messages, [asked])).toEqual([]);
    expect(talk(messages, [{ ...asked, state: "answered", answer: "own" }])).toMatchObject([
      { kind: "answered", question: "Publish it?", answer: "Only on Monday." },
    ]);
  });

  it("puts what was handed over under the answer, and under the message until there is one", () => {
    const passed = [{ task: 50, to: "builder" as const, message: "k" }];
    const asked = say("a", "You", "10:00", "tell #50 that cash stays", { ...whole, passed });
    const answer = say("b", "Lead", "10:01", "I did.", { ...whole, replyTo: "a" });
    expect([...passedBy(talk([asked]))]).toEqual([["a", passed]]);
    expect([...passedBy(talk([asked, answer]))]).toEqual([["b", passed]]);
  });
});

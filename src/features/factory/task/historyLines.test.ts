import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JiraActivity, TaskCard, TaskDetail, TicketMove } from "@/platform/ipc";
import * as links from "@/platform/openUrl";
import { pullRequest } from "../sample/activity";
import { at } from "../sample/people";
import { CANCEL, cancelBrief, splitOrders } from "../sample/repos";
import { card, decision, leadChange } from "../sample/table";
import { candidate, detailOf } from "../sample/task-parts";
import { ticketScenes } from "../sample/ticket";
import { decisionText, decisionWords } from "../shared/decisionWords";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { sheetOf } from "./commit/__tests__/testSheet";
import { leftOutIn } from "./commit/sheet";
import { historyLines } from "./historyLines";
import { YOU } from "./jiraHistory";
import * as views from "./taskViews";

const ISSUE = "https://jira.example.test/browse/CRT-733";
const event = (kind: JiraActivity["kind"], time: string, over: Partial<JiraActivity> = {}): JiraActivity => ({
  kind,
  author: "Ida Holm",
  at: new Date(at(time)).toISOString(),
  from: null,
  to: null,
  text: null,
  url: ISSUE,
  ...over,
});
const moved = (time: string, to: string, over: Partial<TicketMove> = {}): TicketMove => ({
  from: null,
  to,
  by: "you",
  who: null,
  atMs: at(time),
  ...over,
});
const task = (over: Partial<TaskDetail> = {}, on: Partial<TaskCard> = {}) => ({
  kind: "task" as const,
  detail: detailOf(card(52, { state: "building", ticket: "CRT-733", ...on }), over),
});
const told = (over: Partial<TaskDetail>, jira: JiraActivity[] = [], on: Partial<TaskCard> = {}) =>
  historyLines(task(over, on), jira).map((l) => [l.who, l.text]);
const said = (event: JiraActivity) => told({}, [event])[0];

beforeEach(() => setNow(at("15:40")));
afterEach(() => {
  vi.restoreAllMocks();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
});

describe("what Jira tells", () => {
  it("says every kind of change with who made it", () => {
    expect(said(event("created", "09:14"))).toEqual(["Ida Holm", "Ticket created"]);
    expect(said(event("priority", "09:15", { from: "Medium", to: "High", author: "Noor Bakr" }))).toEqual([
      "Noor Bakr",
      "Priority Medium → High",
    ]);
    expect(said(event("assignee", "09:16", { to: "Sam Okoro" }))![1]).toBe("Assigned to **Sam Okoro**");
    expect(said(event("assignee", "09:16", { from: "Sam Okoro" }))![1]).toBe("Assigned to nobody");
    expect(said(event("status", "09:17", { from: "To Do", to: "In Progress" }))).toEqual([
      "Ida Holm",
      "Jira To Do → In Progress",
    ]);
    expect(said(event("sprint", "09:18", { to: "Sprint 31" }))![1]).toBe("Added to **Sprint 31**");
    expect(said(event("fixVersion", "09:19", { to: "2.4" }))![1]).toBe("Fix version **2.4** set");
    expect(said(event("description", "09:20"))![1]).toBe("Description changed");
    expect(said(event("criteria", "09:21"))![1]).toBe("Acceptance criteria changed");
    expect(said(event("attachment", "09:22", { to: "hours.png" }))![1]).toBe("Attached **hours.png**");
    expect(said(event("attachment", "09:22", { from: "hours.png" }))![1]).toBe("Removed the file **hours.png**");
    expect(said(event("link", "09:23", { to: "CRT-806" }))![1]).toBe("Linked to **CRT-806**");
    expect(said(event("link", "09:23", { from: "CRT-806" }))![1]).toBe("No longer linked to **CRT-806**");
  });

  it("says what happened to the sprint, not every sprint it was ever in", () => {
    const sprint = (from: string | null, to: string | null) => said(event("sprint", "09:18", { from, to }))?.[1];
    expect(sprint("Sprint 8, Sprint 9", "Sprint 8, Sprint 9, Sprint 10")).toBe("Added to **Sprint 10**");
    expect(sprint("Sprint 8, Sprint 9", "Sprint 8, Sprint 10")).toBe("Moved from **Sprint 9** to **Sprint 10**");
    expect(sprint("Sprint 8, Sprint 9", "Sprint 8")).toBe("Taken out of **Sprint 9**");
    expect(sprint("Sprint 9", "Sprint 9")).toBeUndefined();
    // Where it came through several, the last one counts; the others are in the tooltip.
    const carried = event("sprint", "09:18", { from: "Sprint 29, Sprint 30", to: "Sprint 31" });
    expect(historyLines(task(), [carried])[0]).toMatchObject({
      text: "Carried over to **Sprint 31**",
      detail: "Before: Sprint 29, Sprint 30",
    });
  });

  it("marks what it was and what it is now", () => {
    const [line] = historyLines(task(), [event("status", "09:17", { from: "To Do", to: "In Progress" })]);
    expect(line!.change).toMatchObject({
      what: "Jira",
      from: "To Do",
      to: "In Progress",
      was: "todo",
      mark: "progress",
    });
    expect(historyLines(task(), [event("priority", "09:17", { to: "High" })])[0]!.change?.mark).toBeUndefined();
  });

  it("speaks to the person of what they did, and of nobody where Jira does not say who", () => {
    expect(said(event("created", "09:14", { author: YOU }))).toEqual(["You", "Ticket created"]);
    expect(said(event("assignee", "09:15", { to: YOU }))![1]).toBe("Assigned to **you**");
    expect(said(event("description", "09:16", { author: YOU }))![1]).toBe("Description changed");
    expect(said(event("created", "09:14", { author: null }))).toEqual(["", "Ticket created"]);
    expect(said(event("priority", "09:15", { from: "Low", to: "High", author: null }))).toEqual([
      "",
      "Priority Low → High",
    ]);
  });

  it("leaves out comments, and what has no time that can be read", () => {
    expect(told({}, [event("comment", "09:14"), event("description", "09:15", { at: "lately" })])).toEqual([]);
  });

  it("opens what happened in Jira", () => {
    const open = vi.spyOn(links, "openExternalUrl").mockResolvedValue(undefined as never);
    historyLines(task(), [event("priority", "09:14", { to: "High" })])[0]!.open!();
    expect(open).toHaveBeenCalledWith(ISSUE);
  });
});

describe("a move of the ticket", () => {
  const inJira = (time: string, over: Partial<JiraActivity> = {}) =>
    event("status", time, { from: "To Do", to: "In Progress", ...over });

  it("is told once when the record and Jira both know it", () => {
    const lines = historyLines(task({ ticketMoves: [moved("14:06", "In progress")] }), [inJira("14:07")]);
    expect(lines.map((l) => [l.who, l.text, l.atMs])).toEqual([
      ["You", "Jira To Do → In progress from here", at("14:06")],
    ]);
  });

  it("is told twice when it was made twice", () => {
    const again = [inJira("14:06"), inJira("14:10")];
    expect(told({ ticketMoves: [moved("14:06", "In Progress")] }, again)).toEqual([
      ["Ida Holm", "Jira To Do → In Progress"],
      ["You", "Jira To Do → In Progress from here"],
    ]);
  });

  it("made elsewhere stands where Jira has it, not where it was noticed", () => {
    const lines = historyLines(task({ ticketMoves: [moved("15:00", "In Progress", { by: "outside" })] }), [
      inJira("14:06"),
    ]);
    expect(lines.map((l) => [l.who, l.text, l.atMs])).toEqual([["Ida Holm", "Jira To Do → In Progress", at("14:06")]]);
  });

  it("says what is known without Jira, and names nobody it does not know", () => {
    expect(
      told({
        ticketMoves: [
          moved("14:06", "In Progress", { by: "outside" }),
          moved("14:52", "In Review", { by: "lead", from: "In Progress" }),
        ],
      }),
    ).toEqual([
      ["Lead", "Jira In Progress → In Review"],
      ["", "Jira In Progress"],
    ]);
  });

  it("is read from the Lead's changes where a host kept no moves", () => {
    const step = leadChange("move", at("14:06"), "Moved CRT-733", "It is being built.", {
      ticket: { key: "CRT-733", from: "To Do", to: "In Progress" },
    });
    expect(told({ changes: [step] })).toEqual([["Lead", "Jira To Do → In Progress"]]);
    expect(told({ changes: [step], ticketMoves: [moved("14:06", "In Progress", { by: "lead" })] })).toHaveLength(1);
  });
});

describe("what the record tells", () => {
  it("says that the ticket was linked by itself, and why", () => {
    const linked = (what: string, over = {}) => leadChange(what, at("14:04"), what, "CRT-733 · Late orders", over);
    expect(told({ changes: [linked("Linked CRT-733 (named in its title)")] })).toEqual([
      ["Lead", "Linked **CRT-733** by itself: named in its title"],
    ]);
    expect(told({ changes: [linked("Linked CRT-733")] })[0]![1]).toBe("Linked **CRT-733** by itself");
    expect(told({ changes: [linked("Linked CRT-733", { undone: true })] })[0]![1]).toBe(
      "Linked **CRT-733** by itself, taken back since",
    );
    // Work on the ticket is no link of the task's.
    expect(told({ changes: [linked("Linked CRT-733 to the branch `fix/a` (its branch names it)")] })).toEqual([]);
  });

  it("follows the task over the board, without its waits", () => {
    const moves: TaskDetail["moves"] = [
      { state: "planned", atMs: at("14:02") },
      { state: "building", atMs: at("14:06") },
      { state: "needsYou", atMs: at("14:20") },
      { state: "building", atMs: at("14:25") },
      { state: "testing", atMs: at("14:32") },
      { state: "review", atMs: at("14:52") },
      { state: "done", atMs: at("15:31") },
    ];
    const landing = { version: 8, commit: "9ab10c2", branch: "main", atMs: at("15:31") } as TaskDetail["landing"];
    const candidates = [candidate("A", 1, "2b90f3c", "Builder-1", "14:31", 3, 26, 1)];
    expect(told({ moves, landing, candidates })).toEqual([
      ["", "Status In review → Done version 8"],
      ["", "Merged into `main`"],
      ["", "Status Testing → In review"],
      ["Builder", "Status Building → Testing"],
      ["", "Status Planned → Building"],
    ]);
  });

  it("says where the work is done, and stays honest once the folder is gone", () => {
    const branch = "fix/CRT-733-refuse-late-orders";
    const workspace = { state: "ready", path: "/work/orders/CRT-733", branch, note: null, running: null } as const;
    expect(told({ workspaceMs: at("14:06"), workspace })).toEqual([
      ["Lead", `Worktree **CRT-733** created on \`${branch}\``],
    ]);
    expect(told({ workspaceMs: at("14:06"), workspace: { ...workspace, state: "reclaimed", path: null } })[0]![1]).toBe(
      `Worktree created on \`${branch}\``,
    );
    expect(told({ workspaceMs: null, workspace })).toEqual([]);
  });

  it("counts the commits, their files and what was left out", () => {
    const file = (path: string) => ({ path, from: null, state: "modified" as const, added: 3, removed: 1 });
    const commit = (id: string, ...paths: string[]) => ({
      commit: id,
      subject: `Commit ${id}`,
      body: null,
      files: paths.map(file),
      pushed: false,
    });
    const sheet = {
      state: "ready",
      candidate: "A",
      commits: [commit("2b90f3c", "a.cs", "b.cs"), commit("7c1e04d", "b.cs", "c.cs")],
      left: [],
      sorting: [],
      adding: [],
      decision: null,
      note: null,
      undo: null,
      pushed: false,
      atMs: at("14:33"),
    } as NonNullable<TaskDetail["sheet"]>;
    const left = (reason: "made" | "eitherWay") => ({
      file: file(`${reason}.txt`),
      reason,
      why: "Nobody needs it.",
      by: null,
      secrets: [],
      decision: null,
      canDiscard: true,
      movedTo: null,
    });
    const show = vi.spyOn(views, "openTaskSubView").mockResolvedValue(undefined);
    const [line] = historyLines(task({ sheet }), []);
    expect([line!.who, line!.text]).toEqual(["Committer", "**2 commits**, 3 files. Nothing left out"]);
    line!.open!();
    expect(show).toHaveBeenCalledWith(52, "changes");
    expect(told({ sheet: { ...sheet, left: [left("made"), left("eitherWay")] } })[0]![1]).toBe(
      "**2 commits**, 3 files. 1 left out",
    );
    // What waits for an answer is neither in nor out.
    expect(told({ sheet: { ...sheet, left: [left("eitherWay")] } })[0]![1]).toBe("**2 commits**, 3 files");
    expect(told({ sheet: { ...sheet, commits: [] } })).toEqual([]);
    // A secret nobody decided about stands with what is left out, and is counted there.
    const sample = sheetOf();
    expect(told({ sheet: sample })[0]![1]).toContain(`${leftOutIn(sample)} left out`);
  });

  it("says how often it was sent back, in place of the way back on the board", () => {
    const tried = (letter: string, round: number, time: string, state: "returned" | "testing") =>
      candidate(letter, round, `${letter}0f3c`, "Builder-1", time, 1, 1, 1, { state });
    const round = (number: number, time: string) =>
      ({ number, askedMs: at(time), asked: [] }) as unknown as TaskDetail["rounds"][number];
    const lines = told({
      candidates: [
        tried("A", 1, "14:20", "returned"),
        tried("B", 2, "14:40", "returned"),
        tried("C", 3, "15:00", "testing"),
      ],
      rounds: [round(1, "14:05"), round(2, "14:36"), round(3, "14:50")],
      moves: [
        { state: "building", atMs: at("14:05") },
        { state: "testing", atMs: at("14:20") },
        { state: "building", atMs: at("14:36") },
        { state: "testing", atMs: at("14:40") },
      ],
    });
    expect(lines.map(([, text]) => text)).toEqual([
      "Sent back to the Builder, 2 times",
      "Status Building → Testing",
      "Sent back to the Builder, once",
      "Status Building → Testing",
      "Status Building",
    ]);
  });

  it("leaves out a return whose time nobody wrote down", () => {
    const back = candidate("A", 1, "2b90f3c", "Builder-1", "14:20", 1, 1, 1, { state: "returned" });
    expect(told({ candidates: [back] })).toEqual([]);
  });

  it("opens and merges the pull request", () => {
    const pr = { ...pullRequest, state: "merged" as const };
    const landing = { version: 8, commit: "9ab10c2", branch: "main", atMs: at("15:31") } as TaskDetail["landing"];
    expect(told({ landing }, [], { pullRequest: pr })).toEqual([
      ["", "Pull request 8768 Merged into `main`"],
      ["Lead", "Pull request 8768 Opened"],
    ]);
    // Merged outside, and nothing says when.
    expect(told({}, [], { pullRequest: pr })).toEqual([["Lead", "Pull request 8768 Opened"]]);
  });

  it("repeats what the person answered, by the words of the option", () => {
    const asked = decision("add", "Add `opensAt`?", at("15:03"), {
      task: 52,
      state: "answered",
      answeredMs: at("15:10"),
      answer: "add",
      options: [{ id: "add", label: "Add It", detail: null, recommended: true }],
    });
    const own = { ...asked, id: "own", answer: "Only for shops\nthat close late", answeredMs: at("15:12") };
    const waits = { ...asked, id: "waits", state: "waiting" as const, answer: null, answeredMs: null };
    expect(told({ decisions: [asked, own, waits] })).toEqual([
      ["You", "Answered **Only for shops**"],
      ["You", "Answered **Add It**"],
    ]);
  });

  it("puts what caused a move before it when both happened at once", () => {
    const moment = at("14:52");
    const moves: TaskDetail["moves"] = [
      { state: "testing", atMs: at("14:32") },
      { state: "review", atMs: moment },
    ];
    const lines = told({ moves }, [], { pullRequest: { ...pullRequest, openedMs: moment } });
    expect(lines.slice(0, 2).map(([, text]) => text)).toEqual([
      "Status Testing → In review",
      "Pull request 8768 Opened",
    ]);
  });
});

describe("the page of a ticket", () => {
  const dossier = ticketScenes.TicketFollow!().tickets!["CRT-806"]!;
  const page = { kind: "ticket" as const, key: "CRT-806", card: null, dossier };

  it("says when the ticket was made, and who only when Jira's history does", () => {
    expect(historyLines(page, []).map((l) => [l.who, l.text])).toEqual([["", "Ticket created"]]);
    expect(historyLines(page, [event("created", "09:14")]).map((l) => l.text)).toEqual(["Ticket created"]);
    expect(historyLines(page, [event("created", "09:14")])[0]!.who).toBe("Ida Holm");
  });

  it("is empty when nothing is known", () => {
    expect(historyLines({ ...page, dossier: null }, [])).toEqual([]);
    expect(historyLines(task(), [])).toEqual([]);
  });
});

it("tells what the person said about a repository by its name", () => {
  const asked = (answer: string) =>
    told({
      decisions: [
        decision("first", "First work in payments. Let the team work there?", at("15:10"), {
          kind: "firstWork",
          repository: "payments",
          state: "answered",
          answer,
          answeredMs: at("15:12"),
        }),
      ],
    }).map(([, text]) => text);
  expect(asked("approve")).toContain("Let the team work in **payments**");
  expect(asked("refuse")).toContain("Not in **payments**");
});

it("says where the Lead placed a task, with its name only away from its page", () => {
  const change = leadChange("p", at("15:10"), "Placed CRT-840 in payments", "");
  const said = (message: string | null) => decisionText(decisionWords({ what: change.what, change, message }));
  expect(said(null)).toBe("Placed in payments");
  expect(said("m1")).toBe("Placed CRT-840 in payments");
});

describe("the brief", () => {
  const withBrief = (over: Parameters<typeof cancelBrief>[0]) => ({ brief: cancelBrief(over) }) as Partial<TaskDetail>;
  const [changes] = cancelBrief().rows;

  it("tells who approved it and into how many the task was divided", () => {
    expect(told(withBrief({}))).toContainEqual([YOU, "Approved the brief: **3 sub-tasks**"]);
    expect(told(withBrief({ rows: [changes!] }))).toContainEqual([YOU, "Approved the brief: **shared-contracts**"]);
  });

  it("tells that the Architect placed it by itself, and nothing while it waits", () => {
    const placed = { state: "started" as const, approvedMs: null, rows: [changes!] };
    expect(told(withBrief(placed)).map(([, text]) => text)).toContain("Placed in **shared-contracts** by itself");
    expect(told(withBrief({ state: "waits", approvedMs: null }))).toEqual(told({}));
  });

  it("says on a sub-task whose brief made it", () => {
    useFactory.setState({ factory: splitOrders() });
    const part = { partOf: CANCEL } as Partial<TaskCard>;
    expect(told({}, [event("created", "15:04")], part)).toContainEqual([
      "Ida Holm",
      "Ticket created from the brief of **CRT-820**",
    ]);
  });
});

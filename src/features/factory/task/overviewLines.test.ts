import { describe, expect, it } from "vitest";
import type {
  CommitSheet,
  HoldReason,
  JiraIssue,
  Message,
  Mirror,
  OwnWork,
  TaskCard,
  TaskDetail,
  TaskOverview,
} from "@/platform/ipc";
import {
  lateOrders,
  lateOrdersFailed,
  opensAt,
  orders,
} from "../sample/activity";
import { at } from "../sample/people";
import { briefScenes } from "../sample/scenes/brief";
import { reposTaskScenes } from "../sample/scenes/reposTask";
import { wrongRepositoryScenes } from "../sample/scenes/wrongRepository";
import { card, decision } from "../sample/table";
import {
  candidate,
  checksOf,
  delivery,
  detailOf,
  say,
} from "../sample/task-parts";
import type { Scene } from "../sample/current";
import { shownAs } from "./brief/model";
import { overviewLines, talkOf } from "./overviewLines";

const BACK = "The Tester sent it back to the Builder.";
const CRITERIA = [
  "A closed shop refuses",
  "Closing time refuses",
  "An open shop accepts",
];

const task = (
  on: Partial<TaskCard>,
  over: Partial<TaskDetail> = {},
): TaskDetail =>
  detailOf(card(52, { title: "Refuse orders after closing", ...on }), {
    goal: "An order placed when the shop is closed is refused.",
    checks: checksOf(CRITERIA),
    ...over,
  });

const board = orders([]);

const linesOf = (
  detail: TaskDetail,
  issue: JiraIssue | null = null,
  factory = board,
) =>
  overviewLines({ kind: "task", detail }, factory, issue).map(
    ({ mark, text, go }) => ({
      mark,
      text,
      ...(go && { go }),
    }),
  );

const hold = (reason: HoldReason, text: string) => ({
  reason,
  text,
  sinceMs: at("10:00"),
});
const tried = (state: "testing" | "returned" | "passed" | "integrated") =>
  candidate("A", 1, "2b90f3c", "Builder-1", "14:31", 3, 27, 2, { state });
const sheet = (over: Partial<CommitSheet>): CommitSheet => ({
  state: "ready",
  candidate: "A",
  commits: [],
  left: [],
  sorting: [],
  adding: [],
  decision: null,
  note: null,
  undo: null,
  pushed: false,
  atMs: at("14:40"),
  ...over,
});

const written = (over: Partial<TaskOverview> = {}): TaskOverview => ({
  lines: [
    { mark: "passed", text: "Closed shops refuse orders." },
    { mark: "you", text: "Ida Holm asks for the next opening time." },
  ],
  tone: null,
  reworded: false,
  atMs: at("15:03"),
  asked: [],
  pending: false,
  canUndo: false,
  ...over,
});

describe("where a task stands, from the record", () => {
  it("planned", () => {
    expect(linesOf(task({ line: "Starts as soon as there is room." }))).toEqual(
      [
        {
          mark: "waits",
          text: "Nothing built yet. The Lead planned it in three checks and it starts when a Builder is free.",
        },
      ],
    );
    expect(linesOf(task({}, { checks: [] }))[0]!.text).toBe(
      "Nothing built yet. It starts when a Builder is free.",
    );
  });

  it("building, with the step at hand, and without one not the goal again", () => {
    const steps = [
      {
        text: "Adding the check of the hours",
        startedMs: 1,
        endedMs: null,
        passed: null,
        proof: [],
      },
    ];
    expect(linesOf(task({ state: "building" }, { steps }))).toEqual([
      { mark: "waits", text: "Adding the check of the hours" },
    ]);
    expect(
      linesOf(
        task({
          state: "building",
          line: "An order placed when the shop is closed…",
        }),
      ),
    ).toEqual([{ mark: "waits", text: "The Builder is working on it." }]);
  });

  it("sorting, and held back", () => {
    const file = { path: "src/a.ts" } as CommitSheet["sorting"][number];
    const sorting = (n: number) =>
      linesOf(
        task(
          { state: "building" },
          { sheet: sheet({ state: "sorting", sorting: Array(n).fill(file) }) },
        ),
      );
    expect(sorting(8)).toEqual([
      {
        mark: "waits",
        text: "The Committer sorts 8 changed files into commits.",
      },
    ]);
    expect(sorting(1)[0]!.text).toBe(
      "The Committer sorts 1 changed file into commits.",
    );
    expect(sorting(0)[0]!.text).toBe(
      "The Committer sorts the changed files into commits.",
    );
    const held = sheet({
      state: "heldBack",
      note: "A key was found in one file.",
    });
    expect(linesOf(task({ state: "building" }, { sheet: held }))).toEqual([
      { mark: "failed", text: "A key was found in one file." },
    ]);
  });

  it("testing", () => {
    const testing = (
      states: TaskDetail["checks"][number]["state"][],
      state: "testing" | "passed" = "testing",
    ) =>
      linesOf(
        task(
          {
            state: "testing",
            candidate: "A",
            line: "Everything passed. Opening its pull request.",
          },
          {
            checks: checksOf(CRITERIA, states, "A"),
            candidates: [tried(state)],
          },
        ),
      );
    expect(testing([])).toEqual([{ mark: "waits", text: "Being tried out." }]);
    expect(testing(["passed", "running"])).toEqual([
      { mark: "passed", text: "1 criterion passes so far." },
      { mark: "waits", text: "Being tried out." },
    ]);
    expect(testing(["passed", "passed", "passed"], "passed")).toEqual([
      { mark: "passed", text: "Everything passed. Opening its pull request." },
    ]);
  });

  it("failed and sent back, with the step of the flow that failed", () => {
    const flow = { path: "http/flows/place-an-order.http", step: 3 };
    expect(linesOf(lateOrdersFailed())).toEqual([
      { mark: "passed", text: "1 criterion passes so far." },
      {
        mark: "failed",
        text: `“An order at closing time exactly is refused” does not hold yet. ${BACK}`,
        go: { flow },
      },
    ]);
  });

  it("built again after it was sent back", () => {
    const again = task(
      {
        state: "building",
        candidate: "A",
        line: "Going over it again, try 2.",
      },
      {
        checks: checksOf(CRITERIA, ["failed", "failed"], "A"),
        candidates: [tried("returned")],
      },
    );
    expect(linesOf(again)).toEqual([
      { mark: "failed", text: `2 criteria do not hold yet. ${BACK}` },
      { mark: "waits", text: "Going over it again, try 2." },
    ]);
    // Sent back for something no criterion says.
    const other = {
      ...again,
      checks: checksOf(CRITERIA),
      candidates: [{ ...tried("returned"), note: "It is slow." }],
    };
    expect(linesOf(other)[0]).toEqual({
      mark: "failed",
      text: `It is slow. ${BACK}`,
    });
  });

  it("in review", () => {
    const review = task(
      {
        state: "review",
        candidate: "A",
        line: "PR 8768 · 1 approval · build running",
      },
      {
        checks: checksOf(CRITERIA, ["passed", "passed", "passed"], "A"),
        candidates: [tried("passed")],
      },
    );
    expect(linesOf(review)).toEqual([
      { mark: "passed", text: "All 3 criteria pass." },
      {
        mark: "waits",
        text: "It is in review. PR 8768 · 1 approval · build running",
      },
    ]);
  });

  it("held, and stopped", () => {
    expect(linesOf(task({ hold: hold("dependency", "After #47.") }))).toEqual([
      { mark: "waits", text: "Nothing built yet. After #47." },
    ]);
    // What stopped it is said over the page, with its buttons.
    const stopped = hold("blocked", "The package can't be read.");
    expect(linesOf(task({ hold: stopped }))).toEqual([
      { mark: "waits", text: "Nothing built yet." },
    ]);
    expect(linesOf(task({ state: "building", hold: stopped }))).toEqual([
      { mark: "waits", text: "It waits." },
    ]);
    const tested = {
      checks: checksOf(CRITERIA, ["passed", "failed"], "A"),
      candidates: [tried("returned")],
    };
    expect(
      linesOf(
        task({ state: "building", candidate: "A", hold: stopped }, tested),
      ),
    ).toEqual([
      { mark: "passed", text: "1 criterion passes so far." },
      { mark: "failed", text: `“${CRITERIA[1]}” does not hold yet. ${BACK}` },
    ]);
    // The strip is about the merge then.
    const conflict = {
      branch: "main",
      files: [],
      atMs: at("10:00"),
      withPerson: false,
    };
    expect(
      linesOf(task({ state: "building", hold: stopped }, { conflict })),
    ).toEqual([{ mark: "failed", text: "The package can't be read." }]);
  });

  it("held while the factory is out of reach, which the strip says instead", () => {
    const away = { ...board, host: { ...board.host, connected: false } };
    const stopped = hold("blocked", "The package can't be read.");
    expect(
      linesOf(task({ state: "building", hold: stopped }), null, away),
    ).toEqual([{ mark: "failed", text: "The package can't be read." }]);
    expect(linesOf(task({ hold: stopped }), null, away)).toEqual([
      { mark: "failed", text: "Nothing built yet. The package can't be read." },
    ]);
  });

  it("done", () => {
    const landing = { version: 8, candidate: "A" } as TaskDetail["landing"];
    const done = task(
      { state: "done", version: 8, candidate: "A" },
      {
        landing,
        checks: checksOf(CRITERIA, ["passed", "passed", "passed"], "A"),
        candidates: [tried("integrated")],
      },
    );
    const issue = {
      key: "CRT-733",
      status: { name: "Testing", category: "indeterminate" },
    } as JiraIssue;
    expect(linesOf(done, issue)).toEqual([
      { mark: "passed", text: "All 3 criteria pass." },
      {
        mark: "passed",
        text: "Merged as version 8. CRT-733 is in Testing in Jira.",
      },
    ]);
    expect(linesOf(done).at(-1)!.text).toBe("Merged as version 8.");
  });

  it("closed on the person's word, without a mark that says it was proven", () => {
    const closed = { atMs: at("15:00"), asked: null, change: null };
    const line = "Marked done by you. Its checks did not run.";
    expect(linesOf(task({ state: "done", closed, line }))).toEqual([
      { mark: "none", text: line },
    ]);
  });

  it("the person's own work", () => {
    const own = { kind: "branch", asksReview: false } as OwnWork;
    expect(linesOf(task({ own, line: "Your branch, 2 commits" }))).toEqual([
      {
        mark: "waits",
        text: "Your branch, 2 commits. The team leaves it alone until you hand it over.",
      },
    ]);
    expect(
      linesOf(
        task({
          own: { ...own, asksReview: true },
          line: "Noor Bakr asks for your review",
        }),
      ),
    ).toEqual([{ mark: "you", text: "Noor Bakr asks for your review" }]);
  });

  it("always says something", () => {
    const states = [
      "planned",
      "building",
      "testing",
      "review",
      "needsYou",
      "done",
    ] as const;
    const reasons: HoldReason[] = [
      "dependency",
      "capacity",
      "decision",
      "blocked",
      "setAside",
      "paused",
    ];
    const bare = { goal: "", checks: [] };
    for (const state of states) {
      for (const h of [null, ...reasons.map((r) => hold(r, ""))]) {
        const said = linesOf(task({ state, hold: h, line: "" }, bare));
        expect(said.length, state).toBeGreaterThan(0);
        for (const { text } of said)
          expect(text.trim(), `${state} ${h?.reason}`).not.toBe("");
      }
    }
  });
});

describe("what waits for the person", () => {
  it("is the last line, with the way to the answer", () => {
    const lines = linesOf(lateOrders());
    expect(lines).toEqual([
      { mark: "passed", text: "All 3 criteria pass." },
      { mark: "waits", text: "It is in review as pull request 8768." },
      {
        mark: "you",
        text: "It waits for you: Add `opensAt` to the refusal?",
        go: { answer: opensAt.id },
      },
    ]);
  });

  it("is counted when it is more than one, and the oldest comes first", () => {
    const later = decision("later", "Tell the guest by mail?", at("15:05"), {
      task: 52,
    });
    const detail = { ...lateOrders(), decisions: [later, opensAt] };
    const go = { answer: opensAt.id };
    expect(linesOf(detail).at(-1)).toEqual({
      mark: "you",
      text: "2 questions wait for you",
      go,
    });
  });

  it("is not said when the board knows it was answered", () => {
    const answered = { ...opensAt, state: "answered" as const };
    const lines = overviewLines(
      { kind: "task", detail: lateOrders() },
      { ...board, decisions: [answered] },
      null,
    );
    expect(lines.some((l) => l.mark === "you")).toBe(false);
  });
});

describe("the lines the Lead wrote", () => {
  it("are said as they are, the one that waits with the way to the answer", () => {
    expect(linesOf({ ...lateOrders(), overview: written() })).toEqual([
      { mark: "passed", text: "Closed shops refuse orders." },
      {
        mark: "you",
        text: "Ida Holm asks for the next opening time.",
        go: { answer: opensAt.id },
      },
    ]);
  });

  it("get a line for a question they do not name", () => {
    const overview = written({
      lines: [{ mark: "passed", text: "Closed shops refuse orders." }],
    });
    expect(linesOf({ ...lateOrders(), overview }).map((l) => l.mark)).toEqual([
      "passed",
      "you",
    ]);
  });

  it("are old once the person answered: the state is said from the record", () => {
    const answered = {
      ...opensAt,
      state: "answered" as const,
      answer: "add",
      answeredMs: at("15:07"),
    };
    const detail = {
      ...lateOrders(),
      decisions: [answered],
      overview: written(),
    };
    expect(linesOf(detail)).toEqual(linesOf({ ...detail, overview: null }));
    expect(linesOf(detail).some((l) => l.mark === "you")).toBe(false);
    // The board can know it before the task does.
    const early = {
      kind: "task" as const,
      detail: { ...lateOrders(), overview: written() },
    };
    const lines = overviewLines(
      early,
      { ...board, decisions: [answered] },
      null,
    );
    expect(lines.some((l) => l.mark === "you")).toBe(false);
  });

  it("stay while they are written anew, without what no longer waits", () => {
    const answered = {
      ...opensAt,
      state: "answered" as const,
      answer: "add",
      answeredMs: at("15:07"),
    };
    const detail = {
      ...lateOrders(),
      decisions: [answered],
      overview: written({ pending: true }),
    };
    expect(linesOf(detail)).toEqual([
      { mark: "passed", text: "Closed shops refuse orders." },
    ]);
  });

  it("that were written after an answer are the Lead's", () => {
    const answered = {
      ...opensAt,
      state: "answered" as const,
      answer: "add",
      answeredMs: at("15:01"),
    };
    const detail = {
      ...lateOrders(),
      decisions: [answered],
      overview: written(),
    };
    expect(linesOf(detail)).toHaveLength(2);
  });

  it("are computed until the first ones are there", () => {
    const overview = written({ lines: [], pending: true });
    expect(linesOf({ ...lateOrders(), overview })).toEqual(
      linesOf(lateOrders()),
    );
  });
});

describe("a ticket the team has no part in", () => {
  const mirror = (over: Partial<Mirror> = {}): Mirror => ({
    kind: "assigned",
    key: "CRT-820",
    status: "To Do",
    category: "new",
    issueType: "Story",
    assignee: null,
    updated: null,
    pullRequests: [],
    ...over,
  });
  const said = (over: Partial<Mirror> | null) => {
    const of = over && card(57, { mirror: mirror(over) });
    return overviewLines(
      { kind: "ticket", key: "CRT-820", card: of, dossier: null },
      board,
      null,
    ).map((l) => l.text);
  };

  it("is the person's, not started, in progress or done", () => {
    const rest = "The team leaves it alone until you hand it over.";
    expect(said({})).toEqual([`Yours in Jira, not started. ${rest}`]);
    expect(said({ status: "In Progress", category: "indeterminate" })).toEqual([
      `Yours in Jira, in progress. ${rest}`,
    ]);
    expect(said({ status: "Done", category: "done" })).toEqual([
      `Yours in Jira, and done there. ${rest}`,
    ]);
    expect(said({ gone: true })).toEqual(["No longer yours in Jira."]);
  });

  it("is somebody's the person watches, or on no board", () => {
    expect(said({ kind: "following", assignee: "Ida Holm" })).toEqual([
      "Ida Holm works on it. You watch it, and the team does not touch it.",
    ]);
    expect(said({ kind: "following" })).toEqual([
      "Nobody works on it yet. You watch it, and the team does not touch it.",
    ]);
    expect(said(null)).toEqual([
      "It is not on the board, so the team does not touch it.",
    ]);
  });
});

describe("what was said about the overview", () => {
  const about = { place: "overview" } as Message["about"];
  const asks = (
    id: string,
    state: "pickedUp" | "answered",
    answer: string | null,
  ) =>
    say(id, "You", "15:05", "Plainer words, please.", {
      about,
      deliveries: [delivery("Lead", "Lead", state, "15:05", { answer })],
    });
  const talk = (messages: Message[], overview: TaskOverview | null = null) =>
    talkOf({ ...lateOrders(), messages, overview });

  it("is each wish and its answer, or that it is being written", () => {
    const messages = [
      say("other", "You", "15:00", "What is left?"),
      asks("a", "answered", "b"),
      say("b", "Lead", "15:06", "Reworded."),
      asks("c", "pickedUp", null),
    ];
    expect(
      talk(messages).map(({ id, by, writing }) => [id, by, !!writing]),
    ).toEqual([
      ["a", "You", false],
      ["b", "Lead", false],
      ["c", "You", false],
      ["c:writing", "Lead", true],
    ]);
  });

  it("says one answer to two messages once", () => {
    const messages = [
      asks("a", "answered", "z"),
      asks("b", "answered", "z"),
      say("z", "Lead", "15:06", "Reworded."),
    ];
    expect(talk(messages).map((m) => m.id)).toEqual(["a", "b", "z"]);
  });

  it("knows a message by the overview's own list as well", () => {
    const messages = [say("a", "You", "15:05", "Shorter, please.")];
    expect(talk(messages, written({ asked: ["a"] })).map((m) => m.id)).toEqual([
      "a",
    ]);
  });
});

describe("what has a place of its own on the page", () => {
  const pages = (scene: Scene) =>
    Object.values(scene.tasks ?? {}).map((d) => ({
      detail: d,
      lines: linesOf(d, null, scene.factory!),
    }));

  it.each(["BriefWaits", "BriefReading", "BriefFailed"])(
    "is the brief: %s",
    (name) => {
      const found = pages(briefScenes[name]!()).filter(({ detail }) =>
        ["asks", "reading", "failed"].includes(shownAs(detail)!),
      );
      expect(found).not.toEqual([]);
      for (const { lines } of found) expect(lines).toEqual([]);
    },
  );

  it("is not the brief once it is settled", () => {
    const found = pages(briefScenes.BriefApproved!()).filter(
      ({ detail }) => shownAs(detail) === "line",
    );
    expect(found).not.toEqual([]);
    for (const { lines } of found) expect(lines).not.toEqual([]);
  });

  it("is the question whether the work belongs elsewhere", () => {
    const scene = wrongRepositoryScenes.ReposWrong!();
    const ask = scene.factory!.decisions.find(
      (d) => (d.kind as string) === "wrongRepository",
    )!;
    const { lines } = pages(scene).find(
      ({ detail }) => detail.card.id === ask.task,
    )!;
    expect(lines.filter((l) => l.go || l.mark === "you")).toEqual([]);
  });
});

describe("the first work in a repository", () => {
  const { factory, tasks } = reposTaskScenes.ReposNew!();
  const detail = tasks![58]!;

  it("is asked in a place of its own, not in a line too", () => {
    expect(linesOf(detail, null, factory!)).toEqual([]);
  });

  it("says how far the host is with the repository, before what the Lead wrote earlier", () => {
    const step = { type: "fetching" as const };
    const repositories = factory!.repositories!.map((r) =>
      r.id === "payments"
        ? { ...r, work: "preparing" as const, step, tried: [] }
        : r,
    );
    const on = {
      ...detail.card,
      hold: hold("repository", "payments is being prepared."),
    };
    const overview = {
      lines: [{ mark: "waits" as const, text: "It starts soon." }],
      tone: null,
      reworded: false,
      atMs: 0,
      asked: [],
      pending: false,
      canUndo: false,
    };
    const said = (preparing: typeof repositories) =>
      linesOf({ ...detail, card: on, overview }, null, {
        ...factory!,
        decisions: [],
        repositories: preparing,
      });
    expect(said(repositories)).toEqual([
      { mark: "waits", text: "Getting payments ready." },
    ]);
    expect(said(repositories.map((r) => ({ ...r, step: null })))).toEqual([
      { mark: "waits", text: "It starts soon." },
    ]);
  });

  it("leads to the choice when the task belongs nowhere yet", () => {
    const text = "Choose the repository of CRT-840.";
    const on = {
      ...detail.card,
      repository: null,
      hold: hold("repository", text),
    };
    expect(
      linesOf({ ...detail, card: on }, null, { ...factory!, decisions: [] }),
    ).toEqual([
      {
        mark: "you",
        text: `Nothing built yet. ${text}`,
        go: { choose: "repository" },
      },
    ]);
  });
});

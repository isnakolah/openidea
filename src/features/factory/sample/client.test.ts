import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CommitSheet,
  FactoryAction,
  Grant,
  LeftFile,
  Setup,
  TaskDetail,
} from "@/platform/ipc";
import type { FactoryClient } from "../client";
import { parsePatch } from "../task/patch";
import { workScenes } from "./board";
import { sampleClient } from "./client";
import { comment, draftOf } from "./comments";
import { changesScenes } from "./scenes/changes";
import { designScenes } from "./scenes/design";
import { currentScene, setScene, type Scene } from "./scene";
import { besideLead } from "./lead";
import { lateInReview, taskPageScenes } from "./scenes/taskPage";
import { decision, tableForTwo } from "./table";
import { factoryScenes } from "./scenes/factory";
import { reopening } from "../manage/health/spent";
import { modelName } from "../manage/team";
import { setupScenes } from "./scenes/setup";
import { ticketScenes } from "./ticket";

afterEach(() => setScene(null));

it("applies a change of the design to the scene's book", async () => {
  const scene = Object.values(designScenes)
    .map((make) => make())
    .find((s) => s.design?.frames.length)!;
  setScene(scene);
  const frame = scene.design!.frames[0]!;
  const before = scene.factory!.revision;
  const receipt = await sampleClient.act({
    type: "designFrameMove",
    frame: frame.id,
    x: 7,
    y: 9,
  });
  expect(receipt.revision).toBe(before + 1);
  expect(
    currentScene()!.design!.frames.find((f) => f.id === frame.id),
  ).toMatchObject({ x: 7, y: 9 });
});

it("refuses a change of the design where there is none", async () => {
  setScene({ factory: tableForTwo() });
  await expect(
    sampleClient.act({ type: "designFrameRemove", frame: "x" }),
  ).rejects.toThrow();
});

it("opens the tasks beside the one a scene is about, with the card and the question of the board", async () => {
  setScene(besideLead({ Task: lateInReview }, ["Task"]).Task!());
  const { card, decisions } = await sampleClient.task(50);
  const { factory } = currentScene()!;
  expect(card).toBe(factory!.cards.find((c) => c.id === 50));
  expect(decisions.map((d) => d.question)).toEqual([
    "Allow a change to a payment rule?",
  ]);
  expect((await sampleClient.task(49)).card.title).toBe("Waiting list");
});

it("asks nothing more about a task that was set aside", async () => {
  setScene(besideLead({ Task: lateInReview }, ["Task"]).Task!());
  const about = () =>
    currentScene()!.factory!.decisions.filter(
      (d) => d.task === 52 && d.state === "waiting",
    );
  expect(about()).toHaveLength(1);
  await sampleClient.act({ type: "setAside", task: 52, reason: "" });
  expect(about()).toEqual([]);
  expect(currentScene()!.factory!.setAside.map((c) => c.id)).toContain(52);
});

it("compares a try with where the work began, or with the try before it", async () => {
  setScene(lateInReview());
  const read = async (against: string | null) =>
    parsePatch(await sampleClient.candidateDiff(52, "B", against));
  const [whole, step] = [await read(null), await read("A")];
  expect(whole.map((f) => [f.added, f.removed])).toEqual([
    [4, 1],
    [15, 0],
    [8, 1],
  ]);
  expect(step.map((f) => [f.path, f.added, f.removed])).toEqual([
    [whole[0]!.path, 1, 1],
  ]);
  await expect(read("C")).rejects.toThrow();
});

it("says the same about #52 on its card, its page and its pull request", async () => {
  for (const scene of [
    workScenes.Main!(),
    lateInReview(),
    changesScenes.Changes!(),
    ticketScenes.TicketLinked!(),
  ]) {
    const { card, candidates, workspace, goal } = scene.tasks![52]!;
    const onBoard = scene.factory!.cards.find((c) => c.id === 52)!;
    for (const c of [card, onBoard])
      expect(c).toMatchObject({
        candidate: "B",
        checksTotal: 3,
        checksPassed: 3,
        size: "small",
        priority: "high",
      });
    expect(card.pullRequest).toMatchObject({
      id: 8768,
      source: workspace.branch,
      pushed: candidates.at(-1)!.commit,
    });
    expect(onBoard.pullRequest).toMatchObject({
      source: workspace.branch,
      pushed: card.pullRequest!.pushed,
    });
    expect(workspace.path).toBe("/dev/orders.worktrees/CRT-733");
    expect(goal).toMatch(/^An order placed when the shop is closed/);
  }
});

it("has a session to watch behind the Builder that does not answer", async () => {
  const { session, state } = taskPageScenes.Stuck!().factory!.members.find(
    (m) => m.name === "Builder-1",
  )!;
  expect(state).toBe("notAnswering");
  expect(session).toBe("sample-builder-1");
});

it("has no file that imports itself through others", () => {
  const texts = import.meta.glob<string>("./**/*.ts", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const importsOf = (file: string) =>
    [
      ...texts[file]!.matchAll(
        /^(?:import|export|\}) [^;]*?from "(\.[^"]+)";/gm,
      ),
    ]
      .map(
        ([, to]) =>
          `${new URL(to!, `file:///factory/sample/${file.slice(2)}`).pathname.replace("/factory/sample/", "./")}.ts`,
      )
      .filter((to) => to in texts);
  expect(importsOf("./scene.ts")).toContain("./scenes/browser.ts");
  const done = new Set<string>();
  const circles: string[] = [];
  const visit = (file: string, path: readonly string[]) => {
    if (path.includes(file))
      circles.push([...path.slice(path.indexOf(file)), file].join(" > "));
    if (path.includes(file) || done.has(file)) return;
    importsOf(file).forEach((to) => visit(to, [...path, file]));
    done.add(file);
  };
  Object.keys(texts).forEach((file) => visit(file, []));
  expect(circles).toEqual([]);
});

describe("what a page changes", () => {
  beforeEach(
    () => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }),
  );
  afterEach(() => void vi.useRealTimers());

  const show = (over: Partial<TaskDetail> = {}, more: Partial<Scene> = {}) => {
    const scene: Scene = { ...lateInReview(), ...more };
    scene.tasks![52] = { ...scene.tasks![52]!, ...over };
    setScene(scene);
    return scene;
  };
  const page = () => currentScene()!.tasks![52]!;
  const act = (action: FactoryAction) => sampleClient.act(action);
  const moment = () => vi.advanceTimersByTimeAsync(300);

  it("reads Jira and the pull requests when asked: it begins, ends and brings nothing", async () => {
    const scene = show();
    const outside = { reading: false, lastMs: 1, problem: null };
    const jira = {
      id: "jira",
      title: "Jira",
      detail: "",
      state: "done",
      read: 3,
      total: 3,
      lastMs: 1,
      changes: [],
    };
    scene.factory = { ...scene.factory!, outside, sources: [jira as never] };
    const { cards } = scene.factory;
    const now = () => currentScene()!.factory!;
    await sampleClient.refreshSources(null);
    expect(now().outside).toEqual({ ...outside, reading: true });
    expect(now().sources[0]!.lastMs).toBeGreaterThan(1);
    await moment();
    expect(now().outside).toMatchObject({ reading: false, problem: null });
    expect(now().outside!.lastMs).toBeGreaterThan(1);
    expect(now().cards).toBe(cards);
  });

  it("stays out of reach of Jira where the scene shows that", async () => {
    const problem = "The sign-in has expired";
    const scene = show();
    scene.factory = {
      ...scene.factory!,
      outside: { reading: false, lastMs: 1, problem },
    };
    await sampleClient.refreshSources(null);
    expect(currentScene()!.factory!.outside!.reading).toBe(true);
    await moment();
    expect(currentScene()!.factory!.outside).toEqual({
      reading: false,
      lastMs: 1,
      problem,
    });
  });

  it("rewords the overview, and brings back each wording", async () => {
    const lines = [
      { mark: "none" as const, text: "Orders after closing are refused." },
      { mark: "you" as const, text: "It needs an answer." },
      { mark: "none" as const, text: "Two files changed." },
    ];
    const plain = {
      lines,
      tone: null,
      reworded: false,
      atMs: 1,
      asked: [],
      pending: false,
      canUndo: false,
    };
    show({ overview: plain });
    const { message } = await act({
      type: "overviewAsk",
      task: 52,
      text: "",
      tone: "shorter",
    });
    expect(page().overview).toMatchObject({
      pending: true,
      asked: [message],
      lines,
    });
    await moment();
    expect(page().overview).toMatchObject({
      pending: false,
      reworded: true,
      tone: "shorter",
      canUndo: true,
    });
    expect(page().overview!.lines).toEqual(lines.slice(0, 2));
    expect(
      page().messages.find((m) => m.id === message)!.deliveries[0]!.state,
    ).toBe("answered");
    await act({ type: "overviewWrite", task: 52, lines: lines.slice(2) });
    await act({ type: "overviewFirst", task: 52 });
    expect(page().overview).toMatchObject({
      lines,
      reworded: false,
      canUndo: true,
    });
    await act({ type: "overviewUndo", task: 52 });
    expect(page().overview!.lines).toEqual(lines.slice(2));
  });

  it("asks inside the task, and answers only when the scene has words for it", async () => {
    show();
    const asked: FactoryAction = {
      type: "askInTask",
      task: 52,
      text: "Why 22:00?",
      about: null,
      proof: [],
    };
    const { message, task } = await act(asked);
    expect(task).toBe(52);
    expect(page().messages.at(-1)).toMatchObject({
      id: message,
      author: "You",
      text: "Why 22:00?",
    });
    await moment();
    expect(page().messages.at(-1)!.id).toBe(message);
    show({}, { replies: ({ text }) => `You asked: ${text}` });
    await act(asked);
    await moment();
    expect(page().messages.at(-1)).toMatchObject({
      author: "Lead",
      text: "You asked: Why 22:00?",
    });
  });

  it("posts a comment at once, and takes it back also when it is a reply", async () => {
    show({ comments: [] });
    const post = (replyTo: string | null) =>
      act({
        type: "commentPostNow",
        task: 52,
        source: "pullRequest",
        text: "Fine by me.",
        replyTo,
      });
    const { made } = await post(null);
    expect(page().comments).toMatchObject([
      { id: made, own: true, state: "posted" },
    ]);
    const reply = (await post(made!)).made!;
    expect(page().comments![0]!.replies.map((r) => r.id)).toEqual([reply]);
    await act({ type: "commentDelete", task: 52, comment: reply, reply: null });
    expect(page().comments![0]!.replies).toEqual([]);
    await act({ type: "commentDelete", task: 52, comment: made!, reply: null });
    expect(page().comments).toEqual([]);
  });

  it("clears the draft that waited when a reply is posted at once, and keeps it when the post fails", async () => {
    const draft = draftOf("We open again at nine.", { by: "Lead" });
    const asks = comment(
      "j1",
      "jira",
      "Ida Holm",
      1,
      "When does the shop open?",
      { draft, state: "replyWaits" },
    );
    const post = () =>
      act({
        type: "commentPostNow",
        task: 52,
        source: "jira",
        text: "At nine, every day.",
        replyTo: "j1",
      });
    show({ comments: [asks] }, { jiraDown: "Jira does not answer" });
    await expect(post()).rejects.toThrow("Jira does not answer");
    expect(page().comments).toEqual([asks]);
    show(
      { comments: [asks] },
      { answers: { act: () => Promise.reject(new Error("Refused")) } },
    );
    await expect(post()).rejects.toThrow("Refused");
    expect(page().comments).toEqual([asks]);
    show({ comments: [asks] });
    await post();
    expect(page().comments).toMatchObject([
      {
        id: "j1",
        draft: null,
        state: "answered",
        replies: [{ text: "At nine, every day.", own: true }],
      },
    ]);
  });

  it("agrees a proposed rule, gives it new words, and undoes both", async () => {
    const scene = show();
    scene.factory = { ...scene.factory!, healthWaiting: 1 };
    const health = () => currentScene()!.health!;
    const text = "Every change of a price has a check.";
    const { made } = await act({
      type: "proposeRule",
      rule: null,
      name: "Prices",
      group: "work",
      text,
      message: null,
    });
    expect(health().proposals!.map((p) => p.id)).toEqual([made]);
    expect(currentScene()!.factory!.healthWaiting).toBe(
      health().suggestions.length + 1,
    );
    const { made: rule } = await act({
      type: "answerRule",
      proposal: made!,
      accept: true,
    });
    // The same id in both lists: the row travels from one to the other.
    expect(rule).toBe(made);
    expect(health().rules[0]).toMatchObject({
      id: made,
      source: "lesson",
      name: "Prices",
      text,
      suggestedBy: "Lead",
    });
    expect(health().proposals).toEqual([]);
    await act({ type: "rewordRule", rule: rule!, text: "Prices are checked." });
    expect(health().rules[0]).toMatchObject({
      text: "Prices are checked.",
      ranUnder: 0,
      earlier: [{ text }],
    });
    await act({ type: "undoWording", rule: rule! });
    expect(health().rules[0]).toMatchObject({ text, earlier: [] });
    const all = health().rules;
    await act({ type: "forgetLesson", lesson: made! });
    expect(health().rules).toEqual(all.slice(1));
    await act({ type: "putBack", rule: made! });
    expect(health().rules).toEqual(all);
    await act({ type: "reopenRule", proposal: made! });
    expect(health().rules.some((r) => r.id === rule)).toBe(false);
    expect(health().proposals!.map((p) => p.id)).toEqual([made]);
  });

  it("takes access back and gives it again as it was", async () => {
    const grant = {
      id: "g-test",
      task: 52,
      state: "active",
      endedMs: null,
    } as Grant;
    const scene = show({ grants: [grant] });
    scene.factory = { ...scene.factory!, grants: [grant] };
    await act({ type: "revokeAccess", grant: "g-test" });
    expect([
      page().grants[0]!.state,
      currentScene()!.factory!.grants[0]!.state,
    ]).toEqual(["revoked", "revoked"]);
    await act({ type: "giveBackAccess", grant: "g-test" });
    expect([page().grants[0], currentScene()!.factory!.grants[0]]).toEqual([
      grant,
      grant,
    ]);
  });

  const leftOut = (path: string, over: Partial<LeftFile> = {}): LeftFile => ({
    file: { path, from: null, state: "modified", added: 2, removed: 2 },
    reason: "onlySpaces",
    why: "Only spaces changed",
    by: "Builder-1",
    secrets: [],
    decision: null,
    canDiscard: true,
    movedTo: null,
    ...over,
  });
  const sheet = (over: Partial<CommitSheet> = {}): CommitSheet => ({
    state: "ready",
    candidate: "B",
    commits: [
      {
        commit: "c1",
        subject: "Refuse late orders",
        body: null,
        files: [],
        pushed: false,
      },
    ],
    left: [leftOut("src/menu.ts")],
    sorting: [],
    adding: [],
    decision: null,
    note: null,
    undo: null,
    pushed: false,
    atMs: 1,
    ...over,
  });

  it("moves a left file to a task of its own, and undoes it", async () => {
    show({ sheet: sheet() });
    const cards = currentScene()!.factory!.cards.length;
    const { made } = await act({
      type: "commitMoveToTask",
      task: 52,
      paths: ["src/menu.ts"],
    });
    expect(page().sheet!.left[0]).toMatchObject({
      decision: "moved",
      movedTo: Number(made),
    });
    expect(currentScene()!.factory!.cards.at(-1)).toMatchObject({
      id: Number(made),
      title: "Reformat menu.ts",
    });
    await act({
      type: "commitMessage",
      task: 52,
      commit: "c1",
      message: "Say when we close\n\nIt was not clear.",
    });
    expect(page().sheet!.commits[0]).toMatchObject({
      subject: "Say when we close",
      body: "It was not clear.",
    });
    await act({ type: "commitUndo", task: 52, undo: page().sheet!.undo! });
    await act({ type: "commitUndo", task: 52, undo: page().sheet!.undo! });
    expect(page().sheet).toEqual(sheet());
    expect(currentScene()!.factory!.cards).toHaveLength(cards);
    await expect(
      act({ type: "commitUndo", task: 52, undo: "gone" }),
    ).rejects.toThrow();
  });

  it("settles the Committer's question from the sheet and from its answer", async () => {
    const asked = decision("d-sheet", "Does menu.ts belong to it?", 1, {
      task: 52,
      options: [
        { id: "include", label: "Include It", detail: "", recommended: true },
      ],
    });
    const start = () => {
      const left = [leftOut("src/menu.ts", { reason: "eitherWay" })];
      const scene = show({
        sheet: sheet({ state: "asks", decision: asked.id, left }),
        decisions: [asked],
      });
      scene.factory = { ...scene.factory!, decisions: [asked] };
    };
    const byAnswer: FactoryAction = {
      type: "decide",
      decision: asked.id,
      revision: 1,
      option: "include",
      note: null,
    };
    const included: FactoryAction = {
      type: "commitInclude",
      task: 52,
      paths: ["src/menu.ts"],
    };
    for (const action of [byAnswer, included]) {
      start();
      // oxlint-disable-next-line no-await-in-loop -- each case starts from a fresh scene
      await act(action);
      expect(page().sheet).toMatchObject({
        state: "ready",
        decision: null,
        adding: ["src/menu.ts"],
      });
      expect(currentScene()!.factory!.decisions).toEqual([]);
      expect(page().decisions).toMatchObject([
        { state: "answered", answer: "include" },
      ]);
      // oxlint-disable-next-line no-await-in-loop -- each case starts from a fresh scene
      await act({ type: "commitUndo", task: 52, undo: page().sheet!.undo! });
      expect(page().sheet).toMatchObject({
        state: "asks",
        decision: asked.id,
        adding: [],
      });
      expect(currentScene()!.factory!.decisions).toEqual([asked]);
    }
  });

  describe("a ticket that was handed to the team", () => {
    const factory = () => currentScene()!.factory!;
    const cardOf = () => factory().cards.find((c) => c.id === 57)!;
    const take = () => act({ type: "takeFromTeam", task: 57 });
    const begun = "The team has begun #57. Use Set Aside to stop it.";
    const hand = async () => {
      setScene(ticketScenes.Ticket!());
      const before = { card: cardOf(), detail: currentScene()!.tasks![57]! };
      await act({ type: "handToTeam", task: 57 });
      expect(cardOf()).toMatchObject({
        mirror: null,
        ticket: "CRT-820",
        state: "planned",
      });
      return before;
    };

    it("is the person's again as it was, once", async () => {
      const { card, detail } = await hand();
      expect((await take()).task).toBe(57);
      const { revision, ...rest } = cardOf();
      expect({ ...rest, revision: card.revision }).toEqual({
        ...card,
        update: card.update,
      });
      expect(revision).toBeGreaterThan(card.revision);
      const back = currentScene()!.tasks![57]!;
      expect(back).toMatchObject({
        goal: detail.goal,
        ticket: detail.ticket,
        comments: detail.comments ?? [],
      });
      expect(back.card).toBe(cardOf());
      expect(back.messages.slice(0, -1)).toEqual(detail.messages);
      expect(back.messages.at(-1)).toMatchObject({
        author: "Factory",
        text: "Taken back from the team",
      });
      await expect(take()).rejects.toThrow(
        "Nothing shows how #57 was before the team had it.",
      );
      await act({ type: "handToTeam", task: 57 });
      await take();
      expect(cardOf().mirror).toEqual(card.mirror);
    });

    it("keeps what was written to the team meanwhile", async () => {
      await hand();
      const { message } = await act({
        type: "askInTask",
        task: 57,
        text: "Not yet.",
        about: null,
        proof: [],
      });
      await take();
      expect(currentScene()!.tasks![57]!.messages.map((m) => m.id)).toContain(
        message,
      );
    });

    it("stays with the team once somebody has it, it left Planned, it asks or something was posted", async () => {
      const change = (over: Partial<ReturnType<typeof factory>>) =>
        void (currentScene()!.factory = { ...factory(), ...over });
      const cards = (over: object) =>
        change({
          cards: factory().cards.map((c) =>
            c.id === 57 ? { ...c, ...over } : c,
          ),
        });
      const meanwhile: (() => unknown)[] = [
        () =>
          change({
            members: factory().members.map((m, i) =>
              i === 1 ? { ...m, task: 57 } : m,
            ),
          }),
        () => cards({ people: ["Builder-1"] }),
        () => cards({ state: "building" }),
        () =>
          change({
            decisions: [
              ...factory().decisions,
              decision("d57", "Refund it?", 1, { task: 57 }),
            ],
          }),
        () =>
          act({
            type: "commentPostNow",
            task: 57,
            source: "jira",
            text: "We start on it.",
            replyTo: null,
          }),
      ];
      for (const happens of meanwhile) {
        // oxlint-disable-next-line no-await-in-loop -- each step reads the scene the one before left
        await hand();
        // oxlint-disable-next-line no-await-in-loop -- each step reads the scene the one before left
        await happens();
        const now = cardOf();
        // oxlint-disable-next-line no-await-in-loop -- each step reads the scene the one before left
        await expect(take()).rejects.toThrow(begun);
        expect(cardOf()).toBe(now);
      }
    });
  });

  it("puts work back on its ticket", async () => {
    const scene = show();
    const work = {
      id: "w1",
      kind: "branch",
      target: "late-orders",
      title: "late-orders",
      change: "c-link",
    } as never;
    const notes = {
      key: "CRT-733",
      draft: null,
      draftingMs: null,
      touches: null,
      lookingMs: null,
      work: [work],
    };
    scene.factory = { ...scene.factory!, tickets: [notes] };
    const linked = () =>
      currentScene()!.factory!.tickets!.find((t) => t.key === "CRT-733")!.work;
    await act({ type: "undoChange", change: "c-link" });
    expect(linked()).toEqual([]);
    await act({ type: "putBackWork", task: 52, work: "w1" });
    expect(linked()).toEqual([work]);
  });
});

it("asks the scene's own answers first, and those can hand on", async () => {
  const scene = lateInReview();
  scene.answers = {
    sheetDiff: async () => "mine",
    act(action) {
      return this.act!(action.type === "pause" ? { type: "resume" } : action);
    },
  };
  setScene(scene);
  expect(await sampleClient.sheetDiff(52, null)).toBe("mine");
  await sampleClient.act({ type: "pause", reason: "Lunch" });
  expect(currentScene()!.factory!.paused).toBe(false);
});

it("has the history of a ticket that the scene gives, and none without one", async () => {
  const moved = {
    kind: "status" as const,
    author: "Ida Holm",
    at: "2026-12-22T09:12:00.000+0100",
    from: "To Do",
    to: "In Progress",
    text: null,
    url: "https://jira.example.org/browse/CRT-733",
  };
  const asked: string[] = [];
  const scene = ticketScenes.TicketLinked!();
  setScene(scene);
  expect(await sampleClient.ticketHistory("CRT-733")).toEqual([]);
  scene.answers = { ticketHistory: async (key) => (asked.push(key), [moved]) };
  expect(await sampleClient.ticketHistory("CRT-733")).toEqual([moved]);
  expect(asked).toEqual(["CRT-733"]);
  setScene({
    ...ticketScenes.TicketLinked!(),
    jiraDown: "Jira does not answer",
  });
  await expect(sampleClient.ticketHistory("CRT-733")).rejects.toThrow(
    "Jira does not answer",
  );
});

it("answers every call, or says what the scene does not have", async () => {
  const setup = Object.values(setupScenes)
    .map((make) => make().setup)
    .find((s): s is Setup => !!s)!;
  const scene = ticketScenes.TicketLinked!();
  const { factory } = scene;
  const key = Object.keys(scene.tickets!)[0]!;
  const waiting = {
    kind: "task",
    reason: "memory",
    text: "",
    sinceMs: 1,
    id: "start-1",
    yours: true,
  } as never;
  setScene({
    ...scene,
    setup,
    factory: {
      ...factory!,
      startCanBeUndone: true,
      usage: { ...factory!.usage, queue: [waiting] },
    },
  });
  const c = sampleClient;
  const plan = await c.commitPlan(["src/menu.ts"], 1);
  const written = await c.ticketComment(key, "Looks right.");
  const never = new AbortController().signal;
  // Those that take something away come last.
  const calls: Record<keyof FactoryClient, () => Promise<unknown>> = {
    snapshot: () => c.snapshot(),
    task: () => c.task(52),
    taskTrace: () => c.taskTrace(52),
    standup: () => c.standup("today", null),
    network: () => c.network(),
    connectionEvidence: () => c.connectionEvidence("none"),
    repositoriesNamed: () => c.repositoriesNamed(never, "stock"),
    repositoryLook: () =>
      c.repositoryLook(never, {
        type: "address",
        url: "https://git.example.test/stock.git",
      }),
    repositoryTry: () => c.repositoryTry(never, "home", null, null),
    readComments: () => c.readComments(1, 52),
    act: () => c.act({ type: "resume" }),
    kinds: () => c.kinds(),
    hosts: () => c.hosts(),
    projects: () => c.projects(),
    design: () => c.design(),
    skills: () => c.skills(),
    search: () =>
      c.search({
        text: "",
        task: null,
        person: null,
        sinceMs: null,
        untilMs: null,
        version: null,
      }),
    models: () => c.models(false),
    retros: () => c.retros(),
    retroMake: () => c.retroMake(null),
    health: () => c.health([0, 1]),
    proof: () => c.proof("none"),
    flowRun: () => c.flowRun("none"),
    candidateDiff: () => c.candidateDiff(52, "B", null),
    workDiff: () => c.workDiff(52),
    sheetDiff: () => c.sheetDiff(52, null),
    commitPlan: () => c.commitPlan(["a.ts", "b.ts"], 2),
    commitCreate: () => c.commitCreate(plan, 3),
    commitUndo: () => c.commitUndo(["c1"]),
    startNow: () => c.startNow("start-1"),
    coverage: () => c.coverage(52, "B"),
    readFile: () => c.readFile("none.ts"),
    restorePreview: () => c.restorePreview(1),
    refreshSources: () => c.refreshSources(null),
    cleanupPreview: () => c.cleanupPreview(),
    editDiff: () => c.editDiff("none"),
    keepRunning: () => c.keepRunning(),
    ticket: () => c.ticket(key),
    ticketHistory: () => c.ticketHistory(key),
    ticketWorkHistory: () => c.ticketWorkHistory(key, false),
    ticketComment: () => c.ticketComment(key, "Again."),
    ticketCommentDelete: () => c.ticketCommentDelete(key, written.id),
    ticketMove: () => c.ticketMove(key, "nowhere"),
    ticketWatch: () => c.ticketWatch(key, true),
    setupStart: () => c.setupStart({} as never),
    setup: () => c.setup(),
    setupEdit: () =>
      c.setupEdit(setup.revision, { type: "add", title: "Gift cards" }),
    setupCancel: () => c.setupCancel(),
    setupLook: () => c.setupLook(),
    setupTry: () => c.setupTry(["tests"]),
    setupAsk: () => c.setupAsk("Which tests run?"),
    setupFirstCommit: () => c.setupFirstCommit(),
    setupRepository: () => c.setupRepository(["README.md"], "First commit"),
    activate: () => c.activate(setup.revision),
    undoStartPreview: () => c.undoStartPreview(),
    turnOff: () => c.turnOff(),
    kept: () => c.kept(),
    upgraded: () => c.upgraded(),
    turnOn: () => c.turnOn(false),
    undoStart: () => c.undoStart(),
    setupForget: () => c.setupForget(),
  };
  const refused: Record<string, string> = {};
  for (const [name, call] of Object.entries(calls))
    // oxlint-disable-next-line no-await-in-loop -- each step reads the scene the one before left
    await call().catch((e: unknown) => void (refused[name] = String(e)));
  for (const [name, why] of Object.entries(refused))
    expect(why, name).toMatch(/The sample has no |can't move there/);
  // What this scene has no data for; a setup without facts has nothing to try.
  const without = [
    "taskTrace",
    "standup",
    "design",
    "retroMake",
    "flowRun",
    "readFile",
    "restorePreview",
  ];
  const mayRefuse = [
    ...without,
    "cleanupPreview",
    "ticketMove",
    "setupTry",
    "connectionEvidence",
  ];
  expect(
    Object.keys(refused).filter((name) => !mayRefuse.includes(name)),
  ).toEqual([]);
  expect(currentScene()).toMatchObject({ factory: null, setup: null });
});

describe("what waits in Health", () => {
  it("has one more of a role everywhere once that is agreed, until it is taken back", async () => {
    setScene(factoryScenes.Factory!());
    const counts = () => {
      const { team, limits } = currentScene()!.factory!;
      return [team.find((r) => r.role === "tester")!.count, limits.testers];
    };
    const [before] = counts();
    const more = currentScene()!.health!.suggestions.find(
      (s) => s.about.type === "waiting",
    )!;
    const { made } = await sampleClient.act({
      type: "answerSuggestion",
      suggestion: more.id,
      answer: "accept",
    });
    expect(counts()).toEqual([before! + 1, before! + 1]);
    await sampleClient.act({ type: "undoChange", change: made! });
    expect(counts()).toEqual([before, before]);
  });

  it.each(["FactoryUpgraded", "FactoryLookBack"])(
    "counts what a look-back proposes too: %s",
    async (name) => {
      setScene(factoryScenes[name]!());
      const waits = () => currentScene()!.factory!.healthWaiting;
      const { health, retros } = currentScene()!;
      const [first, second] = retros![0]!.proposals;
      expect(waits()).toBe(
        health!.suggestions.length + (health!.proposals?.length ?? 0) + 3,
      );
      const all = waits()!;
      await sampleClient.act({
        type: "answerProposal",
        proposal: first!.id,
        approve: true,
      });
      await sampleClient.act({
        type: "answerProposal",
        proposal: second!.id,
        approve: false,
      });
      expect(waits()).toBe(all - 2);
      expect(
        (await sampleClient.retros())[0]!.proposals.map((p) => p.approved),
      ).toEqual([true, false, null]);
      await sampleClient.act(reopening(second!.id));
      expect(waits()).toBe(all - 1);
      expect(
        (await sampleClient.retros())[0]!.proposals.map((p) => p.approved),
      ).toEqual([true, null, null]);
    },
  );

  it("gives who is at work the model of their role", () => {
    const { members, team } = factoryScenes.Factory!().factory!;
    for (const m of members) {
      const role = team.find((r) => r.role === m.role);
      if (role) expect(m.model).toBe(modelName(role.model!));
    }
  });
});

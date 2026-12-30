/** The board, the Lead, the team and the plan, as the design's screens show them. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Member, Message, Mirror, ModelTrouble, PullRequest, TaskState } from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import { useFactory } from "../../store";
import { at, busy, member, team } from "../people";
import type { Scene, Scenes } from "../current";
import { offer, OLDER_ONLY } from "../models";
import {
  card,
  coinCard,
  coinRun,
  columns,
  decision,
  landed,
  leadChange,
  message,
  meter,
  paymentRule,
  tableForTwo,
} from "../table";
import { sessionOf, task42 } from "../task42";

const HM = (t: string) => at(t);

/** A scene at its own moment, with the board and what stands beside it. */
function scene(now: string, factory: FactorySnapshot, over: Partial<Scene> & { side?: string | null } = {}): Scene {
  setNow(at(now));
  const { side = "factory.lead.open", open, ...rest } = over;
  return {
    factory,
    ...rest,
    open: async () => {
      await executeAction("factory.board.open");
      if (side) await executeAction(side);
      else toolWindowService().hide(AGENTS_WINDOW);
      await open?.();
    },
  };
}

const statuses = (light: boolean) =>
  scene("10:10", tableForTwo(), {
    side: null,
    dark: !light,
    light,
    open: async () => (await import("../Statuses")).openStatuses(),
  });

const board = () =>
  scene("10:10", tableForTwo(), {
    // The task being tested opens from its card and from the conversations.
    tasks: { 42: task42("10:10") },
    open: () => useFactory.setState({ selected: 50 }),
  });

const line = (text: string, task: number | null = null, atMs: number | null = null) => ({
  text,
  task,
  message: null,
  atMs,
});

const said = (id: string, author: string, time: string, text: string, over: Partial<Message> = {}) =>
  message(id, author, HM(time), text, over);

const handled = (id: string, time: string, text: string) => said(id, "Factory", time, text, { kind: "notice" });

const with_ = (members: readonly Member[], name: string, over: Partial<Member>) =>
  members.map((m) => (m.name === name ? { ...m, ...over } : m));

const idleTeam = team.map((m): Member => ({ ...m, state: "idle", task: null, activity: null, sinceMs: null }));

const reordered = (f: FactorySnapshot): FactorySnapshot => ({
  ...f,
  cards: f.cards.map((c) =>
    c.id === 53
      ? { ...c, order: 1, line: "After #47. Needs nothing else." }
      : c.id === 52
        ? { ...c, order: 2, line: "Once #43 is done. Needs its table plan.", after: [43] }
        : c,
  ),
});

const briefing = (f: FactorySnapshot, over: Partial<FactorySnapshot["briefing"]>) => ({ ...f.briefing, ...over });

function Briefing(): Scene {
  const f = reordered(tableForTwo());
  return scene("10:12", {
    ...f,
    briefing: briefing(f, {
      now: [line("3 building, 2 in testing. #42 failed one check.", 42)],
      since: [line("#41 is done since 08:40. 2 requests answered.", 41)],
      next: [line("#47 Email confirmation, in about 20 minutes.", 47)],
      needsYou: [line("#50 would change a payment rule. Yours to decide.", 50)],
    }),
    leadTalk: [
      handled("h1", "09:20", "Provider did not answer. Approved fallback took over."),
      handled("h2", "09:40", "#43 failed twice. New approach, moved to Builder 3."),
      handled("h3", "10:08", "Memory was filling up. The next one is held."),
      said("q1", "You", "10:11", "Why is #43 taking so long?"),
      said(
        "a1",
        "Lead",
        "10:11",
        "The drag maths. Two attempts failed on #43: at 09:14 a dropped table landed in the wrong place, and at 09:32 it was right only until you zoomed. At 09:40 I changed the approach, once. It is moving again.",
        { kind: "question", replyTo: "q1", change: "c52" },
      ),
    ],
    plan: {
      ...f.plan,
      changes: [
        leadChange(
          "c52",
          HM("10:11"),
          "#52 now waits behind #53",
          "#52 Staff view of the day needs the table plan from #43. #53 Opening hours editor needs nothing.",
          { before: "#47, #52, #53", after: "#47, #53, #52" },
        ),
      ],
    },
  });
}

function PlanTalk(): Scene {
  const f = tableForTwo();
  const planned = (id: number, order: number, over = {}) => card(id, { order, ...over });
  return scene(
    "16:32",
    {
      ...f,
      decisions: [],
      flow: { ...f.flow, sentBack: 0 },
      columns: columns({ building: 3, testing: 2, needsYou: 3 }),
      cards: [
        card(50, { state: "building", people: ["Builder-2"], sinceMs: HM("15:50"), order: 0 }),
        card(47, { state: "building", people: ["Builder-1"], sinceMs: HM("15:58"), order: 1 }),
        card(45, { state: "building", people: ["Builder-3"], sinceMs: HM("16:10"), order: 2 }),
        card(43, { state: "testing", people: ["Tester-2"], sinceMs: HM("16:02"), order: 0 }),
        card(44, { state: "testing", people: ["Tester-1"], sinceMs: HM("16:12"), order: 1 }),
        planned(52, 0, {
          title: "Staff view of the day, read only",
          size: "medium",
          checksTotal: 3,
          line: "Can start tonight.",
          next: true,
        }),
        planned(53, 1, { line: "Later, before polish." }),
        planned(46, 2, { line: "After #45." }),
        planned(51, 3, { line: "After the release.", checksTotal: 0 }),
        landed(42, 7, 4.1, HM("10:58")),
        landed(41, 6, 3.2, HM("08:52")),
        landed(40, 5, 4.05, at("16:20", -1)),
        landed(38, 4, 2.1, at("15:05", -2)),
      ],
      members: with_(
        with_(team, "Tester-1", busy(44, "Payment recovery copy", "16:12")),
        "Tester-2",
        busy(43, "Table plan drag", "16:02"),
      ),
      usage: { ...f.usage, spendUsd: meter(32, 60) },
      plan: {
        ...f.plan,
        changes: [
          leadChange(
            "c1",
            HM("16:31"),
            "#52 is now a read-only list.",
            "It goes from Large to Medium, with 3 checks instead of 5. Moving tables comes back as its own task.",
            {
              task: 52,
              before: "Staff view of the day, with moving tables · Large · 5 checks · waits for #43",
              after: "Staff view of the day, read only · Medium · 3 checks · can start tonight",
            },
          ),
        ],
      },
      leadTalk: [
        said("p1", "You", "16:27", "#52 looks big. What do the staff need first?"),
        said(
          "p2",
          "Lead",
          "16:28",
          "To see who is coming today. Moving tables can wait, and it is the only part that depends on #43 Table plan drag, which is still in testing.",
        ),
        said("p3", "You", "16:30", "Can we have just the first part sooner?"),
        said(
          "p4",
          "Lead",
          "16:31",
          "Yes, and I have changed the plan. As a read-only list, #52 goes from Large to Medium, 3 checks instead of 5, and a Builder can start it tonight. Moving tables comes back later as its own task.",
        ),
      ],
    },
    { open: async () => void (await executeAction("factory.plan.open")) },
  );
}

function Morning(): Scene {
  const f = tableForTwo();
  const publish = decision("d55", "Publish Version 9 to the restaurant's site?", HM("01:25"), {
    kind: "publish",
    task: 55,
    why: "Every check passed on Version 9. Guests would see the new checkout and get a confirmation email. Publishing is always yours. The team keeps working either way.",
    options: [
      { id: "publish", label: "Publish Version 9", detail: null, recommended: true },
      { id: "try", label: "Try It First", detail: null, recommended: false },
      { id: "decline", label: "Not Now", detail: null, recommended: false },
    ],
  });
  return scene("08:30", {
    ...f,
    leadTalk: [],
    setAside: [],
    columns: columns({ building: 3, testing: 2, needsYou: 3 }),
    cards: [
      card(53, { line: "Next, as soon as there is room." }),
      card(46, { order: 1, line: "After #52, which touches the same layout files." }),
      card(51, { order: 2, line: "After the release, where the Lead planned it." }),
      card(52, {
        state: "building",
        size: "medium",
        checksTotal: 0,
        line: "Today's bookings as a read-only list.",
        people: ["Builder-1"],
        sinceMs: HM("07:25"),
      }),
      card(50, {
        state: "building",
        order: 1,
        checksTotal: 0,
        line: "You approved the rule change yesterday.",
        people: ["Builder-2"],
        sinceMs: HM("05:50"),
      }),
      card(45, {
        state: "building",
        order: 2,
        checksTotal: 0,
        returns: 1,
        line: "One photo was still too slow.",
        people: ["Builder-3"],
        sinceMs: HM("08:05"),
      }),
      card(43, {
        state: "testing",
        returns: 1,
        line: "Candidate B. Zoom now passes.",
        people: ["Tester-1"],
        checksPassed: 3,
        candidate: "B",
        sinceMs: HM("08:16"),
      }),
      card(44, {
        state: "testing",
        order: 1,
        line: "Candidate B, with the wording for the new rule.",
        people: ["Tester-2"],
        checksPassed: 1,
        candidate: "B",
        sinceMs: HM("08:22"),
      }),
      card(55, {
        state: "needsYou",
        title: "Publish Version 9 to the restaurant's site",
        size: "small",
        priority: "high",
        line: "Tested and ready. Only you can publish.",
        people: ["Lead"],
        sinceMs: HM("01:25"),
      }),
      landed(48, 9, 0.9, HM("01:20"), { fresh: true, people: ["Builder-3", "Tester-2"] }),
      landed(47, 8, 3.3, at("22:05", -1), { fresh: true, people: ["Builder-1", "Tester-1"] }),
      landed(42, 7, 4.1, at("10:58", -1), { people: ["Builder-1", "Tester-1"] }),
      ...f.cards.filter((c) => c.state === "done"),
    ],
    versions: Array.from({ length: 9 }, (_, i) => ({ ...f.versions[0]!, number: 9 - i, current: i === 0 })),
    decisions: [publish],
    usage: { ...f.usage, spendUsd: meter(41, 60) },
    briefing: briefing(f, {
      atMs: HM("08:30"),
      now: [line("3 building, 2 in testing, nothing stuck.")],
      next: [line("#53 Opening hours editor, when a Builder is free.", 53)],
      needsYou: [line("#55 Publish Version 9.", 55)],
    }),
    recap: {
      fromMs: at("18:00", -1),
      toMs: HM("08:30"),
      done: [47, 48],
      sentBack: [43],
      spentUsd: 6.4,
      freedBytes: 1.3e9,
      events: [
        line("The Lead added #48, a regression test. Small, inside your goal.", null, at("19:10", -1)),
        line("#47 Email confirmation is Version 8.", 47, at("22:05", -1)),
        line("#43 sent back by Tester 1 for zoom. Candidate B is in testing.", 43, at("23:40", -1)),
        line("#48 Regression test is Version 9.", 48, HM("01:20")),
        line("#55 Publish Version 9 waits for you, below.", 55, HM("01:25")),
        line("Worktree tft-42 reclaimed. Conversation and proof kept.", null, HM("02:10")),
      ],
    },
  });
}

const strongTeam = with_(team, "Builder-3", {
  model: "Opus 5.6",
  usualModel: "Sonnet 5.6",
  effort: "high",
  modelReason: "More effort did not settle the zoom maths. The Lead raised the model for this task alone.",
  sinceMs: HM("09:36"),
});

function TeamView(): Scene {
  const f = reordered(tableForTwo());
  return scene(
    "10:12",
    {
      ...f,
      members: [
        ...f.members,
        member("specialist", null, {
          name: "Accessibility",
          label: "Accessibility",
          short: "Ac",
          responsibility: "Checking that staff can use tables and forms by keyboard.",
          tools: ["Read the code", "Use the browser", "Run an accessibility scan"],
          addedByLead: true,
          activity: "joins when #53 starts",
        }),
      ],
      plan: {
        ...f.plan,
        changes: [
          leadChange(
            "s1",
            HM("10:12"),
            "An Accessibility specialist joins for #52 and #53",
            "#52 and #53 are tables and forms the staff will use by keyboard. Nobody on the team owns that. About $1 a task, inside the $60.",
            { wouldAsk: "Only past the $60, or with new tools" },
          ),
        ],
      },
    },
    {
      side: "factory.team.open",
      open: async () => {
        const { useTeamView } = await import("../../board/teamView");
        useTeamView.setState({ open: "Builder-3" });
        useFactory.setState({ selected: 43 });
      },
    },
  );
}

function Routing(): Scene {
  const f = reordered(tableForTwo());
  const c43 = { ...f.cards.find((c) => c.id === 43)!, model: "Opus 5.6" };
  const note = (id: string, author: string, time: string, text: string) =>
    said(id, author, time, text, { kind: "notice", task: 43 });
  return scene(
    "10:14",
    { ...f, members: strongTeam, cards: f.cards.map((c) => (c.id === 43 ? c43 : c)) },
    {
      side: null,
      tasks: {
        43: {
          card: c43,
          ticket: null,
          goal: "Staff can move a table on the floor plan by dragging it.",
          edits: [],
          includes: [],
          excludes: [],
          personJudges: ["Whether dragging feels right"],
          mayTouch: ["src/floor/**"],
          mustNotTouch: [],
          checks: [],
          checksLocked: true,
          people: strongTeam.filter((m) => m.name === "Builder-3"),
          messages: [
            note("m1", "Builder-2", "08:58", "Started on Sonnet 5.6, medium effort."),
            note(
              "m2",
              "Factory",
              "09:20",
              "The provider did not answer. The approved fallback took over: same model, second provider, same price. No work was lost.",
            ),
            note("m3", "Builder-2", "09:32", "Second attempt failed. The cause was the maths, not the provider."),
            note("m4", "Lead", "09:40", "Effort raised first, model kept. New approach, moved to Builder 3."),
            note(
              "m5",
              "Builder-3",
              "10:12",
              "Better, but tables still land one cell off when zoomed in. Asked the Lead for a stronger model.",
            ),
          ],
          candidates: [],
          rounds: [],
          links: [],
          grants: [],
          decisions: [],
          changes: [
            leadChange(
              "m43",
              HM("10:13"),
              "Opus 5.6 for #43 only",
              "Likely one more attempt instead of several. About $3, inside the $60. Sonnet 5.6 comes back when #43 is done.",
              { task: 43, wouldAsk: "Only if a request would take the goal past $60" },
            ),
          ],
          workspace: { state: "ready", path: null, branch: "factory/43-table-plan-drag", note: null, running: null },
          landing: null,
          cleanup: null,
          timeMs: null,
        },
      },
      open: async () => {
        await executeAction("factory.team.open", { member: "Builder-3" });
        useFactory.setState({ selected: 43 });
      },
    },
  );
}

const asked = (id: string, author: string, time: string, task: number, text: string, reason: string) =>
  said(id, author, time, text, {
    kind: "handoff",
    task,
    deliveries: [
      { id: `${id}-d`, to: "Lead", member: "Lead", state: "queued", atMs: HM(time), reason, answer: null, attempts: 1 },
    ],
  });

/** The account has nothing of the newest generation; the Builder has no other model named, so its work waits. */
function modelMissing(light: boolean): Scene {
  const f = tableForTwo();
  const named = f.team.map((r) => ({
    ...r,
    model: r.role === "builder" ? "claude-opus-5-6" : "claude-opus-5-5",
    fallback: [],
  }));
  const modelTrouble: ModelTrouble[] = [
    { role: "builder", model: "claude-opus-5-6", instead: null, sinceMs: HM("10:48") },
  ];
  const models = [offer(OLDER_ONLY)];
  return scene("10:57", { ...f, team: named, modelTrouble }, { models, light, dark: !light });
}

function LeadOffline(): Scene {
  const f = tableForTwo();
  const held = (since = "10:48") => ({
    reason: "blocked" as const,
    text: "Starts when the Lead is back",
    sinceMs: HM(since),
  });
  return scene("10:57", {
    ...f,
    columns: columns({ building: 3, testing: 2, needsYou: 3 }),
    cards: [
      card(47, { line: "Ready. Starts when the Lead is back.", hold: held() }),
      card(48, { order: 1, line: "Ready. Starts when the Lead is back.", hold: held() }),
      card(51, { order: 2, line: "After the release." }),
      card(52, { order: 3, line: "After #47.", after: [47], hold: held() }),
      card(44, {
        state: "building",
        checksTotal: 0,
        line: "Rewording the declined-card message.",
        people: ["Builder-2"],
        sinceMs: HM("09:32"),
      }),
      card(43, {
        state: "building",
        order: 1,
        checksTotal: 0,
        line: "Dragging a table onto the floor plan.",
        people: ["Builder-3"],
        sinceMs: HM("08:58"),
      }),
      card(46, {
        state: "building",
        order: 2,
        checksTotal: 0,
        line: "Working on the parts that need no extra access.",
        people: ["Builder-1"],
        sinceMs: HM("10:41"),
      }),
      card(42, {
        state: "testing",
        line: "Candidate B passed. The factory is merging it. No decision needed.",
        people: ["Tester-1"],
        checksPassed: 6,
        candidate: "B",
        sinceMs: HM("10:41"),
      }),
      card(45, {
        state: "testing",
        order: 1,
        line: "Measuring the menu page on a slow connection.",
        people: ["Tester-2"],
        checksPassed: 2,
        candidate: "A",
        sinceMs: HM("10:04"),
      }),
      ...f.cards.filter((c) => c.state === "needsYou" || c.state === "done"),
    ],
    members: with_(team, "Lead", {
      state: "notAnswering",
      activity: "Its provider reached a usage limit at 10:48.",
      sinceMs: HM("10:48"),
    }),
    usage: { ...f.usage, spendUsd: meter(25, 60) },
    leadTalk: [
      asked(
        "w1",
        "Builder-1",
        "10:51",
        46,
        "@Lead I need to edit `src/layout/spacing.ts`. One file, this attempt only.",
        "the Lead has not picked this up for 6 min",
      ),
      asked(
        "w2",
        "Tester-2",
        "10:54",
        45,
        "@Lead Can I keep the test browser until 11:30?",
        "second in line, for 3 min",
      ),
    ],
  });
}

function Decisions3(): Scene {
  const f = tableForTwo();
  const wait = {
    reason: "decision" as const,
    text: "Nothing new starts while three decisions wait",
    sinceMs: HM("11:06"),
  };
  const line3 = "Waits until you answer one decision.";
  const keep = decision("d43", "Table plan drag is ready. Keep it?", HM("11:06"), {
    kind: "result",
    task: 43,
    recommendation: "Keep it.",
    why: "All 4 checks passed. No check can say if dragging feels right, so this one is yours.",
    options: [
      { id: "keep", label: "Keep", detail: "It lands as the next version.", recommended: true },
      { id: "changes", label: "Ask for Changes", detail: "Your words start a new round.", recommended: false },
      { id: "stop", label: "Stop", detail: "Work ends. What was built is kept aside.", recommended: false },
    ],
  });
  const publish = decision("d54", "Publish Version 7?", HM("11:02"), {
    kind: "publish",
    task: 54,
    options: [
      { id: "publish", label: "Publish", detail: null, recommended: true },
      { id: "decline", label: "Not Now", detail: null, recommended: false },
    ],
  });
  return scene(
    "11:10",
    {
      ...f,
      flow: { state: "held", doneToday: 2, sentBack: 1, typicalMs: 90 * 60_000, stuck: [] },
      columns: columns(
        { building: 3, testing: 2, needsYou: 3 },
        { building: "One place is free. Nothing new starts while three decisions wait." },
      ),
      cards: [
        card(47, { line: line3, hold: wait }),
        card(52, { order: 1, line: line3, hold: wait }),
        card(53, { order: 2, line: line3, hold: wait }),
        card(51, { order: 3, line: "After the release." }),
        card(48, {
          state: "building",
          line: "Started before the hold, so it goes on.",
          people: ["Builder-2"],
          sinceMs: HM("11:02"),
        }),
        card(46, {
          state: "building",
          order: 1,
          checksTotal: 0,
          line: "Small fixes on narrow screens.",
          people: ["Builder-1"],
          sinceMs: HM("10:41"),
        }),
        card(44, {
          state: "testing",
          checksTotal: 4,
          line: "Candidate A. No check has failed.",
          people: ["Tester-1"],
          checksPassed: 1,
          candidate: "A",
          sinceMs: HM("11:00"),
        }),
        card(45, {
          state: "testing",
          order: 1,
          line: "Last measurement on a slow connection.",
          people: ["Tester-2"],
          checksPassed: 2,
          candidate: "A",
          sinceMs: HM("10:04"),
        }),
        card(43, {
          state: "needsYou",
          checksTotal: 4,
          checksPassed: 4,
          costUsd: 6.3,
          line: "Built and tested. Does dragging feel right?",
          people: ["Builder-3", "Tester-1"],
          sinceMs: HM("11:06"),
        }),
        card(50, {
          state: "needsYou",
          order: 1,
          checksTotal: 0,
          line: "Changes a payment rule. The Lead cannot approve that.",
          people: ["Lead"],
          sinceMs: HM("09:58"),
        }),
        card(54, {
          state: "needsYou",
          order: 2,
          title: "Publish Version 7",
          size: "small",
          line: "Puts it on the public address. Only you can publish.",
          people: ["Lead"],
          sinceMs: HM("11:02"),
        }),
        landed(42, 7, 4.1, HM("10:58"), { people: ["Builder-1", "Tester-1"] }),
        ...f.cards.filter((c) => c.state === "done"),
      ],
      versions: [
        { ...f.versions[0]!, number: 7, task: 42, title: "Finish mobile checkout" },
        ...f.versions.map((v) => ({ ...v, current: false })),
      ],
      decisions: [{ ...keep, askedMs: HM("09:50") }, paymentRule, publish],
      usage: { ...f.usage, spendUsd: meter(27, 60) },
      briefing: briefing(f, {
        atMs: HM("11:10"),
        now: [line("2 building, 2 in testing. They carry on.")],
        since: [line("#42 landed as Version 7 at 10:58.", 42)],
        next: [line("#47 Email confirmation, as soon as you answer any one of the three.", 47)],
        watch: [],
        needsYou: [line("Three decisions. They are below, one at a time.")],
      }),
    },
    { open: () => useFactory.setState({ selected: 43 }) },
  );
}

function empty(): FactorySnapshot {
  const f = tableForTwo();
  return {
    ...f,
    cards: [],
    setAside: [],
    versions: [],
    decisions: [],
    members: idleTeam,
    flow: { state: "idle", doneToday: 0, sentBack: 0, typicalMs: null, stuck: [] },
    columns: columns({ building: 3, testing: 2, needsYou: 3 }),
    usage: { ...f.usage, spendUsd: meter(0, 60) },
    briefing: {
      atMs: HM("09:02"),
      sinceMs: HM("09:02"),
      now: [line("Nothing is being built.")],
      since: [],
      next: [line("Nothing is planned.")],
      watch: [],
      needsYou: [],
    },
    leadTalk: [
      said(
        "e1",
        "Lead",
        "09:02",
        "Tell me what you want next, in a sentence. I will ask if something is unclear, then put cards in Planned.",
      ),
    ],
  };
}

/** Work lands by pull request: a card waits in review, the Lead looks for the ticket of one, and one asks for its pull request. */
function PullRequests(): Scene {
  const f = tableForTwo();
  const open = decision("d43", "Table plan drag is ready. Open its pull request?", HM("11:06"), {
    kind: "pullRequest",
    task: 43,
    why: "All 4 checks passed. feature/ORD-724-table-plan-drag is pushed and a pull request opened into main.",
    recommendation: "Open the pull request",
    impact: [
      "Title: [ORD-724] Table plan drag",
      "ORD-724 moves to review in Jira.",
      "Fixes for review comments are pushed to it without asking again.",
      "It lands when the pull request is merged.",
    ],
    options: [
      {
        id: "open",
        label: "Open Pull Request",
        detail: "The branch is pushed and the pull request opened.",
        recommended: true,
      },
      { id: "changes", label: "Ask for Changes", detail: "Your words start a new round.", recommended: false },
      { id: "stop", label: "Stop", detail: "Work ends. What was built is kept aside.", recommended: false },
    ],
  });
  const review = (id: number, over: Partial<PullRequest>): PullRequest => ({
    provider: "azureDevOps",
    id,
    url: `https://dev.azure.com/example/project/_git/repo/pullrequest/${id}`,
    title: "",
    source: "",
    target: "main",
    state: "open",
    approvals: 0,
    rejections: 0,
    checks: null,
    threads: 0,
    candidate: "A",
    pushed: "4f1c2ab",
    mergeCommit: null,
    openedMs: HM("10:20"),
    checkedMs: HM("11:08"),
    ...over,
  });
  return scene(
    "11:10",
    {
      ...f,
      delegation: { ...f.delegation, autoLand: false, landing: { type: "pullRequest", target: null } },
      cards: [
        card(47, {
          line: "The Lead is looking for its Jira ticket.",
          ticket: null,
          hold: { reason: "blocked", text: "The Lead is looking for its Jira ticket.", sinceMs: HM("10:40") },
        }),
        ...f.cards.filter((c) => c.state === "planned" && c.id !== 47),
        card(44, {
          state: "review",
          ticket: "ORD-722",
          line: "Waits for review.",
          checksTotal: 3,
          checksPassed: 3,
          sinceMs: HM("10:20"),
          pullRequest: review(8768, {
            title: "[ORD-722] Clearer declined-card message",
            source: "fix/ORD-722-declined-card-message",
            approvals: 1,
            checks: "build running",
          }),
        }),
        card(46, {
          state: "review",
          order: 1,
          ticket: "ORD-726",
          line: "A reviewer asked for a change. Builder-1 is on it.",
          checksTotal: 2,
          checksPassed: 2,
          people: ["Builder-1"],
          sinceMs: HM("09:40"),
          pullRequest: review(8771, {
            title: "[ORD-726] Narrow-screen fixes",
            source: "feature/ORD-726-narrow-screen-fixes",
            threads: 2,
            checks: "build passed",
            openedMs: HM("09:40"),
          }),
        }),
        card(43, {
          state: "needsYou",
          ticket: "ORD-724",
          checksTotal: 4,
          checksPassed: 4,
          costUsd: 6.3,
          line: "Built and tested. Open its pull request?",
          people: ["Builder-3", "Tester-1"],
          sinceMs: HM("11:06"),
        }),
        ...f.cards.filter((c) => c.state === "done"),
      ],
      decisions: [open],
    },
    { open: () => useFactory.setState({ selected: 44 }) },
  );
}

/** A Jira ticket the board only shows, as the host reads it every few minutes. */
function jiraCard(id: number, key: string, title: string, state: TaskState, over: Partial<Mirror> = {}) {
  const mirror: Mirror = {
    kind: "assigned",
    key,
    status: "ToDo",
    category: "new",
    issueType: "Story",
    assignee: "Dana",
    updated: "2026-12-22T09:49:35.000+0000",
    pullRequests: [],
    gone: false,
    ...over,
  };
  return card(id, {
    title,
    state,
    line: `${mirror.status} in Jira`,
    external: {
      provider: "Jira",
      label: key,
      url: `https://jira.example.org/browse/${key}`,
      state: mirror.status,
      pending: null,
    },
    mirror,
  });
}

/** The board of a team that works from Jira: the person's tickets stand beside the team's own work. */
function JiraTickets(): Scene {
  const base = PullRequests();
  const pr = (id: number, status: string, source: string) => ({
    id,
    title: `[${source.split("/")[1]!.slice(0, 7)}] ${source}`,
    url: `https://dev.azure.com/example/project/_git/repo/pullrequest/${id}`,
    status,
    draft: false,
    source,
    target: "main",
    approvals: status === "completed" ? 2 : 0,
  });
  const tickets = [
    jiraCard(60, "ORD-692", "Validate the address on save", "planned"),
    jiraCard(61, "ORD-799", "Rehearse the restore from backup", "review", {
      status: "Review",
      category: "indeterminate",
      pullRequests: [pr(8801, "active", "feature/ORD-799-restore-rehearsal")],
    }),
    jiraCard(62, "ORD-670", "Store discount overrides per customer", "testing", {
      status: "Testing",
      category: "indeterminate",
      pullRequests: [pr(8790, "completed", "feature/ORD-670-discount-overrides")],
    }),
    jiraCard(63, "ORD-819", "Discount overrides page for support users", "review", {
      kind: "following",
      status: "Review",
      category: "indeterminate",
      assignee: "Jo",
    }),
  ];
  const factory = base.factory!;
  return { ...base, factory: { ...factory, cards: [...factory.cards, ...tickets] } };
}

const DELIVERED = ["Opening hours", "Footer links", "Photo gallery", "Address and map", "Image sizes", "Privacy page"];

function FirstBoard(): Scene {
  const f = empty();
  return scene("14:20", {
    ...f,
    flow: { ...f.flow, state: "flowing" },
    cards: [
      card(38, { next: true, line: "Being assigned now.", people: [], checksTotal: 3 }),
      card(40, { order: 1, people: [], checksTotal: 4, line: "Started before. Allergy notes are missing." }),
      card(41, { order: 2, people: [], checksTotal: 5, line: "Checkout needs this first." }),
      card(42, { order: 3, line: "After #41.", after: [41] }),
      card(43, { order: 4, checksTotal: 4, line: "Can run beside the others." }),
      card(44, { order: 5, line: "After #42.", after: [42], priority: "normal" }),
      card(45, { order: 6, line: "After #40.", after: [40] }),
      card(46, { order: 7, line: "Last, before polish." }),
      ...Array.from({ length: 37 }, (_, i) =>
        landed(i + 1, null, null, at("12:00", -3 - i), {
          title: DELIVERED[i % DELIVERED.length],
          line: "Delivered before the factory started. Nothing recorded shows it was checked.",
          people: [],
        }),
      ),
    ],
    members: with_(idleTeam, "Lead", { state: "working", activity: "giving out the first tasks" }),
    briefing: {
      atMs: HM("14:20"),
      sinceMs: HM("14:20"),
      now: [line("I am giving #38 Home page to Builder 1.", 38)],
      since: [],
      next: [line("#40 Menu page and #43 Table plan drag start beside it, in a few minutes.", 40)],
      watch: [],
      needsYou: [],
    },
    leadTalk: [
      said(
        "f1",
        "Lead",
        "14:20",
        "The pages come first, because checkout needs the booking form. The first result to look at will be the home page. You can close the IDE. The team works on atlas and keeps going.",
      ),
    ],
  });
}

function BoardLong(): Scene {
  const f = tableForTwo();
  const text = (id: number, title: string, line: string) => {
    const c = f.cards.find((x) => x.id === id)!;
    return { ...c, title, line };
  };
  return scene(
    "10:10",
    {
      ...f,
      setAside: [],
      columns: columns({ building: 3, testing: 2, needsYou: 3 }),
      cards: [
        {
          ...text(
            47,
            "Bestätigungs-E-Mail nach erfolgreicher Tischreservierung versenden",
            "Beginnt, sobald jemand frei ist.",
          ),
          priority: "high",
        },
        text(52, "Tagesübersicht für das Servicepersonal", "Nach #47."),
        text(44, "Zahlungswiederherstellung: Formulierungen", "Meldung bei abgelehnter Karte wird überarbeitet."),
        text(43, "Tischplan per Ziehen und Ablegen", "Tisch auf den Grundriss ziehen."),
        text(42, "Mobilen Bezahlvorgang fertigstellen", "Kandidat A. Eine Prüfung fehlgeschlagen."),
        text(50, "Karte bei Tischreservierung vorab autorisieren", "Ändert eine Zahlungsregel."),
        text(41, "Reservierungsformular", ""),
        // A plan as long as a real one: scrolling and typing stay quick.
        ...Array.from({ length: 400 }, (_, i) =>
          card(200 + i, {
            order: 10 + i,
            title: `Aufgabe ${i + 1}`,
            line: "Später.",
            size: i % 3 ? "small" : "medium",
            checksTotal: (i % 5) + 1,
          }),
        ),
      ],
    },
    { side: null, open: () => useFactory.setState({ selected: 50 }) },
  );
}

const small = () => scene("10:10", tableForTwo(), { side: null, open: () => useFactory.setState({ selected: 50 }) });

function Resume(): Scene {
  const f = tableForTwo();
  return scene(
    "14:21",
    {
      ...f,
      host: { ...f.host, asOfMs: HM("14:21") },
      decisions: [],
      usage: { ...f.usage, spendUsd: meter(28, 60) },
      cards: [
        card(52, { line: "As soon as there is room." }),
        card(47, {
          state: "building",
          checksTotal: 0,
          line: "Sending the confirmation.",
          people: ["Builder-2"],
          sinceMs: HM("13:20"),
        }),
        card(43, {
          state: "testing",
          line: "Candidate B.",
          people: ["Tester-2"],
          checksPassed: 3,
          candidate: "B",
          sinceMs: HM("13:40"),
        }),
        card(44, {
          state: "testing",
          order: 1,
          checksTotal: 4,
          line: "Candidate A.",
          people: ["Tester-1"],
          checksPassed: 1,
          candidate: "A",
          sinceMs: HM("13:50"),
        }),
        ...f.cards.filter((c) => c.state === "done"),
      ],
      members: [
        ...with_(
          with_(with_(team, "Builder-1", { state: "idle", task: null, activity: null }), "Builder-3", {
            state: "idle",
            task: null,
            activity: null,
          }),
          "Builder-2",
          busy(47, "Email confirmation", "13:20"),
        ),
      ],
      briefing: briefing(f, {
        atMs: HM("14:20"),
        now: [line("3 of 3 going again.")],
        since: [line("atlas lost power for two minutes.")],
        next: [],
        watch: [],
        needsYou: [],
      }),
      resumed: {
        downMs: HM("14:02"),
        upMs: HM("14:04"),
        reason: "Power cut. Three tasks were in the middle of work.",
        tasks: [
          {
            task: 47,
            title: "Email confirmation",
            member: "Builder-2",
            saved: "Step 5 of 9, saved 14:01",
            cutOff: "Step 6, editing one file",
            resumedAt: "Step 6, from its start",
          },
          {
            task: 43,
            title: "Table plan drag",
            member: "Tester-2",
            saved: "Check 3 of 5, saved 14:00",
            cutOff: "Check 4, half run",
            resumedAt: "Check 4, from its start",
          },
          {
            task: 44,
            title: "Payment recovery copy",
            member: "Tester-1",
            saved: "Check 1 of 4, saved 13:58",
            cutOff: "Check 2, a test payment",
            resumedAt: "Asked the test provider first. It had gone through, so it was not sent again",
          },
        ],
        kept: [
          "Every message, decision and access you gave",
          "Files in all three worktrees, unsaved agent edits too",
          "Your unsaved edit in PayFooter.tsx",
          "Results of checks that had finished",
        ],
        redone: ["Three half-finished steps, about 4 minutes of work and $0.20."],
        held: [],
      },
      leadTalk: [
        handled("r1", "14:02", "atlas went down"),
        said(
          "r3",
          "Lead",
          "14:05",
          "atlas lost power for two minutes. All three tasks are going again from their last saved step. One test payment was already through, so I did not let it run twice.",
        ),
        said("r4", "You", "14:20", "What if it happens at night?"),
        said(
          "r5",
          "Lead",
          "14:20",
          "The same. It does not need this window or you. You would read about it in the morning update.",
        ),
      ],
    },
    {
      open: async () => {
        const { setView } = await import("../../board/view");
        setView("table-for-two", { resume: true });
      },
    },
  );
}

function Reconnect(): Scene {
  const f = tableForTwo();
  return scene(
    "10:20",
    {
      ...f,
      host: { ...f.host, connected: false, asOfMs: HM("10:02") },
      setAside: [],
      cards: f.cards.map((c) =>
        c.id === 42
          ? { ...c, line: "Being tried out since 09:59.", checksPassed: 1, checksFailed: 0 }
          : c.id === 45
            ? { ...c, checksPassed: 0 }
            : c.id === 50
              ? { ...c, line: "Answer it when atlas is connected, or from the command line." }
              : c,
      ),
      briefing: briefing(f, {
        atMs: HM("10:02"),
        now: [line("3 building, 2 in testing. Candidate A of #42 is with Tester 1.")],
        since: [],
        next: [line("#47 Email confirmation, when a Builder is free.")],
        needsYou: [line("#50 would change a payment rule. It waits for you. Nobody else answers it.")],
      }),
    },
    {
      open: () =>
        useFactory.setState({
          drafts: { lead: "After #42, can we look at the booking email? I want it to show the table number." },
        }),
    },
  );
}

function Closed(): Scene {
  const f = coinRun();
  return scene(
    "14:08",
    {
      ...f,
      cards: [
        coinCard(9, { next: true, line: "Starts as soon as there is room." }),
        coinCard(8, { order: 1, line: "After #9.", after: [9] }),
        coinCard(10, { order: 2, line: "After #7, so each coin makes one sound.", after: [7] }),
        coinCard(7, {
          state: "building",
          priority: "normal",
          checksTotal: 0,
          line: "Changing the score.",
          people: ["Builder-1"],
          sinceMs: HM("14:02"),
        }),
      ],
      versions: [],
      flow: { ...f.flow, doneToday: 0 },
      briefing: briefing(f, {
        atMs: HM("14:08"),
        now: [line("Builder 1 is on #7 Score 10 per coin.", 7)],
        since: [],
        next: [line("Tester 1 plays it when a candidate is ready.")],
        watch: [line("This Mac has to stay awake while the team works.")],
      }),
    },
    {
      projects: [{ root: "/work/table-for-two", title: "Table for Two", paused: false, running: 3, needsYou: 0 }],
      open: async () => void (await import("../../board/leaving")).askBeforeQuit(),
    },
  );
}

/** The card of the title bar's button for the Lead, whose question waits. */
function SessionCard(): Scene {
  const f = tableForTwo();
  return scene(
    "10:10",
    { ...f, members: f.members.map((m) => ({ ...m, session: sessionOf(m.name) })) },
    {
      open: async () => {
        useFactory.setState({ selected: 50 });
        const { putSessions } = await import("../task-sessions");
        const { useAgents } = await import("@/features/agents/store");
        const seated = f.members.filter((m) => m.role === "lead" || m.state === "working").slice(0, 4);
        await putSessions(
          seated.map((m) => {
            const title = f.cards.find((c) => c.id === m.task)?.title;
            return {
              name: m.name,
              title: title ? `${m.label} · #${m.task} ${title}` : m.label,
              branch: "main",
              since: "09:58",
              steps: [],
            };
          }),
        );
        // As the host seats them: the Lead in the project's own folder, the others in worktrees of their own.
        useAgents.setState((s) => ({
          tasks: new Map(
            [...s.tasks].map(([id, t]) => {
              const m = seated.find((x) => sessionOf(x.name) === id);
              if (!m) return [id, t];
              const seat = {
                project: f.projectId,
                member: m.name,
                role: m.role,
                ...(m.task === null ? {} : { task: m.task }),
              };
              return [
                id,
                {
                  ...t,
                  factory: seat,
                  cwd: `/worktrees/${m.name}`,
                  ...(m.role === "lead" ? { isolation: "local" as const } : {}),
                },
              ];
            }),
          ),
        }));
        await new Promise((r) => setTimeout(r, 300));
        const slots = [...document.querySelectorAll<HTMLElement>('[data-testid="session-slot"]')];
        slots.find((s) => s.getAttribute("aria-label")?.startsWith("Lead"))?.focus();
      },
    },
  );
}

/** Another tool runs the project: the board shows its work and offers no change. */
function Outside(): Scene {
  const f = tableForTwo();
  const outside = (id: number, label: string, state: string, pending: string | null = null) => ({
    external: { provider: "GitHub", label, url: null, state, pending },
    people: [],
    checksTotal: 0,
    checksPassed: 0,
    checksFailed: 0,
    costUsd: null,
    version: null,
    id,
  });
  return scene("10:10", {
    ...f,
    external: "inspect",
    stages: [],
    members: [],
    decisions: [],
    versions: [],
    setAside: [],
    leadTalk: [],
    columns: columns({}),
    flow: { ...f.flow, sentBack: 0, typicalMs: null, stuck: [] },
    cards: [
      card(52, { ...outside(52, "#52", "Ready"), order: 0, line: "" }),
      card(44, { ...outside(44, "#44", "In progress"), state: "building", order: 0, line: "Claimed by writer-2" }),
      card(42, {
        ...outside(42, "#42", "In review", "Proof not recorded yet"),
        state: "testing",
        order: 0,
        line: "Pull request open. Its proof has not arrived.",
      }),
      card(41, { ...outside(41, "#41", "Done"), state: "done", line: "" }),
    ],
    briefing: {
      ...f.briefing,
      now: [line("The Issues are placed on the board. Nobody of this factory works here while Quipu is in charge.")],
      since: [],
      next: [],
      watch: [line("The proof of #42 has not arrived. It is missing, not passed.", 42)],
      needsYou: [],
    },
  });
}

export const boardScenes: Scenes = {
  Board: board,
  BoardDark: () => ({ ...board(), dark: true }),
  BoardEmpty: () => scene("09:02", empty()),
  BoardLong,
  BoardSmall: small,
  FirstBoard,
  Briefing,
  PlanTalk,
  Morning,
  TeamView,
  Routing,
  LeadOffline,
  ModelMissing: () => modelMissing(false),
  ModelMissingLight: () => modelMissing(true),
  Decisions3,
  PullRequests,
  JiraTickets,
  SessionCard,
  Outside,
  Closed,
  TurnedOff: () => ({
    factory: null,
    off: coinRun(),
    open: async () => void (await executeAction("factory.board.open")),
  }),
  CoinBoard: () => scene("14:17", coinRun(), { open: () => useFactory.setState({ selected: null }) }),
  KindsTwo: () =>
    scene("14:17", coinRun(), { side: null, open: async () => (await import("../KindsTwo")).openKinds() }),
  Statuses: () => statuses(false),
  StatusesLight: () => statuses(true),
  Resume,
  Reconnect,
};

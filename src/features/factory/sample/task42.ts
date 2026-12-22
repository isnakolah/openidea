/** Task #42, Finish mobile checkout: one task from the first request to Done, at any moment of its day. */
import type {
  Delivery,
  Grant,
  LeadChange,
  Member,
  Message,
  Round,
  TaskCard,
  TaskCheck,
  TaskDetail,
  TaskLink,
} from "@/platform/ipc";
import { at, builder1, busy, designer, lead, tester1 } from "./people";
import { card, leadChange } from "./table";
import { INSET, ROOT } from "./task-files";
import { candidate, checksOf, delivery, detailOf, event, grant, link, proof, say } from "./task-parts";

export const BRANCH = "factory/42-mobile-checkout";
/** The Agents session that is each person's work. */
export const sessionOf = (name: string) => `sample-${name.toLowerCase()}`;
export const placed = (member: Member, branch: string, over: Partial<Member> = {}): Member => ({
  ...member,
  session: sessionOf(member.name),
  worktree: ROOT,
  branch,
  ...over,
});

const CHECKS = [
  "Order summary shows items, total and time",
  "Pay is visible and reachable at 375 px",
  "Declined card: message shown, table kept",
  "Retry after a decline charges once",
  "Keyboard reaches every field, focus is visible",
  "No layout jump when the keyboard opens",
];

const pictureA = proof("checkout-a", "screenshot", "Checkout at 375 px", null);
const pictureB = proof("checkout-b", "screenshot", "Checkout at 375 px", null);
export const recordingA = proof(
  "recording-a",
  "recording",
  "Check 2 on candidate A",
  "375 × 812, after filling the card fields",
  41_000,
);
const layout = proof("checkout-layout", "screenshot", "checkout-375-annotated.png", "Two notes on the approved layout");
const recordingB = proof("recording-b", "recording", "Checkout at 375 px", "Recording · 0:38");
const measured = proof("measured-b", "measurement", "Measurements", "Layout shift 0.02 when the keyboard opens");

const PAY_IN_VIEW = "The Pay button is fully visible and can be pressed.";
const FOOTER = "A fixed footer, 54 px tall, sits on top of Pay. Scrolling never uncovers it.";

export const insetGrant = (state: "active" | "ended"): Grant =>
  grant("grant-inset", 42, "Builder-1", INSET, "Pay moves with the keyboard. This file measures it.", "10:26", {
    state,
    until: "for this attempt only",
    answeredMs: at("10:26"),
    answeredBy: "Lead",
    endedMs: state === "ended" ? at("10:41") : null,
    used: state === "ended" ? "1 file changed" : null,
  });

export const onePage: LeadChange = leadChange(
  "change-51",
  at("10:33"),
  "Added #51 Single-page checkout to Planned",
  "Related to #42, from your question at 10:31.",
  { task: 51, wouldAsk: "Only if it would take the goal past $60" },
);

/** Everything said on #42, each request as it ended. */
const talk = (): Message[] => [
  say("m1", "Lead", "09:12", "@Builder-1 Please implement mobile checkout using the approved layout.", {
    deliveries: [delivery("Builder-1", "Builder-1", "answered", "09:12")],
  }),
  say(
    "m2",
    "Builder-1",
    "09:14",
    "Starting with the order summary and card fields, then the declined card, then the footer.",
  ),
  say(
    "m3",
    "Builder-1",
    "09:58",
    "@Tester Candidate A is ready. Please verify the narrow layout and payment recovery.",
    {
      kind: "handoff",
      candidate: "A",
      round: 1,
      trail: {
        session: sessionOf("Builder-1"),
        summary: "Builder 1 worked 46 min · Edited 6 files · Ran 14 commands",
        durationMs: 46 * 60_000,
      },
      deliveries: [
        delivery("Tester", "Tester-1", "answered", "09:59", { reason: "Tester 2 is busy on #45", answer: "m7" }),
      ],
    },
  ),
  event("m4", "09:59", "**Moved to Testing**", { proof: [pictureA], candidate: "A" }),
  event("m4b", "10:06", "**Run interrupted** · resumed from check 4 at 10:07"),
  say("m5", "You", "10:09", "@Tester-1 Why did check 2 fail?"),
  say(
    "m6",
    "Tester-1",
    "10:09",
    "At 375 px the footer is fixed to the bottom and covers Pay. I can scroll, but Pay never comes out from under it. I am still running check 6 and will report when the run ends.",
    { replyTo: "m5" },
  ),
  say(
    "m7",
    "Tester-1",
    "10:14",
    "Five of six passed. @Builder-1 The footer covers Pay at 375 px. Recording attached.",
    {
      kind: "result",
      candidate: "A",
      proof: [recordingA],
      deliveries: [delivery("Builder-1", "Builder-1", "answered", "10:16", { reason: "queued 2 min behind #46" })],
    },
  ),
  event("m8", "10:16", "**Back to Building** · sent back once", { kind: "round", round: 2 }),
  say("m9", "Builder-1", "10:18", "@Designer Can you confirm where the payment action belongs?", {
    deliveries: [delivery("Designer", "Designer", "answered", "10:24", { reason: "picked up 10:19", answer: "m10" })],
  }),
  say("m10", "Designer", "10:24", "Keep it below the order summary. Here is the annotated narrow layout.", {
    proof: [layout],
  }),
  say(
    "m11",
    "Builder-1",
    "10:26",
    "@Lead I need to edit the shared keyboard inset helper. The checkout component alone cannot keep Pay visible. One file, this attempt only.",
    {
      kind: "grant",
      grant: "grant-inset",
      deliveries: [delivery("Lead", "Lead", "answered", "10:26", { answer: "m12" })],
    },
  ),
  say("m12", "Lead", "10:26", "Approved for this attempt. Run the shared layout tests before handing it back.", {
    grant: "grant-inset",
  }),
  say(
    "m13",
    "Builder-1",
    "10:29",
    "The helper only hears the keyboard open, not the page scroll after it. I am adding the scroll case.",
  ),
  say("m14", "You", "10:31", "Could we redesign the whole checkout as one page?", {
    deliveries: [delivery("Lead", "Lead", "passedOn", "10:31", { reason: "it goes beyond #42" })],
  }),
  say(
    "m15",
    "Lead",
    "10:33",
    "That is a different outcome from #42, so I made it its own task and planned it for after the release. Starting it now would redo the copy Builder 2 is writing on #44. The footer fix on #42 continues.",
    { kind: "change", change: "change-51", links: [51] },
  ),
  event("m16", "10:33", "**Lead added #51 to Planned**"),
  say("m17", "Builder-1", "10:41", "@Tester-1 Candidate B is ready for another run.", {
    kind: "handoff",
    candidate: "B",
    round: 2,
    trail: {
      session: sessionOf("Builder-1"),
      summary: "Builder 1 worked 25 min · Edited 3 files · Ran 9 commands",
      durationMs: 25 * 60_000,
    },
    deliveries: [delivery("Tester-1", "Tester-1", "answered", "10:55", { answer: "m18" })],
  }),
  say("m18", "Tester-1", "10:55", "Six of six passed. Here is the proof.", {
    kind: "result",
    candidate: "B",
    proof: [recordingB, measured],
    trail: {
      session: sessionOf("Tester-1"),
      summary: "Tester 1 worked 14 min · Ran 6 checks",
      durationMs: 14 * 60_000,
    },
  }),
  event("m19", "10:58", "**Integrated on main** · e2b7a90", { kind: "landed", candidate: "B", proof: [pictureB] }),
];

const A = candidate("A", 1, "a3f9c1e0", "Builder-1", "09:58", 6, 212, 38);
const B = candidate("B", 2, "c81d4b72", "Builder-1", "10:41", 3, 41, 17);
const roundOne: Round = {
  number: 1,
  askedMs: at("09:12"),
  readyMs: null,
  asked: [],
  changed: [],
  rechecked: [],
  costUsd: null,
  quick: false,
};
const roundTwo: Round = {
  number: 2,
  askedMs: at("10:16"),
  readyMs: null,
  asked: ["Pay stays below the order summary. The footer scrolls with the page and is never fixed."],
  changed: [],
  rechecked: [],
  costUsd: null,
  quick: false,
};

export const links42 = (): TaskLink[] => [
  link(
    "l1",
    "plannedIn",
    null,
    "Mobile checkout: layout and six checks",
    "08:36",
    "You approved the plan here. The checks were locked.",
  ),
  link("l2", "dependsOn", 41, "Booking form", "08:36", "Gives checkout the booking."),
  link(
    "l3",
    "child",
    48,
    "Regression test: Pay stays visible with the keyboard open",
    "10:17",
    "Approved by the Lead, inside your goal.",
    { message: "m7" },
  ),
  link(
    "l4",
    "duplicate",
    49,
    "Pay hidden on small phones",
    "10:20",
    "Found by Tester 2. Their message now sits in this conversation.",
  ),
  link(
    "l5",
    "related",
    51,
    "Single-page checkout",
    "10:33",
    "A different outcome. The Lead planned it for after the release.",
    { message: "m14" },
  ),
];

/** Something found on the way that is not part of #42. */
export const termsLink = (): Message =>
  say(
    "m16b",
    "Builder-1",
    "10:35",
    "The Terms link in the footer opens a page that does not exist yet. That is not part of #42, so I left it alone.",
    { task: 42 },
  );

/** #42 at `time`, as someone opening it then sees it. */
export function task42(time: string, over: Partial<TaskDetail> = {}, cardOver: Partial<TaskCard> = {}): TaskDetail {
  const now = at(time);
  const passedBy = (t: string) => now >= at(t);
  const done = passedBy("10:58");
  const testing = !done && ((passedBy("09:59") && !passedBy("10:16")) || passedBy("10:41"));
  const second = passedBy("10:41");
  const states: TaskCheck["state"][] = second
    ? passedBy("10:55")
      ? ["passed", "passed", "passed", "passed", "passed", "passed"]
      : ["running"]
    : passedBy("10:14")
      ? ["passed", "failed", "passed", "passed", "passed", "passed"]
      : passedBy("10:08")
        ? ["passed", "failed", "passed", "passed", "passed", "running"]
        : passedBy("10:04")
          ? ["passed", "failed", "passed", "running"]
          : passedBy("09:59")
            ? ["running"]
            : [];
  const checks = checksOf(
    CHECKS,
    states,
    second ? "B" : "A",
    states[1] === "failed" ? { 1: { note: FOOTER, expected: PAY_IN_VIEW, proof: [recordingA] } } : undefined,
  );
  const people = [
    lead,
    done || testing
      ? placed(builder1, BRANCH, done || !testing ? {} : { state: "idle", task: 42, activity: "handed off" })
      : placed(builder1, BRANCH, busy(42, "Finish mobile checkout", passedBy("10:16") ? "10:16" : "09:12")),
    ...(passedBy("09:59")
      ? [
          testing
            ? placed(tester1, BRANCH, second ? { sinceMs: at("10:41") } : {})
            : placed(tester1, BRANCH, { state: "idle", task: null, activity: null, sinceMs: null }),
        ]
      : []),
    ...(passedBy("10:19") ? [designer] : []),
  ];
  const candidates = [
    ...(passedBy("09:58") ? [{ ...A, state: passedBy("10:14") ? ("returned" as const) : ("testing" as const) }] : []),
    ...(second ? [{ ...B, state: done ? ("integrated" as const) : ("testing" as const) }] : []),
  ];
  const rounds: Round[] = [
    { ...roundOne, readyMs: second ? at("10:14") : null },
    ...(passedBy("10:16")
      ? [
          {
            ...roundTwo,
            readyMs: passedBy("10:55") ? at("10:55") : null,
            costUsd: done ? 1.6 : null,
            changed: passedBy("10:55") ? [{ what: CHECKS[1]!, before: "A failed", after: "B passed" }] : [],
            rechecked: passedBy("10:55") ? ["the other five checks, passed on both"] : [],
          },
        ]
      : []),
  ];
  const said = talk().filter((m) => m.atMs <= now && m.id !== "m4b");
  // A request is answered only once its answer is there.
  const open = (d: Delivery): Delivery =>
    d.answer !== null && !said.some((m) => m.id === d.answer) ? { ...d, state: "pickedUp", answer: null } : d;
  return detailOf(
    card(42, {
      state: done ? "done" : testing ? "testing" : "building",
      candidate: second ? "B" : passedBy("09:58") ? "A" : null,
      people: testing ? ["Tester-1"] : ["Builder-1"],
      returns: passedBy("10:16") ? 1 : 0,
      checksPassed: states.filter((s) => s === "passed").length,
      checksFailed: states.filter((s) => s === "failed").length,
      sinceMs: done
        ? at("10:58")
        : second
          ? at("10:41")
          : passedBy("10:16")
            ? at("10:16")
            : testing
              ? at("09:59")
              : at("09:12"),
      costUsd: done ? 4.1 : null,
      version: done ? 7 : null,
      ...cardOver,
    }),
    {
      goal: "A guest can review the booking and pay the deposit on a phone.",
      includes: ["The checkout page at 375 px and wider", "The message for a declined card"],
      excludes: ["Changing how the card is charged"],
      mayTouch: ["src/checkout/**", "tests/**"],
      mustNotTouch: ["src/payments/rules/**"],
      checks,
      people,
      messages: said.map((m) => ({ ...m, deliveries: m.deliveries.map(open) })),
      candidates,
      rounds,
      links: links42().filter((l) => l.atMs <= now),
      grants: passedBy("10:26") ? [insetGrant(second ? "ended" : "active")] : [],
      changes: passedBy("10:33") ? [onePage] : [],
      workspace: { state: "ready", path: ROOT, branch: BRANCH, note: null, running: "http://atlas:5173/checkout" },
      landing: done
        ? {
            version: 7,
            commit: "e2b7a90c",
            branch: "main",
            atMs: at("10:58"),
            candidate: "B",
            rechecked: 6,
            unsteady: [],
            suitePassed: 41,
            suiteTotal: 41,
            recoveryKept: true,
          }
        : null,
      timeMs: done ? 106 * 60_000 : null,
      ...over,
    },
  );
}

export const interruptedLine = () => talk().find((m) => m.id === "m4b")!;

/** Changes one message of a task. */
export const withMessage = (detail: TaskDetail, id: string, over: Partial<Message>): TaskDetail => ({
  ...detail,
  messages: detail.messages.map((m) => (m.id === id ? { ...m, ...over } : m)),
});

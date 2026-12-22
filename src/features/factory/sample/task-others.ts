/** The other tasks of Table for Two that a screen opens: #41, #43, #44, #47 and #50. */
import type { TaskDetail } from "@/platform/ipc";
import { architect, at, builder2, builder3, busy, designer, lead, reviewer, tester1, tester2 } from "./people";
import { card, landed, message, paymentRule } from "./table";
import { HOLD, holdPatch, ROOT } from "./task-files";
import { candidate, checksOf, delivery, detailOf, event, grant, link, proof, say } from "./task-parts";
import { placed, sessionOf } from "./task42";

/** #47, planned and next. */
export const task47 = (): TaskDetail =>
  detailOf(card(47, { next: true, line: "Starts when a Builder is free, in about 20 minutes" }), {
    goal: "A guest who books a table gets an email with everything they need to turn up.",
    includes: [
      "One email, sent when the booking is saved",
      "Date, time, guests, table and the phone number",
      "A wide and a narrow layout",
    ],
    excludes: [
      "Reminders the day before",
      "Changing or cancelling from the email",
      "Mail to real guests: a test mailbox is used until launch",
    ],
    checks: checksOf([
      "The email arrives within one minute of booking",
      "Date, time, guests and table match the booking",
      "If sending fails, it is retried and the booking is kept",
      "No card details appear in the email",
    ]),
    people: [lead, architect, designer],
    links: [link("l47", "dependsOn", 41, "Booking form", "08:36", "The booking record from")],
    messages: [
      message(
        "p1",
        "Lead",
        at("15:05", -1),
        "@Architect @Designer What does the email need from the booking, and what should it look like?",
        {
          deliveries: [
            { ...delivery("Architect", "Architect", "answered", "15:12", { answer: "p2" }), atMs: at("15:12", -1) },
            { ...delivery("Designer", "Designer", "answered", "15:48", { answer: "p3" }), atMs: at("15:48", -1) },
          ],
        },
      ),
      message(
        "p2",
        "Architect",
        at("15:12", -1),
        "Five things: name, date and time, guests, table and email address. #41 saves them in one record, so #47 only reads it. Start it after #41.",
      ),
      message(
        "p3",
        "Designer",
        at("15:48", -1),
        "Both layouts are attached. Date and time come first, because that is what people open the email for.",
        {
          proof: [
            proof("email-narrow", "screenshot", "confirmation-email-narrow.png", "375 px"),
            proof("email-wide", "file", "confirmation-email-wide.png", "600 px"),
          ],
        },
      ),
      message("p4", "Factory", at("16:10", -1), "**You approved the plan** · checks locked", { kind: "notice" }),
      event("p5", "08:52", "**#41 is done** · nothing holds #47 back"),
    ],
  });

/** #41, done as Version 6 and cleaned up. */
export const task41 = (): TaskDetail => {
  const shot = proof("booking-a", "screenshot", "Booking a table at 375 px");
  const texts = [
    "Shows only times with a free table",
    "A chosen table is held for 10 minutes",
    "Typed details stay after an error",
    "Keyboard reaches every field",
    "One record is saved per booking",
  ];
  return detailOf(landed(41, 6, 3.2, at("08:52"), { candidate: "A", checksTotal: 5, checksPassed: 5 }), {
    goal: "A guest can pick a time, a party size and a table, and the table is held while they book. Every booking is saved as one record.",
    checks: checksOf(
      texts,
      texts.map(() => "passed" as const),
      "A",
    ),
    people: [lead, placed(builder2, "factory/41-booking-form"), placed(tester1, "factory/41-booking-form")],
    messages: [
      say(
        "b1",
        "Builder-2",
        "08:31",
        "@Tester Candidate A is ready. Please check held tables and the error messages.",
        {
          kind: "handoff",
          candidate: "A",
          round: 1,
          deliveries: [delivery("Tester", "Tester-1", "answered", "08:47", { answer: "b3" })],
        },
      ),
      event("b2", "08:32", "**Moved to Testing**"),
      say("b3", "Tester-1", "08:47", "Five of five passed. Two people cannot hold the same table. Proof attached.", {
        kind: "result",
        candidate: "A",
        proof: [proof("booking-recording", "recording", "Booking a table at 375 px", "Recording")],
        trail: {
          session: sessionOf("Tester-1"),
          summary: "Tester 1 worked 15 min · Ran 5 checks",
          durationMs: 15 * 60_000,
        },
      }),
      event("b4", "08:52", "**Integrated on main, moved to Done**", { kind: "landed", candidate: "A", proof: [shot] }),
      event("b5", "09:10", "**Worktree cleaned up** · conversation and proof kept"),
    ],
    candidates: [candidate("A", 1, "7be21d04", "Builder-2", "08:31", 5, 188, 12, { state: "integrated" })],
    rounds: [
      {
        number: 1,
        askedMs: at("07:24"),
        readyMs: null,
        asked: [],
        changed: [],
        rechecked: [],
        costUsd: 3.2,
        quick: false,
      },
    ],
    landing: {
      version: 6,
      commit: "8c1f0aa2",
      branch: "main",
      atMs: at("08:52"),
      candidate: "A",
      rechecked: 5,
      unsteady: [],
      suitePassed: 35,
      suiteTotal: 35,
      recoveryKept: true,
    },
    workspace: { state: "reclaimed", path: null, branch: "factory/41-booking-form", note: null, running: null },
    cleanup: { atMs: at("09:10"), freedBytes: 1_400_000_000, reclaimed: [], kept: [], leftAlone: [] },
  });
};

export const drag = "Adding a way to move a table with the arrow keys";
/** #43 as last received at 10:20. */
export const task43Away = (): TaskDetail => {
  const branch = "factory/43-table-plan-drag";
  return detailOf(card(43, { state: "building", people: ["Builder-3"], sinceMs: at("08:58") }), {
    goal: "The staff can move a table on the floor plan by dragging it.",
    checks: checksOf([
      "A table follows the pointer",
      "It snaps to the nearest cell",
      "Snapping is right at every zoom",
      "Two tables cannot overlap",
      "A table can be moved by keyboard",
    ]),
    people: [lead, placed(builder3, branch, busy(43, drag, "10:02")), designer],
    messages: [
      say(
        "t1",
        "Lead",
        "08:58",
        "@Builder-3 Please build moving a table by dragging it on the floor plan. The brief and the design are attached.",
        {
          proof: [proof("floor-design", "file", "floor-plan-drag.png", "From the Designer")],
          deliveries: [delivery("Builder-3", "Builder-3", "pickedUp", "08:58")],
        },
      ),
      say(
        "t2",
        "Builder-3",
        "10:02",
        "Dragging works with a mouse and by touch. Next I am adding a way to do it with the keyboard.",
        {
          proof: [proof("floor-plan", "screenshot", "floor-plan.png", "Table 7 on its way to the window")],
          trail: { session: sessionOf("Builder-3"), summary: "Builder 3 worked 1 h 4 min", durationMs: 64 * 60_000 },
        },
      ),
      event("t3", "10:20", "**Last received from atlas**"),
    ],
    rounds: [
      {
        number: 1,
        askedMs: at("08:58"),
        readyMs: null,
        asked: [],
        changed: [],
        rechecked: [],
        costUsd: null,
        quick: false,
      },
    ],
    workspace: { state: "ready", path: "/srv/table-for-two/43", branch, note: null, running: null },
  });
};

/** #43 later in the day: every state a request can be in, in one conversation. */
export const task43Handoffs = (): TaskDetail => {
  const branch = "factory/43-table-plan-drag";
  const shot = proof(
    "table-plan",
    "screenshot",
    "Window room at 150 %",
    "Dashed: where it was dropped. Red: where it landed.",
  );
  const recording = proof("table-plan-recording", "recording", "Recording, 0:24", "Snapping at 150 %");
  return detailOf(
    card(43, {
      state: "building",
      people: ["Builder-3"],
      returns: 1,
      candidate: "A",
      sinceMs: at("08:58"),
      checksPassed: 4,
      checksFailed: 1,
    }),
    {
      goal: "The staff can move a table on the floor plan by dragging it.",
      checks: checksOf(
        [
          "A table follows the pointer",
          "It snaps to the nearest cell",
          "Snapping is right at every zoom",
          "Two tables cannot overlap",
          "A table can be moved by keyboard",
        ],
        ["passed", "passed", "failed", "passed", "passed"],
        "A",
        { 2: { note: "At 150 % a table lands one cell off.", proof: [recording] } },
      ),
      people: [
        lead,
        placed(builder3, branch),
        placed(tester2, branch, { state: "idle", task: null, activity: null }),
        designer,
        { ...architect, ...busy(43, "Reading planMath.ts", "11:09") },
        { ...reviewer, state: "notAnswering" },
        placed(builder2, "factory/44-payment-copy", { replacedBy: "Builder-3" }),
      ],
      messages: [
        say("h1", "Architect", "09:24", "@Builder-2 Use one helper for the zoom and drop maths.", {
          deliveries: [
            delivery("Builder-2", "Builder-2", "passedOn", "09:40", { reason: "to Builder 3, with this request" }),
            delivery("Builder-3", "Builder-3", "answered", "10:46", { reason: "in candidate A", answer: "h3" }),
          ],
        }),
        event("h2", "09:40", "**Builder 3 replaced Builder 2** · Builder 2’s access to grid.ts ended, not passed on"),
        say("h3", "Builder-3", "10:48", "@Tester @Designer Candidate A is ready to check.", {
          kind: "handoff",
          candidate: "A",
          round: 1,
          proof: [],
          deliveries: [
            delivery("Tester", "Tester-2", "answered", "11:18", {
              reason: "queued 10:48, picked up 10:55",
              answer: "h7",
            }),
            delivery("Designer", "Designer", "answered", "10:52", { reason: "the drop target is fine" }),
          ],
        }),
        say("h4", "You", "10:58", "@Tester-2 Please also try it at 150 % zoom.", {
          editedMs: at("11:02"),
          earlier: ["@Tester-2 Please also try it at 125 % zoom."],
          deliveries: [
            delivery("Tester-2", "Tester-2", "answered", "11:02", { reason: "told that the message changed" }),
          ],
        }),
        say("h5", "Builder-3", "11:05", "@Reviewer Please read the new maths in planMath.ts.", {
          deliveries: [
            delivery("Reviewer", "Reviewer", "notDelivered", "11:07", {
              reason: "tried twice, did not start",
              attempts: 2,
            }),
            delivery("Architect", "Architect", "pickedUp", "11:09", {
              reason: "reassigned by the Lead, who saw it fail",
            }),
          ],
        }),
        say("h6", "Builder-3", "11:12", "@Lead May I edit src/layout/grid.ts?", {
          deliveries: [
            delivery("Lead", "Lead", "blocked", "11:12", { reason: "Builder 1 is editing it for #46. You are next." }),
          ],
        }),
        say("h7", "Tester-2", "11:18", "@Builder-3 Four of five passed. At 150 % a table lands one cell off.", {
          kind: "result",
          candidate: "A",
          proof: [recording, shot],
          deliveries: [delivery("Builder-3", "Builder-3", "pickedUp", "11:19")],
        }),
      ],
      candidates: [candidate("A", 1, "5d20e7c9", "Builder-3", "10:48", 4, 164, 21, { state: "returned" })],
      rounds: [
        {
          number: 1,
          askedMs: at("08:58"),
          readyMs: null,
          asked: [],
          changed: [],
          rechecked: [],
          costUsd: null,
          quick: false,
        },
        {
          number: 2,
          askedMs: at("11:18"),
          readyMs: null,
          asked: ["At 150 % a table lands one cell off. Snapping is right at every zoom."],
          changed: [],
          rechecked: [],
          costUsd: null,
          quick: false,
        },
      ],
      workspace: { state: "ready", path: ROOT, branch, note: null, running: "http://atlas:5174/staff/table-plan" },
    },
  );
};

/** #44: three requests for access that did not simply end in yes. */
/** #44 with a question of the person's: still waiting, or answered while they were on another task. */
export function task44Asked(answered: boolean): TaskDetail {
  const detail = task44();
  const question = say("q1", "You", "10:19", "@Builder-2 Does the message still say how long the table is held?", {
    task: 44,
    deliveries: [
      delivery("Builder-2", "Builder-2", answered ? "answered" : "queued", answered ? "10:23" : "10:19", {
        answer: answered ? "q2" : null,
      }),
    ],
  });
  const answer = say("q2", "Builder-2", "10:23", "Yes, ten minutes, in the first line.", { task: 44, replyTo: "q1" });
  return { ...detail, messages: [...detail.messages, question, ...(answered ? [answer] : [])] };
}

export const task44 = (): TaskDetail => {
  const branch = "factory/44-payment-copy";
  return detailOf(card(44, { state: "building", people: ["Builder-2"], sinceMs: at("09:32") }), {
    goal: "A guest whose card is declined knows the table is still held and what to do next.",
    checks: checksOf([
      "The message says how long the table is held",
      "Each reason has its own next step",
      "Nothing says the card was charged",
    ]),
    mayTouch: ["src/checkout/**"],
    mustNotTouch: ["src/payments/**"],
    people: [lead, placed(builder2, branch)],
    messages: [
      say(
        "g1",
        "Builder-2",
        "09:41",
        "@Lead The longer message needs room on narrow screens. I need to edit `src/layout/**`.",
        { kind: "grant", grant: "g-layout" },
      ),
      say(
        "g2",
        "Builder-2",
        "10:05",
        "@Lead The old wording is set in `src/payments/charge.ts`. Can I change it there?",
        { kind: "grant", grant: "g-charge" },
      ),
      say("g3", "Builder-2", "10:16", "The shared layout tests fail with my change to the message bar: 2 of 14.", {
        grant: "g-layout",
      }),
      say(
        "g4",
        "Lead",
        "10:17",
        "Other pages use that bar, so I ended the access. The edit is undone and the tests pass again.",
      ),
      say("g5", "Builder-2", "10:18", "Understood. I am using the checkout message box."),
    ],
    grants: [
      grant(
        "g-layout",
        44,
        "Builder-2",
        "src/layout/MessageBar.tsx",
        "The longer message needs room on narrow screens.",
        "09:41",
        {
          state: "revoked",
          until: "for this attempt only",
          answeredMs: at("09:42"),
          answeredBy: "Lead",
          endedMs: at("10:17"),
          note: "one file is enough, not all of `src/layout`.",
        },
      ),
      grant("g-charge", 44, "Builder-2", "src/payments/charge.ts", "The old wording is set in that file.", "10:05", {
        state: "denied",
        answeredMs: at("10:06"),
        answeredBy: "Lead",
        note: "it decides when a card is charged.",
      }),
    ],
    rounds: [
      {
        number: 1,
        askedMs: at("09:32"),
        readyMs: null,
        asked: [],
        changed: [],
        rechecked: [],
        costUsd: null,
        quick: false,
      },
    ],
    workspace: { state: "ready", path: ROOT, branch, note: null, running: null },
  });
};

const ASK_50 = `@Lead The message in #44 says the table is held, but the card is only authorised later. I need to change \`${HOLD}\` so that the card is authorised when the table is held.`;

/** The question of #50 with everything needed to answer it. */
export const holdDecision = {
  ...paymentRule,
  question: "Let Builder 2 change this payment rule?",
  why: "The card would be authorised when the table is held, not when the booking is confirmed",
  recommendation:
    "A customer finds out about a bad card while there is still time to use another one. The change is one file and stays inside the $60 limit. The cost to customers: a reserved $20.00 shows on their statement earlier.",
  impact: [
    "Today: The customer gets the table for 10 minutes. The card is checked only at the end, when they confirm.\nIf the card fails then, they start again with little time left.",
    "With this change: The card is checked first. If it works, the bank reserves the $20.00 deposit and the table is held.\nIf they do not confirm in 10 minutes, the $20.00 is released. Nothing is charged.",
    "#44: Payment recovery copy: the message could also say that the card was checked.",
    "#47: Email confirmation: the email would show a reserved deposit. Not started yet.",
    "A held table that is not confirmed in 10 minutes releases the card, and nothing is charged.",
  ],
  options: [
    {
      id: "allow",
      label: "Allow for #50 only",
      detail: "Builder 2 edits this one file. The access ends when the change goes to a Tester.",
      recommended: true,
    },
    {
      id: "changes",
      label: "Ask for changes",
      detail: "Say what you want instead. You get a new proposal.",
      recommended: false,
    },
    {
      id: "decline",
      label: "Decline",
      detail: "The rule stays as it is and #50 closes. #44 is not affected.",
      recommended: false,
    },
  ],
  diff: holdPatch,
  blocks: [50],
};

export const task50 = (over: Partial<TaskDetail> = {}): TaskDetail =>
  detailOf(card(50, { state: "needsYou", people: ["Lead"], sinceMs: at("09:58") }), {
    goal: "The card is authorised before a table is held.",
    people: [lead, placed(builder2, "factory/44-payment-copy")],
    messages: [
      event("d1", "09:56", "**Opened from #44** by Builder 2"),
      say("d2", "Builder-2", "09:57", ASK_50, {
        proof: [proof("hold-diff", "diff", "Proposed change, not applied", "hold.ts · +8 −7")],
        deliveries: [delivery("Lead", "Lead", "answered", "09:58", { answer: "d3" })],
      }),
      say(
        "d3",
        "Lead",
        "09:58",
        "@Builder-2 This changes a payment rule. The owner kept those, so I cannot approve it. I have asked the owner. Until then, finish #44 with the rule as it is today: say how long the table is held and nothing about the card.",
        {
          kind: "decision",
          decision: "d50",
          deliveries: [delivery("Builder-2", "Builder-2", "answered", "09:59", { answer: "d5" })],
        },
      ),
      event("d4", "09:58", "**Moved to Needs you**"),
      say("d5", "Builder-2", "09:59", "Understood. I am back on #44. The proposed change stays here, not applied."),
    ],
    decisions: [holdDecision],
    ...over,
  });

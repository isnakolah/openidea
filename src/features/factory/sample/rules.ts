/** The rules of the ordering app: what the team keeps to, in the words agents read, and what the Lead proposes. */
import type { HealthMeasure, HealthRule, Retro, RuleGroup, RuleProposal } from "@/platform/ipc";
import { at } from "./people";

const NOT_COUNTED: HealthMeasure = { hits: 0, of: 0, ms: null };
const counted = (hits: number, of: number): HealthMeasure => ({ hits, of, ms: null });

/** `decided`: by the person alone; what is approved was the Lead's idea. */
const rule = (
  id: string,
  group: RuleGroup,
  name: string,
  how: "approved" | "decided",
  atMs: number,
  text: string,
  over: Partial<HealthRule> = {},
): HealthRule => ({
  id,
  source: "lesson",
  about: null,
  title: text,
  by: "You",
  atMs,
  tasks: [],
  before: NOT_COUNTED,
  since: NOT_COUNTED,
  name,
  group,
  text,
  suggestedBy: how === "approved" ? "Lead" : null,
  ranUnder: 0,
  rewordedMs: null,
  earlier: [],
  ...over,
});

export const GUEST = "guest";
const GUEST_NAME = "Start with what the guest notices";
const GUEST_TEXT =
  "Start every finished task with what changes for the guest or the kitchen, in one sentence without the names of files or classes. Then say what you tested and how. If a check was skipped or is still red, that comes first, with the reason and what you need from me.";

/** What the person writes under Health about that rule, and what the Lead makes of it. */
export const TOO_LONG = "Too long, I only read the first two lines. Keep it short.";
export const TWO_SENTENCES = "Two sentences now, skipped checks first. It waits at the top.";
const GUEST_SHORT =
  "Start every finished task with what changes for the guest or the kitchen, in one sentence. If a check was skipped or is still red, that comes first, with the reason. Leave everything else to the task page.";

export const aboutGuest = { id: GUEST, name: GUEST_NAME };
export const guestText = GUEST_TEXT;

export const PAYMENTS = "pay";
/** The wording of the payment rule while the person changes it: a discount counts, too. */
export const PAYMENTS_REWORDED =
  "Never change how a deposit, a tip, a discount or a refund is calculated without asking me first, even when a failing test seems to need it. Show the old and the new amount for one example order, such as a table of four with a deposit of 20%.";

/** The seven rules in effect, in the order they were agreed inside each group. */
export const rules = (): HealthRule[] => [
  rule(
    "lint",
    "work",
    "Lint before handing over",
    "approved",
    at("10:00", -4),
    "Run `pnpm lint` before a task goes to the Tester, and fix what it finds in the lines you changed. Leave older warnings as they are, and name them when you hand over.",
    { source: "proposal", before: counted(2, 4), since: counted(0, 10), ranUnder: 10 },
  ),
  rule(
    "split",
    "work",
    "Split tasks that touch many files",
    "approved",
    at("09:20", -1),
    "Split a task when its plan touches more than eight files. Each part must build, pass its own tests and be of use to a guest or the kitchen without the others. When no such split exists, say so in the plan and ask before you start.",
    { source: "proposal", before: counted(3, 5), since: counted(1, 7), ranUnder: 7 },
  ),
  rule(GUEST, "report", GUEST_NAME, "decided", at("16:20", -1), GUEST_TEXT, { ranUnder: 3 }),
  rule(
    "guide",
    "report",
    "Link the menu writing guide",
    "decided",
    at("11:05", -1),
    "When a ticket changes menu texts or allergens, name the part of the guide you followed in your Jira comment, with its link: https://handbook.example.test/kitchen/menu-texts/allergens-and-substitutions?lang=en&view=full#wording-for-guests. Ida reads it before the kitchen does.",
    { ranUnder: 2 },
  ),
  rule(
    "ask1",
    "report",
    "One question at a time",
    "decided",
    at("09:12"),
    "Ask one question at a time, with the answers as buttons, and say what happens when nobody answers today.",
    { ranUnder: 2 },
  ),
  rule(
    PAYMENTS,
    "hands",
    "Ask before changing payment rules",
    "decided",
    at("14:10", -5),
    "Never change how a deposit, a tip or a refund is calculated without asking me first, even when a failing test seems to need it. Show the old and the new amount for one example order, such as a table of four with a deposit of 20%.",
    { ranUnder: 9 },
  ),
  rule(
    "migrations",
    "hands",
    "Never edit a merged migration",
    "approved",
    at("10:15"),
    "A migration that is merged stays as it is. Add a new one with `dotnet ef migrations add <Name> --project src/Orders.Data --startup-project src/Orders.Api --context OrdersContext`, and check that it also runs on an empty database.",
  ),
];

/** A project that has agreed on twice as many. */
export const manyRules = (): HealthRule[] => [
  ...rules(),
  ...(
    [
      [
        "names",
        "work",
        "Name tests after the behaviour",
        "approved",
        2,
        "Name a test after what the guest or the kitchen sees, not after the method it calls.",
      ],
      [
        "clock",
        "work",
        "Reuse the shared clock",
        "approved",
        4,
        "Read the time from `Clock`, never from the system, so that opening hours can be tested at any hour of the day.",
      ],
      [
        "tablet",
        "work",
        "Try it on the small tablet",
        "decided",
        7,
        "Look at every change of a page at 800 by 600 as well. The tablet at the bar is that small, and it is the one used most on a Friday evening.",
      ],
      [
        "times",
        "report",
        "Times as the shop shows them",
        "decided",
        8,
        "Write times as 22:00 and dates as 23 December, in the time zone of the shop.",
      ],
      [
        "sundays",
        "report",
        "No morning summary on Sundays",
        "decided",
        13,
        "Skip the summary on Sundays. Put what happened into the one on Monday.",
      ],
      [
        "printer",
        "hands",
        "Leave the printer texts alone",
        "decided",
        9,
        "Do not change what the kitchen printer prints. The cooks read it from two metres away, and every word has its place.",
      ],
      [
        "packages",
        "hands",
        "No new packages without asking",
        "approved",
        15,
        "Ask before you add a package. Say what it does, how large it is, and what it would take to write that part here.",
      ],
    ] as const
  ).map(([id, group, name, how, day, text]) =>
    rule(id, group, name, how, at("10:00", day - 22), text, { ranUnder: 7 }),
  ),
];

/** New words for the rule about guests, as the Lead made them of what the person wrote in `message`. */
export const newWording = (message: string | null, atMs: number, said = TOO_LONG): RuleProposal => ({
  id: "proposal-guest",
  kind: "newWording",
  rule: GUEST,
  name: GUEST_NAME,
  group: "report",
  text: GUEST_SHORT,
  before: GUEST_TEXT,
  message,
  said,
  atMs,
});

/** A rule that is not there yet, which the Lead brings up by itself. */
export const newRule = (atMs: number): RuleProposal => ({
  id: "proposal-allergens",
  kind: "newRule",
  rule: null,
  name: "Allergens come from the kitchen",
  group: "hands",
  text: "Never guess an allergen. Take it from the kitchen's list, and ask Ida Holm when a dish is not on it.",
  before: null,
  message: null,
  said: null,
  atMs,
});

const MINUTE = 60_000;

/** Of the seven tasks that are finished, made after the last of them this morning. */
export const lookBack = (): Retro => ({
  id: "retro-orders",
  title: "Tasks #33 to #46",
  fromMs: at("09:00", -5),
  toMs: at("10:15"),
  askedBy: "Lead",
  done: 7,
  lookedAt: 7,
  time: [
    { what: "Building", ms: 430 * MINUTE, span: "building" },
    { what: "Testing", ms: 140 * MINUTE, span: "testing" },
    { what: "Waiting to be tried out", ms: 114 * MINUTE, span: "waitingForTester" },
    { what: "Waiting for you", ms: 65 * MINUTE, span: "waitingForYou" },
    { what: "Fixing returns", ms: 48 * MINUTE, span: "buildingAgain" },
  ],
  returns: [
    { text: "#41 once: a table for nobody could be booked. Fixed in 26 minutes.", task: 41, message: null, atMs: null },
    { text: "#36 once: the code was sent twice. Fixed in 22 minutes.", task: 36, message: null, atMs: null },
  ],
  foundLate: [{ text: "#40 was accepted with slow photos. #45 fixes them.", task: 40, message: null, atMs: null }],
  late: [{ text: "slow photos", task: 40, fixedBy: 45 }],
  models: [
    {
      work: "Medium tasks",
      model: "claude-opus-5-6",
      tasks: [36, 41, 46],
      sentBack: 2,
      costUsd: 30.4,
      size: "medium",
      atLeastUsd: 30.4,
    },
    {
      work: "Small tasks",
      model: "claude-sonnet-5-6",
      tasks: [33, 35, 38, 40],
      sentBack: 0,
      costUsd: null,
      size: "small",
      atLeastUsd: 19.05,
    },
  ],
  proposals: [],
  earlier: [],
  costs: [],
  limitsHit: [],
  access: [],
});

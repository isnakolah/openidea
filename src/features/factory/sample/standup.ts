/** The standup of the Table for Two of 22 December 2026, and what asking about it changes. */
import type {
  FactoryAction,
  PullRequest,
  Standup,
  StandupForm,
  StandupItem,
  StandupNote,
  StandupPerson,
  StandupRange,
  StandupSection,
  StandupSectionId,
} from "@/platform/ipc";
import { now } from "../shared/format";
import { at } from "./people";

const SECTIONS: readonly StandupSectionId[] = ["done", "moving", "held", "next"];

const builder = (n: number): StandupPerson => ({ name: `Builder-${n}`, label: `Builder ${n}`, role: "builder" });
const tester: StandupPerson = { name: "Tester-1", label: "Tester 1", role: "tester" };
const reviewer: StandupPerson = { name: "Reviewer", label: "Reviewer", role: "reviewer" };

const request = (id: number, over: Partial<PullRequest> = {}): PullRequest => ({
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
  openedMs: at("08:20"),
  checkedMs: at("09:10"),
  ...over,
});

const item = (task: number, title: string, over: Partial<StandupItem>): StandupItem => ({
  task,
  state: "planned",
  ticket: null,
  ticketUrl: null,
  title,
  detail: null,
  place: "planned",
  placeMs: at("08:30"),
  version: null,
  returns: 0,
  after: [],
  checksTotal: 0,
  checksPassed: 0,
  checksFailed: 0,
  flows: 0,
  pullRequest: null,
  diff: null,
  worktree: null,
  people: [],
  decision: null,
  ask: null,
  ...over,
});

const ticket = (key: string) => ({ ticket: key, ticketUrl: `https://jira.example.org/browse/${key}` });
const checks = (passed: number, total: number, failed = 0) => ({
  checksPassed: passed,
  checksTotal: total,
  checksFailed: failed,
});
const section = (id: StandupSectionId, items: StandupItem[]): StandupSection => ({ id, total: items.length, items });

const done = [
  item(46, "Phone checkout takes three steps instead of five", {
    state: "done",
    place: "released",
    placeMs: at("08:52"),
    version: 7,
    detail: "The checkout page was rebuilt for narrow screens: one column, and the Pay button stays in view.",
    ...checks(5, 5),
    pullRequest: request(8755, { state: "merged" }),
    diff: { files: 6, added: 212, removed: 148 },
    people: [builder(1), tester],
  }),
  item(41, "Guests can book a table for a day and a time", {
    state: "done",
    place: "released",
    placeMs: at("16:20", -1),
    version: 6,
    detail: "A new booking page and endpoint. The guest sees the booking confirmed straight away.",
    ...checks(4, 4),
    flows: 4,
    pullRequest: request(8749, { state: "merged" }),
    diff: { files: 9, added: 340, removed: 12 },
    people: [builder(2), tester],
  }),
];

const moving = [
  item(48, "Pages fit small phones: nothing scrolls sideways, buttons are big enough to tap", {
    state: "review",
    place: "changesAsked",
    detail: "Layout fixes at 320 px in five components. Two review comments are being fixed now.",
    ...checks(3, 3),
    pullRequest: request(8761, { threads: 2 }),
    people: [builder(1)],
  }),
  item(45, "Every dish on the menu shows a photo", {
    ...ticket("CRT-741"),
    state: "testing",
    place: "testing",
    detail:
      "Photos load as they scroll into view and keep their shape. It moved ahead of other work because Noor Bakr raised it to High in Jira.",
    ...checks(3, 5),
    worktree: "CRT-741",
    people: [tester],
    ask: { who: "Noor Bakr", text: "Photo menu went to High. Does it still come before Zoom on phones?" },
  }),
  item(49, "Guests can join a waiting list when a shop is full", {
    state: "building",
    place: "building",
    detail: "They are told when a table frees up. The queue rules are being written now.",
    ...checks(1, 4),
    worktree: "task-49",
    people: [builder(2)],
  }),
];

const held = [
  item(52, "Orders placed after closing are refused, and the guest is told why", {
    ...ticket("CRT-733"),
    state: "review",
    place: "question",
    returns: 1,
    detail:
      "It went back once: an order placed exactly at closing time still got through. That is fixed and has its own test.",
    ...checks(3, 3),
    pullRequest: request(8768),
    diff: { files: 3, added: 27, removed: 2 },
    people: [reviewer],
    decision: "d52",
    ask: {
      who: "Ida Holm",
      text: "Should the refusal also say when the shop opens again? It adds a field to the API, so it needs a yes.",
    },
  }),
  item(50, "Shops can take a deposit when a table is booked", {
    state: "building",
    place: "question",
    detail: "So that no-shows cost less. It needs a change to a payment rule, and only you allow those.",
    ...checks(2, 4),
    worktree: "task-50",
    people: [builder(3)],
    decision: "d50",
  }),
  item(43, "Staff arrange the tables of each floor by dragging them", {
    state: "review",
    place: "question",
    detail: "It is ready. Its pull request goes to the booking team and is not open yet.",
    ...checks(4, 4),
    worktree: "task-43",
    people: [reviewer],
    decision: "d43",
    ask: { who: "Booking team", text: "Who reviews the Table plan pull request? It changes the floor model." },
  }),
  item(44, "Guests can zoom the floor plan on a phone", {
    state: "testing",
    place: "sentBack",
    returns: 1,
    detail: "One check failed: the Pay button leaves the screen when zoomed in to 200%. It is back with the Builder.",
    ...checks(3, 4, 1),
    worktree: "task-44",
    people: [builder(3)],
  }),
];

const next = [
  item(53, "Staff see the orders and bookings of the day on one page", { place: "noBuilder" }),
  item(47, "Guests get an email when their order is confirmed", { place: "after", after: [52] }),
];

const OPEN_ON_48 =
  "Two comments from Noor Bakr on pull request 8761: the menu cuts off at 320 px when a dish name is long, and the Pay button is 40 px tall instead of 44. The Builder is fixing both and expects to hand over before noon.";

export const openOn48: StandupNote = {
  id: "n48",
  task: 48,
  section: null,
  question: "What is still open on #48?",
  text: OPEN_ON_48,
  by: "Lead",
  atMs: at("09:21"),
};

/** What was talked about on 22 December, as the Lead wrote it at 09:12. */
export const standup = (over: Partial<Standup> = {}): Standup => ({
  day: "2026-12-22",
  today: true,
  range: "lastWorkday",
  sinceMs: at("09:15", -1),
  atMs: at("09:12"),
  summary:
    "Two things were released and three are moving. Four are held up, and three of those wait for you. There are three questions to take to standup.",
  writtenMs: at("09:12"),
  outdated: false,
  writing: false,
  sections: [section("done", done), section("moving", moving), section("held", held), section("next", next)],
  notes: [],
  pending: [],
  form: { short: [], people: [], wishes: [] },
  days: ["2026-12-21"],
  ...over,
});

/** The day before: the booking page was released, checkout was still being built. */
export const dayBefore = (): Standup =>
  standup({
    day: "2026-12-21",
    today: false,
    sinceMs: at("09:15", -4),
    atMs: at("09:14", -1),
    writtenMs: at("09:14", -1),
    summary: "Nothing was released yet. The booking page is in review and the phone checkout is being built.",
    sections: [
      section("moving", [
        { ...done[1]!, state: "review", place: "review", version: null, pullRequest: request(8749) },
        { ...done[0]!, state: "building", place: "building", version: null, pullRequest: null, diff: null },
      ]),
    ],
  });

const SINCE: Record<StandupRange, number> = {
  lastWorkday: at("09:15", -1),
  today: at("00:00"),
  monday: at("00:00", -1),
  twoWeeks: at("00:00", -14),
};

export function standupOf(
  standups: Standup[] | undefined,
  range: StandupRange,
  day: string | null,
): Standup | undefined {
  if (day !== null) return standups?.find((s) => s.day === day);
  const today = standups?.[0];
  return today && { ...today, range, sinceMs: SINCE[range], atMs: now() };
}

const switched = (list: StandupSectionId[], section: StandupSectionId | null, on: boolean | null) =>
  on === null ? list : SECTIONS.filter((id) => (section === null || section === id ? on : list.includes(id)));

const formed = (form: StandupForm, action: Extract<FactoryAction, { type: "standupForm" }>): StandupForm => ({
  ...form,
  short: switched(form.short, action.section, action.short),
  people: switched(form.people, action.section, action.people),
});

let asked = 0;

/** The changes of the person to the first of `standups`, today's; the Lead answers at once. */
export function applyStandup(standups: Standup[], action: FactoryAction): Standup[] {
  const [today, ...earlier] = standups;
  if (!today) return standups;
  const change = (over: Partial<Standup>) => [{ ...today, ...over }, ...earlier];
  switch (action.type) {
    case "standupAsk": {
      const { task, section, text } = action;
      // How it should read from now on is kept, and needs no answer.
      if (task === null && /^from now on/i.test(text))
        return change({ form: { ...today.form, wishes: [...today.form.wishes, text] } });
      const note: StandupNote = {
        ...openOn48,
        id: `asked-${++asked}`,
        task,
        section,
        question: text,
        text: task === 48 ? OPEN_ON_48 : "The record says nothing more about it than what stands here.",
        atMs: now(),
      };
      return change({ notes: [...today.notes, note] });
    }
    case "standupForm":
      return change({ form: formed(today.form, action) });
    case "standupForget":
      return change({ form: { ...today.form, wishes: today.form.wishes.filter((w) => w !== action.wish) } });
    case "standupRemoveNote":
      return change({ notes: today.notes.filter((n) => n.id !== action.note) });
    case "standupRefresh":
      return change({ writtenMs: now(), outdated: false });
    case "decide": {
      // What was held up for the answer moves again.
      const goesOn = today.sections
        .flatMap((s) => s.items)
        .filter((i) => i.decision === action.decision)
        .map((i): StandupItem => {
          const state = i.pullRequest ? "review" : "building";
          return { ...i, decision: null, state, place: state };
        });
      return change({
        sections: today.sections.map((s) => {
          const stay = s.items.filter((i) => i.decision !== action.decision);
          return section(s.id, s.id === "moving" ? [...goesOn, ...stay] : stay);
        }),
      });
    }
    default:
      return standups;
  }
}

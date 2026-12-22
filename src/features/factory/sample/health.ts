/** Health of Table for Two on 22 December: what keeps happening, what was repaired and what was agreed. */
import { executeAction } from "@/platform/actions";
import type {
  FactoryAction,
  FactorySnapshot,
  Health,
  HealthEvidence,
  HealthNumbers,
  HealthRule,
  HealthSuggestion,
} from "@/platform/ipc";
import { now, setNow } from "../shared/format";
import { at } from "./people";
import type { Scene, Scenes } from "./scene";
import { card, message, tableForTwo } from "./table";

const MINUTE = 60_000;
const NOW = at("15:06");
const TWO_WEEKS_AGO = at("15:06", -14);

const numbers = (over: Partial<HealthNumbers> = {}): HealthNumbers => ({
  done: 0,
  firstTime: 0,
  judged: 0,
  sentBack: 0,
  sameReason: 0,
  restarts: 0,
  restarted: 0,
  waits: 0,
  waitMs: 0,
  longestWaitMs: 0,
  asked: 0,
  sameAccess: 0,
  ...over,
});

const line = (task: number, text: string, atMs: number, failed: boolean): HealthEvidence => ({
  text,
  task,
  atMs,
  failed,
  ms: null,
});

/** How long finished work waited on a day, on average. */
const wait = (days: number, minutes: number): HealthEvidence => ({
  text: "",
  task: null,
  atMs: at("12:00", days),
  failed: false,
  ms: minutes * MINUTE,
});

const suggestion = (id: string, over: Partial<HealthSuggestion>): HealthSuggestion => ({
  id,
  kind: "sameFailure",
  fix: "check",
  title: "",
  times: 0,
  sinceMs: TWO_WEEKS_AGO,
  averageMs: null,
  tasks: [],
  cause: "",
  proposal: "",
  evidence: [],
  note: "",
  change: "",
  place: "",
  putOffMs: null,
  ...over,
});

const missedEdge = suggestion("edge", {
  title: "Sent back for the same reason",
  times: 4,
  tasks: [44, 49, 52, 45],
  cause: "The Builder tests the middle of a range and misses its edge: closing time, the last table, an empty basket.",
  proposal: "Add a check to every new task: “Tested at each edge of a range it changes”.",
  evidence: [
    line(52, "OrderServiceShould.Refuses_at_closing_time", at("09:12"), true),
    line(44, "FloorPlanShould.Keeps_pay_button_at_200", at("16:40", -1), true),
    line(49, "WaitingListShould.Holds_the_last_table", at("11:05", -1), true),
    line(45, "MenuShould.Shows_an_empty_basket", at("14:20", -4), true),
  ],
  note: "4 of 9 tasks",
  change: "check: tested at each edge of a range",
  place: "new tasks",
});

const samePermission = suggestion("permission", {
  kind: "asked",
  fix: "access",
  title: "Asks you for the same permission",
  times: 5,
  tasks: [43, 45, 49],
  cause: "To edit files under `flows/`. You allowed it every time.",
  proposal: "Let Builders edit `flows/**` without asking.",
  evidence: [
    line(43, "Edit flows/table-plan.http", at("10:20"), false),
    line(45, "Edit flows/menu.http", at("15:31", -1), false),
    line(45, "Edit flows/menu-photos.http", at("15:02", -1), false),
    line(49, "Edit flows/waiting-list.http", at("09:44", -5), false),
  ],
  note: "5 asked, 5 allowed",
  change: "allow Builder Edit flows/**",
  place: "permissions",
});

const waitsForTester = suggestion("waiting", {
  kind: "waiting",
  fix: "member",
  title: "Finished work waits for a Tester",
  times: 9,
  averageMs: 38 * MINUTE,
  tasks: [45, 44, 50],
  cause: "There are two Testers, and on three days four tasks reached testing at once.",
  proposal: "Add a third Tester.",
  evidence: [wait(-8, 12), wait(-7, 52), wait(-6, 61), wait(-5, 9), wait(-4, 56)],
  note: "how long, by day",
  change: "Testers: 3",
  place: "team, was 2",
});

/** What each of them counts once it is agreed. */
const MEASURES: Record<string, Pick<HealthRule, "metric" | "before">> = {
  edge: { metric: "Tasks sent back for it", before: { hits: 4, of: 9, ms: null } },
  permission: { metric: "Asked you to edit flows/**", before: { hits: 5, of: 5, ms: null } },
  waiting: { metric: "How long a task waits for a Tester", before: { hits: 9, of: 9, ms: 38 * MINUTE } },
};

const ALL = [missedEdge, samePermission, waitsForTester];

const agreed = (s: HealthSuggestion, atMs: number, since: HealthRule["since"]): HealthRule => ({
  id: `agreed-${s.id}`,
  source: "change",
  title: s.proposal.replaceAll("`", "").replace(/\.$/, ""),
  by: "You",
  atMs,
  tasks: s.tasks,
  ...MEASURES[s.id]!,
  since,
});

const DAYS = {
  done: [2, 3, 2, 3, 2, 0, 2],
  sentBack: [1, 2, 0, 1, 2, 0, 0],
  restarts: [1, 0, 0, 0, 0, 0, 1],
  wait: [12, 52, 61, 9, 56, 0, 14],
  asked: [2, 3, 1, 2, 2, 0, 1],
};

const story = (over: Partial<Health> = {}): Health => ({
  total: numbers({
    done: 14,
    firstTime: 8,
    judged: 14,
    sentBack: 6,
    sameReason: 4,
    restarts: 2,
    restarted: 1,
    waits: 9,
    waitMs: 38 * MINUTE,
    longestWaitMs: 61 * MINUTE,
    asked: 11,
    sameAccess: 5,
  }),
  parts: DAYS.done.map((done, i) =>
    numbers({
      done,
      sentBack: DAYS.sentBack[i],
      restarts: DAYS.restarts[i],
      waitMs: DAYS.wait[i]! * MINUTE,
      asked: DAYS.asked[i],
    }),
  ),
  suggestions: ALL,
  repairs: [
    {
      id: "db",
      title: "The Tester could not run the flows",
      times: 3,
      lastMs: at("11:20", -1),
      tasks: [45, 50],
      text: "The test database was not running. It is started before every run now, and has not failed since.",
      detail: "start orders-test-db",
      note: "before every flow run. Connection refused on :5433 three times, 0 in 11 runs since",
      lesson: "lesson-db",
    },
    {
      id: "silent",
      title: "An agent stopped answering",
      times: 2,
      lastMs: at("10:02"),
      tasks: [49],
      text: "Both times during a long test run. It was started again from its last saved step. Nothing was lost.",
      detail: "Step 4 of 6: Run the tests",
      note: "the step it was in",
      lesson: null,
    },
  ],
  rules: [
    {
      id: "lint",
      source: "proposal",
      title: "Run the linter before handing over",
      by: "You",
      atMs: at("09:00", -10),
      tasks: [],
      metric: "Tasks sent back",
      before: { hits: 4, of: 11, ms: null },
      since: { hits: 0, of: 9, ms: null },
    },
    {
      id: "split",
      source: "proposal",
      title: "Split a task that touches more than 8 files",
      by: "You",
      atMs: at("09:00", -14),
      tasks: [],
      metric: "Tasks sent back",
      before: { hits: 5, of: 9, ms: null },
      since: { hits: 1, of: 7, ms: null },
    },
  ],
  putOff: [],
  keptIn: ".openidea/factory/learned.md",
  kept: true,
  ...over,
});

export const health = () => story();

/** After a yes to the check, and the third Tester put off. */
const answered = () => {
  const whole = story();
  return story({
    suggestions: [samePermission],
    putOff: [{ ...waitsForTester, putOffMs: at("11:40") }],
    rules: [agreed(missedEdge, at("11:38"), { hits: 0, of: 3, ms: null }), ...whole.rules],
  });
};

/** A scene of another screen: nothing has happened. */
export const noHealth = (edges: readonly number[]): Health => ({
  total: numbers(),
  parts: edges.slice(1).map(() => numbers()),
  suggestions: [],
  repairs: [],
  rules: [],
  putOff: [],
  keptIn: ".openidea/factory/learned.md",
  kept: false,
});

/** In the order they were found, wherever they come back from. */
const inOrder = (list: readonly HealthSuggestion[]) => ALL.filter((s) => list.some((l) => l.id === s.id));

/** The change an answer makes; `null` for actions that are not about Health. */
export function applyHealth(health: Health, action: FactoryAction): { health: Health; made: string | null } | null {
  switch (action.type) {
    case "answerSuggestion": {
      const { suggestion: id, answer } = action;
      const found = [...health.suggestions, ...health.putOff, ...ALL].find((s) => s.id === id)!;
      const suggestions = health.suggestions.filter((s) => s.id !== id);
      const putOff = health.putOff.filter((s) => s.id !== id);
      if (answer === "bringBack")
        return { health: { ...health, suggestions: inOrder([...suggestions, found]), putOff }, made: null };
      if (answer === "putOff")
        return { health: { ...health, suggestions, putOff: [...putOff, { ...found, putOffMs: now() }] }, made: null };
      if (answer === "refuse") return { health: { ...health, suggestions, putOff }, made: null };
      const rule = agreed(found, now(), { hits: 0, of: 0, ms: null });
      return { health: { ...health, suggestions, putOff, rules: [rule, ...health.rules] }, made: rule.id };
    }
    case "undoChange": {
      const back = ALL.filter((s) => `agreed-${s.id}` === action.change);
      const rules = health.rules.filter((r) => r.id !== action.change);
      if (rules.length === health.rules.length) return null;
      return { health: { ...health, rules, suggestions: inOrder([...health.suggestions, ...back]) }, made: null };
    }
    case "answerProposal":
      if (action.approve) return null;
      return { health: { ...health, rules: health.rules.filter((r) => r.id !== action.proposal) }, made: null };
    case "forgetLesson":
      return { health: { ...health, repairs: health.repairs.filter((r) => r.lesson !== action.lesson) }, made: null };
    default:
      return null;
  }
}

export function healthFactory(waiting: number): FactorySnapshot {
  const base = tableForTwo();
  const text = waiting === 1 ? "One suggestion waits in Health." : `${waiting} suggestions wait in Health.`;
  return {
    ...base,
    cards: [
      ...base.cards,
      card(49, {
        title: "Waiting list for full evenings",
        state: "building",
        order: 3,
        people: ["Builder-1"],
        sinceMs: at("13:10"),
      }),
    ],
    setAside: [],
    leadTalk: [...base.leadTalk, message("health", "Lead", NOW, text, { kind: "told", change: "health" })],
    healthWaiting: waiting,
  };
}

const scene = (dark: boolean, shown: Health): Scene => {
  setNow(NOW);
  return {
    factory: healthFactory(shown.suggestions.length),
    health: shown,
    dark,
    open: async () => {
      await executeAction("factory.board.open");
      await executeAction("factory.lead.open");
      await executeAction("factory.health.open");
    },
  };
};

export const healthScenes: Scenes = {
  Health: () => scene(true, health()),
  HealthApplied: () => scene(false, answered()),
};

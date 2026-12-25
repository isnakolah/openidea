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
  Role,
  RoleSpend,
} from "@/platform/ipc";
import { now, setNow } from "../shared/format";
import { orders } from "./board";
import { at } from "./people";
import type { Scene, Scenes } from "./current";

const MINUTE = 60_000;
const NOW = at("15:06");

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

const line = (
  task: number,
  text: string,
  atMs: number,
  failed: boolean,
): HealthEvidence => ({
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

const suggestion = (
  id: string,
  over: Pick<
    HealthSuggestion,
    "about" | "fix" | "times" | "tasks" | "evidence" | "counted"
  > &
    Partial<HealthSuggestion>,
): HealthSuggestion => ({
  id,
  sinceMs: Math.min(...over.evidence.map((e) => e.atMs)),
  averageMs: null,
  told: null,
  putOffMs: null,
  ...over,
});

const missedEdge = suggestion("edge", {
  about: {
    type: "sameFailure",
    check: "Tested at each edge of a range it changes",
    said: "The Builder tests the middle of a range and misses its edge: closing time, the last table, an empty basket.",
    paths: [],
    known: false,
  },
  fix: "check",
  times: 4,
  tasks: [44, 49, 52, 45],
  evidence: [
    line(52, "OrderServiceShould.Refuses_at_closing_time", at("14:36"), true),
    line(44, "FloorPlanShould.Keeps_pay_button_at_200", at("16:40", -1), true),
    line(49, "WaitingListShould.Holds_the_last_table", at("11:05", -1), true),
    line(45, "MenuShould.Shows_an_empty_basket", at("14:20", -4), true),
  ],
  counted: { hits: 4, of: 9, ms: null },
});

const samePermission = suggestion("permission", {
  about: { type: "asked", role: "builder", action: "Edit", target: "flows/**" },
  fix: "access",
  times: 5,
  tasks: [43, 45, 49],
  sinceMs: at("09:44", -9),
  evidence: [
    line(43, "Edit flows/table-plan.http", at("10:20"), false),
    line(45, "Edit flows/menu.http", at("15:31", -1), false),
    line(45, "Edit flows/menu-photos.http", at("15:02", -1), false),
    line(49, "Edit flows/waiting-list.http", at("09:44", -5), false),
  ],
  counted: { hits: 5, of: 5, ms: null },
});

const waitsForTester = suggestion("waiting", {
  about: { type: "waiting", role: "tester", count: 2, days: 3, most: 4 },
  fix: "member",
  times: 9,
  averageMs: 38 * MINUTE,
  tasks: [45, 44, 50],
  evidence: [
    wait(-8, 12),
    wait(-7, 52),
    wait(-6, 61),
    wait(-5, 9),
    wait(-4, 56),
  ],
  counted: { hits: 3, of: 9, ms: 38 * MINUTE },
});

const ALL = [missedEdge, samePermission, waitsForTester];

/** Pictures of trials that the Committer leaves out each time. */
export const leftOut = suggestion("ignore", {
  about: { type: "leftOut", pattern: "test-results/", times: 6 },
  fix: "ignore",
  times: 6,
  tasks: [52, 44, 49],
  evidence: [
    line(52, "Left out `refused-order.png` and 1 more", at("14:41"), false),
    line(44, "Left out 7 pictures of the table plan", at("16:52", -1), false),
    line(49, "Left out `waiting-list.png`", at("11:20", -1), false),
  ],
  counted: { hits: 3, of: 6, ms: null },
});

const agreed = (
  s: HealthSuggestion,
  atMs: number,
  since: HealthRule["since"],
): HealthRule => ({
  id: `agreed-${s.id}`,
  source: "change",
  about: s.about,
  title: "",
  by: "You",
  atMs,
  tasks: s.tasks,
  before: s.counted,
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
      kind: "learned",
      role: null,
      atMs: [at("09:12", -1), at("10:03", -1), at("11:20", -1)],
      tasks: [45, 50],
      detail: "start orders-test-db",
      lesson: {
        id: "lesson-db",
        text: "The Tester could not run the flows. The test database was not running. I start it before every run now. It has not failed since.",
        given: 11,
        cameBack: 0,
      },
    },
    {
      id: "silent",
      kind: "silent",
      role: "builder",
      atMs: [at("12:38", -1), at("10:02")],
      tasks: [49],
      detail: "Step 4 of 6: Run the tests",
      lesson: null,
    },
  ],
  rules: [
    {
      id: "lint",
      source: "proposal",
      about: null,
      title: "Run the linter before handing over",
      by: "You",
      atMs: at("09:00", -10),
      tasks: [],
      before: { hits: 4, of: 11, ms: null },
      since: { hits: 0, of: 9, ms: null },
    },
    {
      id: "split",
      source: "proposal",
      about: null,
      title: "Split a task that touches more than 8 files",
      by: "You",
      atMs: at("09:00", -14),
      tasks: [],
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

const SEVEN = {
  done: [1, 1, 2, 0, 0, 2, 1],
  sentBack: [1, 1, 1, 0, 0, 2, 1],
  restarts: [0, 0, 1, 0, 0, 0, 1],
  wait: [12, 52, 61, 0, 0, 9, 56],
  asked: [2, 3, 2, 0, 0, 3, 1],
};

/** The suggestions as the Factory view shows them, each with the lines of the record it was counted from. */
const suggested = (): HealthSuggestion[] => [
  {
    ...missedEdge,
    evidence: [
      line(
        52,
        "An order at 22:00 exactly was accepted after the shop had closed. `OrderServiceShould.Refuses_at_closing_time`",
        at("14:36"),
        true,
      ),
      line(
        44,
        "At a width of exactly 200 px the Pay button left the table plan, so nobody could close the bill from the small tablet at the bar. `FloorPlanShould.Keeps_pay_button_at_200`",
        at("16:40", -1),
        true,
      ),
      line(
        49,
        "The last free table was promised to two parties at once. `WaitingListShould.Holds_the_last_table`",
        at("11:05", -1),
        true,
      ),
      line(
        45,
        "An empty basket showed a total of nothing at all instead of 0.00. `MenuShould.Shows_an_empty_basket`",
        at("14:20", -4),
        true,
      ),
    ],
    counted: { hits: 4, of: 12, ms: null },
  },
  {
    ...samePermission,
    evidence: [
      ...samePermission.evidence,
      line(49, "Edit `flows/leave-the-list.http`", at("09:31", -5), false),
    ].map((e) => ({
      ...e,
      text: e.text.replace(/^Edit (flows\S+)$/, "Edit `$1`"),
    })),
  },
  {
    ...waitsForTester,
    evidence: [
      wait(-6, 12),
      wait(-5, 52),
      wait(-4, 61),
      wait(-1, 9),
      wait(0, 56),
    ],
  },
];

/** The Reviewer and one Tester ran on a subscription, which tells no price. */
const spent: RoleSpend[] = [
  { role: "builder", model: "claude-opus-5-6", usd: 31.4, unpriced: 0 },
  { role: "tester", model: "claude-sonnet-5-6", usd: 9.85, unpriced: 1 },
  { role: "lead", model: "claude-opus-5-6", usd: 7.2, unpriced: 0 },
  { role: "committer", model: "claude-sonnet-5-6", usd: 1.05, unpriced: 0 },
  { role: "reviewer", model: "claude-opus-5-6", usd: null, unpriced: 2 },
];

/** Health in the Factory view: seven days until this afternoon, with what each scene has agreed on in `over`. */
export function sevenDays(over: Partial<Health> = {}): Health {
  return story({
    total: numbers({
      done: 7,
      firstTime: 5,
      judged: 12,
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
    parts: SEVEN.done.map((done, i) =>
      numbers({
        done,
        sentBack: SEVEN.sentBack[i],
        restarts: SEVEN.restarts[i],
        waits: SEVEN.wait[i] ? 1 : 0,
        waitMs: SEVEN.wait[i]! * MINUTE,
        longestWaitMs: SEVEN.wait[i]! * MINUTE,
        asked: SEVEN.asked[i],
      }),
    ),
    suggestions: suggested(),
    rules: [],
    proposals: [],
    ...{ spent },
    ...over,
  });
}

/** `health` after a yes to the check, three tasks ago. */
export function withCheckAdded(health: Health): Health {
  const found = health.suggestions.find((s) => s.id === missedEdge.id)!;
  const rule = agreed(found, at("11:38"), { hits: 0, of: 3, ms: null });
  accepted.set(rule.id, found);
  return {
    ...health,
    suggestions: health.suggestions.filter((s) => s !== found),
    rules: [rule, ...health.rules],
  };
}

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

const KNOWN = [leftOut, ...ALL];
const placeOf = ({ id }: HealthSuggestion) =>
  KNOWN.findIndex((s) => s.id === id);

/** What waits in Health, as the host counts it: with what the newest look-back proposes. */
export const waitingIn = ({
  health,
  retros = [],
}: Pick<Scene, "health" | "retros">): number => {
  const [newest] = [...retros].sort((a, b) => b.toMs - a.toMs);
  const proposed = newest?.proposals.filter((p) => p.approved === null) ?? [];
  return (
    (health?.suggestions.length ?? 0) +
    (health?.proposals?.length ?? 0) +
    proposed.length
  );
};

/** One more of a role is one more everywhere, until the change is taken back. */
export function withMembers(
  factory: FactorySnapshot,
  before: Health,
  after: Health,
): FactorySnapshot {
  const added = (from: Health, to: Health) =>
    to.rules.flatMap(({ id, about }) =>
      about?.type === "waiting" && !from.rules.some((r) => r.id === id)
        ? [about.role]
        : [],
    );
  const [more, less] = [added(before, after), added(after, before)];
  const by = (role: Role) =>
    more.filter((r) => r === role).length -
    less.filter((r) => r === role).length;
  if (more.length + less.length === 0) return factory;
  const { limits } = factory;
  return {
    ...factory,
    team: factory.team.map((r) => ({ ...r, count: r.count + by(r.role) })),
    limits: {
      ...limits,
      builders: limits.builders + by("builder"),
      testers: limits.testers + by("tester"),
    },
  };
}

/** In the order they were found, wherever they come back from. */
const inOrder = (list: readonly HealthSuggestion[]) =>
  [...new Map(list.map((s) => [s.id, s])).values()].sort(
    (a, b) => placeOf(a) - placeOf(b),
  );

/** What a yes answered, by the rule it made: as the scene has it. */
const accepted = new Map<string, HealthSuggestion>();
/** What was taken out, and where it stood. */
const removed = new Map<
  string,
  { at: number; rule?: HealthRule; repair?: Health["repairs"][number] }
>();

const asSuggested = (change: string) =>
  accepted.get(change) ?? KNOWN.find((s) => `agreed-${s.id}` === change);

function without(health: Health, id: string): HealthRule[] {
  const at = health.rules.findIndex((r) => r.id === id);
  if (at >= 0) removed.set(id, { at, rule: health.rules[at] });
  return health.rules.filter((_, i) => i !== at);
}

const placed = <T>(list: readonly T[], at: number, one: T): T[] => [
  ...list.slice(0, at),
  one,
  ...list.slice(at),
];

/** The change an answer makes; `null` for actions that are not about Health. */
export function applyHealth(
  health: Health,
  action: FactoryAction,
): { health: Health; made: string | null } | null {
  switch (action.type) {
    case "answerSuggestion": {
      const { suggestion: id, answer } = action;
      const found = [...health.suggestions, ...health.putOff, ...KNOWN].find(
        (s) => s.id === id,
      )!;
      const suggestions = health.suggestions.filter((s) => s.id !== id);
      const putOff = health.putOff.filter((s) => s.id !== id);
      if (answer === "bringBack")
        return {
          health: {
            ...health,
            suggestions: inOrder([...suggestions, found]),
            putOff,
          },
          made: null,
        };
      if (answer === "putOff")
        return {
          health: {
            ...health,
            suggestions,
            putOff: [...putOff, { ...found, putOffMs: now() }],
          },
          made: null,
        };
      if (answer === "refuse")
        return { health: { ...health, suggestions, putOff }, made: null };
      const rule = agreed(found, now(), { hits: 0, of: 0, ms: null });
      accepted.set(rule.id, found);
      return {
        health: {
          ...health,
          suggestions,
          putOff,
          rules: [rule, ...health.rules],
        },
        made: rule.id,
      };
    }
    case "undoChange": {
      if (!health.rules.some((r) => r.id === action.change)) return null;
      const back = asSuggested(action.change);
      const suggestions = back
        ? inOrder([...health.suggestions, back])
        : health.suggestions;
      return {
        health: {
          ...health,
          rules: without(health, action.change),
          suggestions,
        },
        made: null,
      };
    }
    case "answerProposal":
      if (action.approve) return null;
      return {
        health: { ...health, rules: without(health, action.proposal) },
        made: null,
      };
    case "forgetLesson": {
      const at = health.repairs.findIndex(
        (r) => r.lesson?.id === action.lesson,
      );
      if (at < 0)
        return {
          health: { ...health, rules: without(health, action.lesson) },
          made: null,
        };
      removed.set(action.lesson, { at, repair: health.repairs[at] });
      return {
        health: {
          ...health,
          repairs: health.repairs.filter((_, i) => i !== at),
        },
        made: null,
      };
    }
    case "putBack": {
      // As the engine does: what was removed stands again where it was.
      const was = removed.get(action.rule);
      if (!was) return null;
      removed.delete(action.rule);
      const suggestions = health.suggestions.filter(
        (s) => `agreed-${s.id}` !== action.rule,
      );
      const rules = was.rule
        ? placed(health.rules, was.at, was.rule)
        : health.rules;
      const repairs = was.repair
        ? placed(health.repairs, was.at, was.repair)
        : health.repairs;
      return {
        health: { ...health, suggestions, rules, repairs },
        made: action.rule,
      };
    }
    default:
      return null;
  }
}

/** Health of a scene, the same that its Lead's window and the dot on the tab count. */
export function healthOf(
  scene: Pick<Scene, "factory" | "health">,
): Health | undefined {
  if (scene.factory?.healthWaiting) scene.health ??= health();
  return scene.health;
}

const scene = (shown: Health): Scene => {
  setNow(NOW);
  return {
    factory: orders({ healthWaiting: shown.suggestions.length }),
    health: shown,
    dark: true,
    open: async () => {
      await executeAction("factory.board.open");
      await executeAction("factory.lead.open");
      await executeAction("factory.health.open");
    },
  };
};

export const healthScenes: Scenes = {
  Health: () => scene(health()),
};

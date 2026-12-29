/** The ordering app on its way to a factory: it is read step by step, corrected, started, and the start taken back. */
import type {
  FactorySnapshot,
  FoundEvidence,
  FoundTask,
  Setup,
  SetupEdit,
  SetupFacts,
  TaskCard,
  TriedCommand,
} from "@/platform/ipc";
import type { FactoryClient } from "../client";
import { now } from "../shared/format";
import { TRACKERS } from "../shared/trackers";
import { orders } from "./board";
import { currentScene, type Scene } from "./current";
import { lead, member } from "./people";
import { leftOut } from "./setup";
import {
  ALL_READ,
  doingAt,
  factsAt,
  firstCommit,
  line,
  lookOf,
  progressAt,
  REPAIR,
  setupAt,
  stepAfter,
  STOPPED,
  TOOL_IS_MISSING,
  triedOut,
  whenRead,
  whileReading,
  withStep,
  type SetupCase,
} from "./setupPlan";
import { card, columns, landed, message, meter } from "./table";
import { checksOf, detailOf, event } from "./task-parts";
import { treeOf } from "./task-files";

/** How long one step of the reading takes. */
const STEP = 700;
/** How long trying a command, or an answer of the Lead, takes. */
const MOMENT = 900;

// The running board

const NUMBERS: Record<string, number> = { cancel: 60, deposits: 61, refund: 62, allergens: 63, narrow: 64, queue: 65 };

/** The team's card: a Builder has the first, the others wait for their checks. */
function ofTeam(found: FoundTask, id: number, place: number): TaskCard {
  const first = place === 0;
  return card(id, {
    title: found.title,
    size: found.size,
    priority: found.priority,
    ticket: found.key ?? null,
    checksTotal: found.drafted?.length ?? 0,
    order: place,
    state: first ? "building" : "planned",
    next: place === 1,
    line: first
      ? found.id === "t52"
        ? "Writing the check in OrderService"
        : "Writing its checks"
      : place === 1
        ? "Starts when a Builder is free"
        : "The Lead is writing its checks",
    people: first ? ["Builder-1"] : [],
    sinceMs: now(),
  });
}

const leftAtStart = (of: TaskCard): TaskCard => ({
  ...of,
  state: "planned",
  next: false,
  line: "",
  people: [],
  hold: { reason: "setAside", text: "The factory started without tasks.", sinceMs: now() },
});

/** What stays with whoever has it, and what was finished before. */
function ofOthers(found: FoundTask, id: number, order: number): TaskCard {
  const { title, size, priority, key = null, status, assignee = null, column = "planned", work = null } = found;
  const base = { title, size, priority, order };
  if (column === "done") return landed(id, null, null, now(), { ...base, line: "Done before the factory started." });
  if (found.whose === "other" && work?.asksReview && work.pullRequest !== null)
    return card(id, {
      ...base,
      state: column,
      line: `${work.author} asks for your review`,
      review: {
        pullRequest: work.pullRequest,
        author: work.author ?? "",
        url: work.url ?? "",
        stage: "reading",
        drafted: 0,
        kept: 0,
        sent: 0,
        open: 0,
        replied: 0,
        vote: null,
        state: "open",
      },
    });
  if (key)
    return card(id, {
      ...base,
      state: column,
      line: `${status} in Jira`,
      mirror: {
        kind: found.whose === "other" ? "following" : "assigned",
        key,
        status: status ?? "",
        category: column === "planned" ? "new" : "indeterminate",
        issueType: null,
        assignee,
        updated: null,
        pullRequests: [],
        comments: null,
        gone: false,
      },
    });
  return card(id, { ...base, state: column, line: found.origin, own: work });
}

const teamIn = (setup: Setup) =>
  setup.found
    .filter((f) => f.accepted && f.whose === "team" && f.column !== "done")
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));

/** Two tasks that began together, each in a worktree of its own. */
export function twoAtWork(factory: FactorySnapshot): FactorySnapshot {
  const first = factory.cards.find((c) => c.state === "building" && c.people.length > 0);
  const second = factory.cards.find((c) => c.state === "planned" && !c.mirror && !c.own);
  if (!first || !second) return factory;
  const name = second.ticket ?? `#${second.id}`;
  return {
    ...factory,
    cards: factory.cards.map((c) =>
      c === second ? { ...second, state: "building", next: false, line: first.line, people: ["Builder-2"] } : c,
    ),
    members: factory.members.map((m) =>
      m.name === "Builder-2"
        ? {
            ...m,
            state: "working",
            task: second.id,
            activity: first.line,
            sinceMs: first.sinceMs,
            worktree: treeOf(second.ticket ?? `task-${second.id}`),
            branch: `task/${name}`,
          }
        : m,
    ),
  };
}

/** The factory a moment after the start. `withoutTasks`: what the plan had for the team is set aside. */
function started(setup: Setup, withoutTasks: boolean): FactorySnapshot {
  const base = orders();
  const team = teamIn(setup);
  let next = 70;
  const planned = team.map((f, i) => ofTeam(f, f.number ?? NUMBERS[f.id] ?? next++, i));
  const setAside = withoutTasks ? planned.map(leftAtStart) : [];
  const cards = [
    ...(withoutTasks ? [] : planned),
    ...setup.found
      .filter((f) => f.accepted && !team.includes(f))
      .map((f, i) => {
        const earlier = /^done-(\d+)$/.exec(f.id);
        return ofOthers(f, earlier ? 39 - Number(earlier[1]) : (NUMBERS[f.id] ?? f.number ?? next++), team.length + i);
      }),
  ];
  const first = withoutTasks ? undefined : cards[0];
  const name = first ? (first.ticket ?? `#${first.id}`) : null;
  const tree = first && { worktree: treeOf(first.ticket ?? `task-${first.id}`), branch: `task/${name}` };
  const said = setup.talk?.find((l) => l.who === "Lead" && !l.pending)?.text;
  const ideOnly = base.usage.parts?.filter((p) => p.place !== "worktree");
  return {
    ...base,
    kind: setup.kind,
    host: setup.host,
    team: setup.team,
    limits: setup.limits,
    delegation: setup.delegation,
    plan: { ...setup.plan, approvedMs: now() },
    columns: columns({ building: 3, testing: 2 }),
    flow: { state: "flowing", doneToday: 0, sentBack: 0, typicalMs: null, stuck: [] },
    cards,
    setAside,
    decisions: [],
    grants: [],
    versions: [],
    members: [
      lead,
      ...[1, 2, 3].map((n) =>
        n === 1 && first
          ? member("builder", 1, { state: "working", task: first.id, activity: first.line, sinceMs: now(), ...tree })
          : member("builder", n),
      ),
      member("committer", 1),
      member("tester", 1),
      member("tester", 2),
    ],
    usage: {
      ...base.usage,
      cpuCores: meter(0.4, setup.limits.cpuCores),
      memoryGb: meter(0.8, setup.limits.memoryGb),
      diskGb: meter(1.6, setup.limits.diskGb),
      spendUsd: meter(0, setup.limits.spendUsd),
      byTask: [],
      days: [],
      record: [],
      parts: ideOnly,
      queue: [],
    },
    leadTalk: [
      ...(said ? [message("start-1", "Lead", now(), said, { kind: "told" })] : []),
      event(
        "start-2",
        "15:12",
        withoutTasks
          ? "The factory is running. No task is started. Hand a card to the team or create a task."
          : "You started the team.",
        { atMs: now() },
      ),
      ...(name
        ? [
            message(
              "start-3",
              "Lead",
              now(),
              `A Builder has ${name}. I ask you here when something is yours to decide.`,
              {
                kind: "told",
              },
            ),
          ]
        : []),
    ],
    healthWaiting: 0,
    designsWaiting: 0,
    startedMs: now(),
    startCanBeUndone: true,
  };
}

/** The pages of the cards that are no tickets. */
const pagesOf = (setup: Setup, cards: readonly TaskCard[]): NonNullable<Scene["beside"]> =>
  Object.fromEntries(
    cards
      .filter((c) => !c.mirror)
      .map((c) => {
        const { drafted = [], reason } = setup.found.find((f) => f.title === c.title) ?? {};
        return [c.id, () => detailOf(c, { goal: reason ?? c.title, checks: checksOf(drafted) })];
      }),
  );

// The corrections

/** What the corrections of one setup replaced, for their Undo. */
interface Replaced {
  /** By `task:evidence`. */
  apart: Map<string, { evidence: FoundEvidence; at: number }>;
  /** By `task:other`. */
  merged: Map<string, { task: FoundTask; other: FoundTask; at: number }>;
  /** Whose a card was before it was put first. */
  first: Map<string, FoundTask["whose"]>;
}

const gone = (id: string) => new Error(`There is no card ${id} in this review`);
const isFinished = ({ state }: FoundTask) => state === "delivered" || state === "verified";

/** Whether the team may have it; says in words why not. */
function refuseTaken(found: FoundTask) {
  if (isFinished(found)) throw new Error(`${found.title} is finished already`);
  if (found.whose === "other") throw new Error(`${found.who} has ${found.title}. The team leaves it alone`);
}

/** `setup` with the team's cards numbered in the order of `ids`; the team's others come after them as they were. */
function inOrder(setup: Setup, ids: readonly string[]): Setup {
  const place = ({ id }: FoundTask) => {
    const at = ids.indexOf(id);
    return at < 0 ? ids.length : at;
  };
  const team = teamIn(setup).sort((a, b) => place(a) - place(b));
  return {
    ...setup,
    found: setup.found.map((f) => {
      const at = team.indexOf(f);
      // What is off the board keeps its place for its Undo.
      return { ...f, order: at >= 0 ? at + 1 : f.accepted ? null : f.order };
    }),
  };
}

function corrected(setup: Setup, edit: SetupEdit, replaced: Replaced): Setup {
  const cardOf = (id: string) => {
    const found = setup.found.find((f) => f.id === id);
    if (!found) throw gone(id);
    return found;
  };
  const put = (id: string, over: Partial<FoundTask>): Setup => {
    cardOf(id);
    return { ...setup, found: setup.found.map((f) => (f.id === id ? { ...f, ...over } : f)) };
  };
  const { facts } = setup;
  switch (edit.type) {
    case "accept":
      return inOrder(put(edit.task, { accepted: edit.accepted }), []);
    case "editTask":
      return put(edit.task, { title: edit.title, size: edit.size, priority: edit.priority });
    case "whose": {
      const found = cardOf(edit.task);
      if (edit.whose !== "team") return inOrder(put(edit.task, { whose: edit.whose }), []);
      refuseTaken(found);
      return inOrder(put(edit.task, { whose: "team", order: setup.found.length + 1 }), []);
    }
    case "first": {
      const found = cardOf(edit.task);
      refuseTaken(found);
      replaced.first.set(found.id, found.whose);
      return inOrder(put(edit.task, { whose: "team", accepted: true }), [edit.task]);
    }
    case "order": {
      const { tasks, toTeam } = edit;
      if (toTeam) refuseTaken(cardOf(toTeam));
      for (const id of tasks)
        if (cardOf(id).whose !== "team" && id !== toTeam) throw new Error(`${cardOf(id).title} is not in the plan`);
      const was = edit.undoFirst ? replaced.first.get(cardOf(edit.undoFirst).id) : undefined;
      if (was) replaced.first.delete(edit.undoFirst!);
      const whose = (f: FoundTask) => (f.id === toTeam ? "team" : was && f.id === edit.undoFirst ? was : f.whose);
      return inOrder({ ...setup, found: setup.found.map((f) => ({ ...f, whose: whose(f) })) }, tasks);
    }
    case "same": {
      const [task, other] = [cardOf(edit.task), cardOf(edit.other)];
      replaced.merged.set(`${task.id}:${other.id}`, { task, other, at: setup.found.indexOf(other) });
      const whole = put(task.id, {
        sources: [...task.sources, ...other.sources],
        commits: [...task.commits, ...other.commits],
        evidence: [...(task.evidence ?? []), ...(other.evidence ?? [])],
        key: task.key ?? other.key,
        work: task.work ?? other.work,
      });
      return inOrder({ ...whole, found: whole.found.filter((f) => f.id !== other.id) }, []);
    }
    case "notPart": {
      const { evidence = [] } = cardOf(edit.task);
      const at = evidence.findIndex((e) => e.id === edit.evidence);
      if (at < 0) throw new Error(`There is no evidence ${edit.evidence} in this review`);
      if (at === 0) throw new Error("The card is about this. Take the card off the board when it is wrong");
      replaced.apart.set(`${edit.task}:${edit.evidence}`, { evidence: evidence[at]!, at });
      return put(edit.task, { evidence: evidence.filter((_, i) => i !== at) });
    }
    case "correct": {
      const [, kind, key] = /^(apart|own:merge):(.+)$/.exec(edit.correction) ?? [];
      const apart = kind === "apart" && edit.apply ? replaced.apart.get(key!) : undefined;
      if (apart) {
        replaced.apart.delete(key!);
        const task = key!.slice(0, -apart.evidence.id.length - 1);
        const evidence = [...(cardOf(task).evidence ?? [])];
        evidence.splice(apart.at, 0, apart.evidence);
        return put(task, { evidence });
      }
      const merged = kind === "own:merge" && edit.apply === false ? replaced.merged.get(key!) : undefined;
      if (!merged) throw new Error("The plan changed in the meantime, so nothing was done");
      replaced.merged.delete(key!);
      const { sources, commits, evidence, key: ticket, work, order } = merged.task;
      const apartAgain = put(merged.task.id, { sources, commits, evidence, key: ticket, work, order });
      apartAgain.found.splice(merged.at, 0, merged.other);
      return inOrder(apartAgain, []);
    }
    case "add":
      return inOrder({ ...setup, found: [...setup.found, asked(setup, edit.title)] }, []);
    case "answerQuestion": {
      const open = setup.talk?.find((l) => l.id === edit.line && !l.answered);
      if (!open) throw new Error(`There is no open question ${edit.line} in this review`);
      const added = asked(setup, edit.text);
      const talk = setup.talk!.map((l) => (l === open ? { ...l, answered: true } : l));
      return inOrder(
        {
          ...setup,
          found: [...setup.found, added],
          delegation: { ...setup.delegation, goal: setup.delegation.goal || edit.text },
          talk: [
            ...talk,
            line("You", edit.text),
            line("Lead", `Planned as #${added.number}. I write its checks once you start.`),
          ],
        },
        [],
      );
    }
    case "command": {
      if (!facts) throw new Error("Nothing was read yet");
      const next = { ...factsAt("noGit", 2)[edit.which], command: edit.line, from: null };
      return { ...setup, facts: { ...facts, [edit.which]: next } };
    }
    case "follow": {
      if (!facts) throw new Error("Nothing was read yet");
      const others = facts.follows.filter((f) => f.path !== edit.path);
      const known = factsAt("whole", ALL_READ).follows.find((f) => f.path === edit.path);
      const file = known ?? { path: edit.path, lines: null, items: null, skill: false };
      return { ...setup, facts: { ...facts, follows: edit.on ? [...others, file] : others } };
    }
    case "skip":
    case "bringBack": {
      const out = edit.type === "skip";
      const sources = setup.sources.map((s) => (s.id === edit.source ? leftOut(s, out) : s));
      const stays = ({ tracker }: { tracker: string }) => !out || tracker !== TRACKERS[edit.source];
      return { ...setup, sources, facts: facts && { ...facts, tickets: facts.tickets.filter(stays) } };
    }
    case "setLimits":
      return { ...setup, limits: edit.limits };
    case "setTeam":
      return { ...setup, team: edit.team };
    case "setDelegation":
      return { ...setup, delegation: edit.delegation };
    case "setBranch":
      return { ...setup, delegation: { ...setup.delegation, branch: edit.branch } };
    case "setPlan":
      return { ...setup, plan: edit.plan };
    case "setDesign":
      return { ...setup, design: { by: edit.by, capture: edit.by === "command" ? edit.capture : null } };
    default:
      return setup;
  }
}

/** Work in the person's own words. */
function asked(setup: Setup, title: string): FoundTask {
  const used = setup.found.flatMap((f) => f.number ?? []);
  const number = Math.max(0, ...used) + 1;
  return {
    id: `asked-${number}`,
    title,
    size: "medium",
    priority: "normal",
    state: "toDo",
    origin: "You asked for it.",
    who: "You",
    sources: [],
    commits: [],
    checks: [],
    partial: false,
    accepted: true,
    whose: "team",
    column: "planned",
    reason: "You asked for it.",
    order: setup.found.length + 1,
    work: null,
    key: null,
    status: null,
    assignee: null,
    drafted: [],
    evidence: [],
    number,
  };
}

// The way

/** Loaded on demand: the store of the setup reads the sample. */
const readAgain = async () => (await import("../setup/store")).loadSetup();

type Way = Pick<Scene, "setup" | "factory" | "answers"> & {
  /** Reads on from where it is; the scene of the reading does it by itself. */
  goOn: () => void;
};

/**
 * The project of `kase`: `null` before anything is read, else at `step` of the reading, `ALL_READ` for the plan, and
 * `"started"` once the team works. Every button of the pages does what it says.
 */
export function setupWay(kase: SetupCase, from: number | null | "started"): Way {
  const isStarted = from === "started";
  let step = from === null ? 0 : isStarted ? ALL_READ : from;
  let hasGit = kase !== "noGit" || from !== null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const replaced: Replaced = { apart: new Map(), merged: new Map(), first: new Map() };

  const setup = from === null ? null : { ...setupAt(kase, step), acceptedMs: isStarted ? now() : null };
  const factory = isStarted ? started(setup!, false) : null;

  /** The scene while it is the one that is shown. */
  const mine = () => {
    const scene = currentScene();
    return scene?.answers === answers ? scene : null;
  };
  const change = (over: Partial<Setup>): Setup => {
    const scene = mine();
    if (!scene?.setup) throw new Error("This project has no review");
    return (scene.setup = { ...scene.setup, ...over, revision: scene.setup.revision + 1 });
  };
  const soon = (run: () => void, ms = MOMENT) =>
    setTimeout(() => {
      if (!mine()?.setup) return;
      run();
      void readAgain();
    }, ms);

  const advance = () => {
    const before = mine()?.setup;
    if (!before?.reading) return;
    step = stepAfter(kase, step);
    const talk = step < ALL_READ ? whileReading(before.talk ?? [], doingAt(step)) : whenRead(kase);
    change({ ...progressAt(kase, step), found: withStep(kase, before.found, step), talk });
    if (step < ALL_READ) goOn();
  };
  const goOn = () => {
    clearTimeout(timer);
    timer = soon(advance, STEP);
  };

  const answers: Partial<FactoryClient> = {
    setupLook: async () => lookOf(kase, hasGit),
    async setupStart() {
      const scene = mine();
      if (!scene) throw new Error("This project has no review");
      const { setup: kept } = scene;
      if (kept?.stopped)
        change({ ...progressAt(kase, step), found: kept.found, talk: whileReading(kept.talk ?? [], doingAt(step)) });
      else {
        step = 0;
        scene.setup = setupAt(kase, step);
      }
      goOn();
      return scene.setup!;
    },
    async setupCancel() {
      clearTimeout(timer);
      const talk = mine()?.setup?.talk ?? [];
      change({ reading: false, stopped: true, talk: [...whileReading(talk, null), line("Lead", STOPPED)] });
    },
    async setupEdit(_revision, edit) {
      const { setup: before } = mine() ?? {};
      if (!before) throw new Error("This project has no review");
      return change(corrected(before, edit, replaced));
    },
    async setupForget() {
      clearTimeout(timer);
      const scene = mine();
      if (scene) scene.setup = null;
    },
    async setupTry(which) {
      const put = (over: (name: "build" | "tests") => Partial<TriedCommand>): SetupFacts => {
        const facts = mine()!.setup!.facts!;
        const tried = (name: "build" | "tests") =>
          which.includes(name) ? { ...facts[name], ...over(name) } : facts[name];
        return { ...facts, build: tried("build"), tests: tried("tests") };
      };
      const clean = { ms: null, passed: null, total: null, failing: [], missing: null, note: null };
      change({ facts: put(() => ({ ...clean, state: "trying" })) });
      soon(() => {
        const { found, talk = [] } = mine()!.setup!;
        // What was wrong is right now, so nothing has to be repaired or installed first.
        const passed = which.includes("tests") ? found.filter((f) => f.id !== REPAIR) : found;
        change({
          facts: put((name) => triedOut(kase, name, true)),
          found: passed,
          talk: talk.filter((l) => l.text !== TOOL_IS_MISSING),
        });
      });
    },
    async setupAsk(text) {
      const { talk = [] } = mine()?.setup ?? {};
      const doing = line("Lead", "", { pending: true });
      change({ talk: [...talk, line("You", text), doing] });
      soon(() => {
        const said = (mine()!.setup!.talk ?? []).filter((l) => l.id !== doing.id);
        change({
          talk: [...said, line("Lead", "I will change the plan. You see it on the board before anything starts.")],
        });
      });
    },
    setupFirstCommit: async () => firstCommit(),
    async setupRepository() {
      hasGit = true;
    },
    async activate(_revision, withoutTasks) {
      const scene = mine();
      if (!scene?.setup) throw new Error("This project has no review");
      change({ acceptedMs: now() });
      scene.factory = started(scene.setup, withoutTasks);
      scene.tasks = {};
      scene.beside = pagesOf(scene.setup, [...scene.factory.cards, ...scene.factory.setAside]);
    },
    async undoStartPreview() {
      const { factory: running } = mine() ?? {};
      const possible = !!running?.startCanBeUndone;
      const first = running?.cards.find((c) => c.state === "building" && c.people.length > 0);
      return {
        possible,
        whyNot: possible ? null : "This project has no factory.",
        removes: possible
          ? [
              { kind: "folder", text: "The folder .openidea/factory", meta: null },
              {
                kind: "copies",
                text: "The team's copy of the project",
                meta: first ? `With what it wrote there for ${first.ticket ?? `#${first.id}`}` : null,
              },
              { kind: "messages", text: "The team's messages since the start", meta: null },
              { kind: "record", text: "The board and its record", meta: null },
            ]
          : [],
        stays: [
          { kind: "folder", text: "Your files, branches and tickets", meta: null },
          { kind: "record", text: "What was found", meta: null },
        ],
        keptFiles: [],
      };
    },
    async undoStart() {
      const scene = mine();
      if (!scene?.factory) throw new Error("This project has no factory.");
      scene.factory = null;
      if (scene.setup) change({ acceptedMs: null });
    },
  };
  return { setup, factory, answers, goOn };
}

/** Answers the factory's calls from the current scene; simple changes are applied to it. */
import { docBackend } from "@/editor/core/backend";
import type {
  CommitSheet,
  Decision,
  Delivery,
  DesignBook,
  FactoryAction,
  FactoryReceipt,
  FactorySnapshot,
  FoundTask,
  Grant,
  Health,
  HealthRule,
  JiraComment,
  JiraDossier,
  LeftFile,
  Limits,
  Message,
  OverviewTone,
  RuleProposal,
  Setup,
  SetupEdit,
  SetupLine,
  Source,
  TaskCard,
  TaskComment,
  TaskCommentReply,
  TaskDetail,
  TaskOverview,
  TicketNotes,
  TicketWork,
  TriedCommand,
} from "@/platform/ipc";
import type { FactoryClient } from "../client";
import { now } from "../shared/format";
import { mentionsOf } from "../shared/mentions";
import { reopened } from "../manage/health/spent";
import type { RepositoryAction, RepositoryId, WithRepositories } from "../shared/repositoryTypes";
import { cardOfTicket } from "../shared/ticketSummary";
import { TRACKERS } from "../shared/trackers";
import { isQuick } from "../shared/workflow";
import { columnOf } from "../task/ticketModel";
import { isToChoose } from "../design/model";
import { comment, keepAnswer, onComment } from "./comments";
import { approveDesigns, takeBackDesigns, writeStory } from "./approve";
import { applyDesign, applyDraw, captureSample, drawingOf, SAMPLE_TASK } from "./design";
import { onBrief } from "./brief";
import { pausedTeam } from "./people";
import { applyHealth, healthOf, noHealth, waitingIn, withMembers } from "./health";
import { goOn, isReading, joinAdded, networkAnswers, onNetwork, startsReading } from "./network";
import { lookedAt, onRepositories, preparation, prepared, triedIn, waitsIn } from "./repositories";
import { followed, reviewed } from "./review";
import { everyModelOf } from "./models";
import { currentScene, type Scene } from "./scene";
import { leftOut } from "./setup";
import { applyStandup, standupOf } from "./standup";
import { quickDetail, quickLine, quickQuestion, type SampleAsk } from "./scenes/quick";
import { BRANCHES, card, decision, KINDS, leadChange, message, stages } from "./table";

const missing = (what: string) => Promise.reject(new Error(`The sample has no ${what}`));
let posted = 0;

const withCard = (factory: FactorySnapshot, id: number, change: Partial<TaskCard>): FactorySnapshot => ({
  ...factory,
  cards: factory.cards.map((c) => (c.id === id ? { ...c, ...change } : c)),
});

const withNotes = (factory: FactorySnapshot, key: string, change: Partial<TicketNotes>): FactorySnapshot => {
  const tickets = factory.tickets ?? [];
  const was = tickets.find((t) => t.key === key) ?? {
    key,
    draft: null,
    draftingMs: null,
    touches: null,
    lookingMs: null,
  };
  return { ...factory, tickets: [...tickets.filter((t) => t !== was), { ...was, ...change }] };
};

/** All that the person wrote on a task's ticket and pull request. */
const ownPosts = (detail: TaskDetail | undefined) =>
  (detail?.comments ?? []).flatMap((c) => [c, ...c.replies]).filter((c) => c.own && c.text !== "");

/** Keeps a card as it is now and as the team got it: `takeFromTeam` compares and brings back. */
function keepHanded(scene: Scene, factory: FactorySnapshot, card: TaskCard, detail: TaskDetail | undefined) {
  const given = scene.tasks?.[card.id];
  beforeIn(scene).handed.set(card.id, {
    card,
    detail,
    known: new Set([
      ...factory.decisions.map((d) => d.id),
      ...(given?.messages ?? []).map((m) => m.id),
      ...(given?.comments ?? []).map((c) => c.id),
      ...ownPosts(given).map((c) => c.id),
    ]),
  });
}

const ofLookBack = ({ retros = [] }: Scene, proposal: string) =>
  retros.some((r) => r.proposals.some((p) => p.id === proposal));

/** The card as it was before the hand-over, while nobody has begun. What others wrote meanwhile stays. */
function takenBack(scene: Scene, factory: FactorySnapshot, id: number): FactorySnapshot {
  const { handed } = beforeIn(scene);
  const before = handed.get(id);
  if (!before) throw new Error(`Nothing shows how #${id} was before the team had it.`);
  const { known } = before;
  const isNew = (one: { id: string }) => !known.has(one.id);
  const card = [...factory.cards, ...factory.setAside].find((c) => c.id === id)!;
  const detail = scene.tasks?.[id];
  const hasBegun =
    card.state !== "planned" ||
    card.people.length > 0 ||
    card.candidate !== null ||
    factory.members.some((m) => m.task === id) ||
    factory.decisions.some((d) => d.task === id && isNew(d)) ||
    ownPosts(detail).some(isNew);
  if (hasBegun) throw new Error(`The team has begun #${id}. Use Set Aside to stop it.`);
  handed.delete(id);
  if (detail && before.detail)
    scene.tasks![id] = {
      ...before.detail,
      messages: [
        ...before.detail.messages,
        ...detail.messages.filter(isNew),
        message(`sample-${++posted}`, "Factory", now(), "Taken back from the team", { task: id, kind: "notice" }),
      ],
      comments: [...(before.detail.comments ?? []), ...(detail.comments ?? []).filter(isNew)],
      links: detail.links,
      ticketMoves: detail.ticketMoves,
    };
  // It was opened only since then, and is read again.
  else if (detail) delete scene.tasks![id];
  const back: TaskCard = { ...before.card, revision: card.revision + 1, update: card.update };
  const isOnBoard = factory.cards.some((c) => c.id === id);
  return {
    ...factory,
    cards: isOnBoard ? factory.cards.map((c) => (c.id === id ? back : c)) : [...factory.cards, back],
    setAside: factory.setAside.filter((c) => c.id !== id),
  };
}

/** What the person does with a Jira ticket; `null` for any other change. */
function onTicket(
  scene: Scene,
  factory: FactorySnapshot,
  action: FactoryAction,
): { next: FactorySnapshot; task: number | null } | null {
  switch (action.type) {
    case "handToTeam": {
      const card = factory.cards.find((c) => c.id === action.task)!;
      const ticket = card.mirror?.key ?? null;
      const detail = scene.tasks?.[action.task];
      const checksTotal = detail?.checks.length ?? 0;
      const handed: Partial<TaskCard> = { mirror: null, own: null, ticket, state: "planned", line: "", checksTotal };
      const issue = (ticket !== null && scene.tickets?.[ticket]?.issue) || null;
      if (detail)
        scene.tasks![action.task] = {
          ...detail,
          ...scene.handed?.[action.task]?.(),
          card: { ...detail.card, ...handed },
          ticket: issue && { key: ticket!, title: issue.summary, kind: issue.type, url: issue.url },
        };
      keepHanded(scene, factory, card, detail);
      return { next: withCard(factory, action.task, handed), task: action.task };
    }
    case "takeFromTeam":
      return { next: takenBack(scene, factory, action.task), task: action.task };
    case "askAboutTicket": {
      const text = scene.leadDrafts?.[action.ticket];
      const change =
        action.ask === "touches"
          ? { lookingMs: now() }
          : text
            ? { draft: { text, atMs: now() }, draftingMs: null }
            : { draftingMs: now() };
      return { next: withNotes(factory, action.ticket, change), task: null };
    }
    case "dropDraft":
      return { next: withNotes(factory, action.ticket, { draft: null, draftingMs: null }), task: null };
    default:
      return null;
  }
}

/** The question who gives way, now that the person has the merge open. */
function withMergeTaken(factory: FactorySnapshot, { card }: TaskDetail): Decision[] {
  const isIt = (d: Decision) => d.task === card.id && d.id.startsWith("merge-");
  const asked = factory.decisions.find(isIt);
  const taken: Decision = {
    ...(asked ??
      decision(`merge-${card.id}`, "Main changed the same lines. Which ones stay?", now(), { task: card.id })),
    kind: "stuck",
    blocks: [card.id],
    revision: (asked?.revision ?? 0) + 1,
    options: [
      { id: "merged", label: "I Merged It", detail: "It is checked again before it lands.", recommended: true },
      {
        id: "open",
        label: "Open the Merge",
        detail: "You choose line by line, in the task's own files.",
        recommended: false,
      },
      {
        id: "builder",
        label: "Let the Builder Do It",
        detail: "It brings both together and hands it over again.",
        recommended: false,
      },
    ],
  };
  return [...factory.decisions.filter((d) => !isIt(d)), taken];
}

/** A Jira write: refused while Jira is out of reach, like a read. */
function inJira(key: string) {
  const scene = currentScene();
  const dossier = scene?.tickets?.[key];
  if (scene?.jiraDown) throw new Error(scene.jiraDown);
  if (!scene || !dossier) throw new Error(`The sample has no ticket ${key}`);
  return { scene, dossier, put: (next: typeof dossier) => void (scene.tickets![key] = next) };
}

/** Reads one repository after the other until it is stopped or done; one that was started twice goes on once. */
const readers = new WeakSet<Scene>();
function read(scene: Scene): void {
  if (readers.has(scene) || !isReading(scene)) return;
  readers.add(scene);
  later(
    scene,
    "network",
    () => {
      readers.delete(scene);
      if (!isReading(scene)) return;
      goOn(scene);
      read(scene);
    },
    READING,
  );
}

const QUICK_CAP = 150_000;
/** How many tests the sample project has, and how many have run when it is first looked at. */
const SUITE = { ran: 211, total: 312 };

/** A quick task as it goes on: its card, its page and the question it waits with. */
function putQuick(scene: Scene, id: number, change: Partial<TaskCard>, ask: SampleAsk | null = null): void {
  const factory = scene.factory!;
  const was = factory.cards.find((c) => c.id === id);
  if (!was) return;
  const card: TaskCard = {
    ...was,
    ...change,
    ...(ask && { state: "needsYou" as const, waitsIn: "building" as const, line: quickLine[ask] }),
  };
  const asked = ask ? [quickQuestion(ask, card, card.candidate ?? undefined)] : [];
  scene.factory = {
    ...factory,
    revision: factory.revision + 1,
    cards: factory.cards.map((c) => (c.id === id ? card : c)),
    decisions: [...factory.decisions.filter((d) => d.task !== id), ...asked],
  };
  const page = scene.tasks?.[id] ?? quickDetail(card);
  scene.tasks = { ...scene.tasks, [id]: { ...page, card, decisions: asked } };
}

const nextLetter = (letter: string | null) => (letter ? String.fromCharCode(letter.charCodeAt(0) + 1) : "A");

/** The Builder has it, and hands it over a moment later. */
function buildQuick(scene: Scene, id: number, line: string): void {
  putQuick(scene, id, { state: "building", waitsIn: null, line, sinceMs: now(), people: ["Builder-2"] });
  later(
    scene,
    id,
    () => {
      const card = scene.factory!.cards.find((c) => c.id === id);
      if (!card?.quick || card.state !== "building") return;
      const workedMs = (card.quick.workedMs ?? 0) + now() - card.sinceMs;
      const quick = { ...card.quick, tokens: card.quick.tokens + 26_000, workedMs };
      putQuick(scene, id, { quick, candidate: nextLetter(card.candidate), sinceMs: now() }, "result");
    },
    MOMENT * 3,
  );
}

/** Kept: the suite runs, and it lands as the next version. */
function keepQuick(scene: Scene, id: number): void {
  const running = (done: number) => {
    const quick = scene.factory!.cards.find((c) => c.id === id)?.quick;
    if (quick)
      putQuick(scene, id, {
        state: "testing",
        waitsIn: null,
        quick: { ...quick, suite: { done, total: SUITE.total } },
      });
  };
  running(0);
  later(scene, id, () => running(SUITE.ran));
  later(
    scene,
    id,
    () => {
      const { cards, versions } = scene.factory!;
      const card = cards.find((c) => c.id === id);
      if (card?.state !== "testing" || !card.quick) return;
      const version = Math.max(0, ...versions.map((v) => v.number)) + 1;
      const commit = "d2f86a4";
      putQuick(scene, id, {
        state: "done",
        version,
        line: "",
        people: [],
        sinceMs: now(),
        quick: { ...card.quick, suite: null },
      });
      const landed: FactorySnapshot["versions"][number] = {
        number: version,
        task: id,
        title: card.title,
        commit,
        atMs: now(),
        current: true,
        playable: false,
        restores: null,
        neededBy: [],
      };
      scene.factory = {
        ...scene.factory!,
        versions: [landed, ...versions.map((v) => ({ ...v, current: false }))],
      };
      scene.tasks![id] = {
        ...scene.tasks![id]!,
        landing: {
          version,
          commit,
          branch: "main",
          atMs: now(),
          candidate: card.candidate ?? "A",
          rechecked: 0,
          suitePassed: SUITE.total,
          suiteTotal: SUITE.total,
          recoveryKept: false,
          built: true,
        },
      };
    },
    MOMENT * 4,
  );
}

/** Off the board at once; that it is gone is said when its folder is. */
function dropQuick(scene: Scene, id: number): void {
  const factory = scene.factory!;
  const card = factory.cards.find((c) => c.id === id)!;
  const asked = factory.decisions.filter((d) => d.task === id);
  const change = leadChange(`dropped-${id}-${++posted}`, now(), `Dropped #${id} “${card.title}”`, "");
  beforeIn(scene).dropped.set(change.id, { card, asked });
  scene.factory = {
    ...factory,
    revision: factory.revision + 1,
    cards: factory.cards.filter((c) => c.id !== id),
    decisions: factory.decisions.filter((d) => d.task !== id),
  };
  later(scene, "board", () => {
    const { plan } = scene.factory!;
    scene.factory = { ...scene.factory!, plan: { ...plan, changes: [...plan.changes, change] } };
  });
}

/** What a quick task is answered, and the Undo of its Drop; `false` for anything else. */
function onQuick(scene: Scene, action: FactoryAction): boolean {
  const factory = scene.factory!;
  if (action.type === "undoChange") {
    const was = beforeIn(scene).dropped.get(action.change);
    if (!was) return false;
    const { plan } = factory;
    const changes = plan.changes.map((c) => (c.id === action.change ? { ...c, undone: true } : c));
    scene.factory = { ...factory, revision: factory.revision + 1, plan: { ...plan, changes } };
    later(scene, "board", () => {
      const { cards, decisions } = scene.factory!;
      scene.factory = { ...scene.factory!, cards: [...cards, was.card], decisions: [...decisions, ...was.asked] };
    });
    return true;
  }
  if (action.type !== "decide") return false;
  const asked = factory.decisions.find((d) => d.id === action.decision);
  const card = factory.cards.find((c) => c.id === asked?.task);
  if (!asked || !card?.quick || !/^(?:result|quick)-/.test(asked.id)) return false;
  if (asked.revision !== action.revision) throw new Error("The question has changed since you read it");
  switch (action.option) {
    case "keep":
      keepQuick(scene, card.id);
      break;
    case "drop":
      dropQuick(scene, card.id);
      break;
    case "test":
      putQuick(scene, card.id, {
        state: "testing",
        waitsIn: null,
        quick: null,
        line: "Writing its checks from what is built",
        people: ["Lead"],
        sinceMs: now(),
      });
      later(scene, card.id, () => putQuick(scene, card.id, { checksTotal: 3 }));
      break;
    case "goOn":
      buildQuick(scene, card.id, "Going on from what is built");
      putQuick(scene, card.id, { quick: { ...card.quick, cap: card.quick.cap + QUICK_CAP } });
      break;
    default:
      buildQuick(scene, card.id, action.note ?? "Trying the build again");
  }
  return true;
}

/** The changes the board, the plan and the team make; anything else is said to be missing. */
function changed(factory: FactorySnapshot, action: FactoryAction): { next: FactorySnapshot; task: number | null } {
  switch (action.type) {
    case "orderPlanned":
      return {
        next: {
          ...factory,
          cards: factory.cards.map((c) =>
            action.tasks.includes(c.id) ? { ...c, order: action.tasks.indexOf(c.id) } : c,
          ),
        },
        task: null,
      };
    case "setTeam":
      return { next: { ...factory, team: action.team }, task: null };
    case "setKind": {
      const kind = KINDS.find((k) => k.id === action.kind);
      if (!kind) throw new Error(`There is no kind of software called ${action.kind}`);
      const at = Math.max(
        0,
        factory.stages.findIndex((s) => s.state === "now"),
      );
      return {
        next: { ...factory, kind, kindFrom: { type: "person" }, openPlayTests: 0, stages: stages(kind, at) },
        task: null,
      };
    }
    case "setBranch": {
      const { branch } = action;
      const from = factory.delegation.branch;
      const { main, here, others, underWay } = BRANCHES;
      if (![main, here, ...others].includes(branch)) throw new Error(`The branch ${branch} does not exist`);
      const kept = (c: TaskCard) => {
        const began = c.fromBranch ?? (underWay.includes(c.id) ? from : null);
        return { ...c, fromBranch: began === branch ? null : began };
      };
      return {
        next: { ...factory, delegation: { ...factory.delegation, branch }, cards: factory.cards.map(kept) },
        task: null,
      };
    }
    case "setPlan": {
      const { plan } = factory;
      if (action.revision !== plan.revision) throw new Error("The plan has changed since you read it");
      const given = Object.fromEntries(Object.entries(action.change).filter(([, v]) => v !== null && v !== undefined));
      return { next: { ...factory, plan: { ...plan, ...given, revision: plan.revision + 1 } }, task: null };
    }
    case "setAside": {
      const card = factory.cards.find((c) => c.id === action.task)!;
      return {
        next: {
          ...factory,
          cards: factory.cards.filter((c) => c !== card),
          // Nobody has to answer for it any more.
          decisions: factory.decisions.filter((d) => d.task !== card.id || d.state !== "waiting"),
          setAside: [
            ...factory.setAside,
            {
              ...card,
              line: action.reason,
              hold: { reason: "setAside", text: action.reason || "Set aside by you", sinceMs: now() },
            },
          ],
        },
        task: action.task,
      };
    }
    case "takeBack": {
      const card = factory.setAside.find((c) => c.id === action.task)!;
      return {
        next: {
          ...factory,
          setAside: factory.setAside.filter((c) => c !== card),
          // Jira says where its ticket stands.
          cards: [
            ...factory.cards,
            { ...card, state: card.mirror ? card.state : "planned", hold: null, order: factory.cards.length },
          ],
        },
        task: action.task,
      };
    }
    case "editTask": {
      const { title, size, priority, line } = action.change;
      return {
        next: withCard(factory, action.task, {
          ...(title && { title }),
          ...(size && { size }),
          ...(priority && { priority }),
          ...(line && { line }),
        }),
        task: action.task,
      };
    }
    case "addTask": {
      const { title, size, priority, checks, after, way } = action.task;
      const isQuickOne = way ? way === "quick" : isQuick(factory.delegation);
      const id = Math.max(0, ...factory.cards.map((c) => c.id), ...factory.setAside.map((c) => c.id)) + 1;
      const card: TaskCard = {
        id,
        revision: 1,
        title,
        line: "",
        state: "planned",
        size,
        priority,
        order: factory.cards.length,
        next: false,
        hold: null,
        people: [],
        checksTotal: checks.length,
        checksPassed: 0,
        checksFailed: 0,
        candidate: null,
        costUsd: null,
        version: null,
        sinceMs: now(),
        fresh: false,
        returns: 0,
        after,
        external: null,
        model: null,
        quick: isQuickOne
          ? { tokens: 0, cap: factory.limits.quickTokens ?? QUICK_CAP, suite: null, workedMs: 0 }
          : null,
      };
      return { next: { ...factory, cards: [...factory.cards, card] }, task: id };
    }
    case "restart":
    case "takeMerge":
      return { next: factory, task: action.task };
    case "assign":
      return { next: withCard(factory, action.task, { people: [action.member] }), task: action.task };
    case "sendPins":
      return {
        next: withCard(factory, action.task, { state: "building", line: action.pins[0]?.text ?? "" }),
        task: action.task,
      };
    case "holdMember":
      return {
        next: {
          ...factory,
          members: factory.members.map((m) =>
            m.name === action.member ? { ...m, state: action.hold ? "paused" : "working" } : m,
          ),
        },
        task: factory.members.find((m) => m.name === action.member)?.task ?? null,
      };
    case "undoChange": {
      const linked = Object.values(currentScene()?.tasks ?? {}).find((d) =>
        d.changes.some((c) => c.id === action.change),
      );
      const takes = linked && takesTicket(linked, action.change);
      return {
        next: {
          ...(takes ? withCard(factory, linked.card.id, { ticket: null }) : factory),
          tickets: factory.tickets?.map((n) => ({ ...n, work: n.work?.filter((w) => w.change !== action.change) })),
          plan: {
            ...factory.plan,
            changes: factory.plan.changes.map((c) => (c.id === action.change ? { ...c, undone: true } : c)),
          },
        },
        task: linked?.card.id ?? null,
      };
    }
    case "decide": {
      const asked = factory.decisions.find((d) => d.id === action.decision);
      // A question only the task's own page holds.
      if (!asked) return { next: factory, task: null };
      const decisions = factory.decisions.filter((d) => d !== asked);
      const next = { ...factory, decisions };
      const card = next.cards.find((c) => c.id === asked.task);
      if (card?.state !== "needsYou" || decisions.some((d) => d.task === card.id)) return { next, task: asked.task };
      // It goes on from the column it waited in; what had not begun begins.
      const at = card.waitsIn === "review" || card.waitsIn === "testing" ? card.waitsIn : "building";
      const answer = asked.options.find((o) => o.id === action.option)?.label ?? action.option;
      return {
        next: withCard(next, card.id, { state: at, waitsIn: null, sinceMs: now(), line: `You answered: ${answer}` }),
        task: card.id,
      };
    }
    case "markSeen":
      return {
        next: {
          ...factory,
          cards: factory.cards.map((c) =>
            c.update && (!action.tasks.length || action.tasks.includes(c.id)) ? { ...c, update: null } : c,
          ),
        },
        task: null,
      };
    case "handToTeam": {
      const card = factory.cards.find((c) => c.id === action.task)!;
      return {
        next: withCard(factory, card.id, {
          mirror: null,
          own: null,
          ticket: card.mirror?.key ?? null,
          state: "planned",
          line: "The Lead is writing its checks.",
        }),
        task: card.id,
      };
    }
    default:
      throw new Error("The sample does not do this");
  }
}

function withNewLimits(factory: FactorySnapshot, limits: Limits): FactorySnapshot {
  const { usage } = factory;
  const meters = {
    cpuCores: { ...usage.cpuCores, limit: limits.cpuCores },
    memoryGb: { ...usage.memoryGb, limit: limits.memoryGb },
    diskGb: { ...usage.diskGb, limit: limits.diskGb },
    spendUsd: { ...usage.spendUsd, limit: limits.spendUsd },
  };
  // More memory lets in what waits for it, as the host does at its next look.
  const room = limits.memoryGb === null || limits.memoryGb > usage.memoryGb.used;
  const queue = usage.queue?.filter((s) => !(room && s.reason === "memory"));
  return { ...factory, limits, usage: { ...usage, ...meters, queue } };
}

/** How long the team takes for what it does after the answer: long enough to be seen on its way. */
const MOMENT = 300;

/** What a change of a scene replaced, for the change that takes it back. */
interface Before {
  overviews: Map<number, TaskOverview[]>;
  sheets: Map<number, { id: string; detail: TaskDetail; card?: TaskCard; decision?: Decision; made: number | null }[]>;
  rules: Map<string, HealthRule[]>;
  answered: Map<string, { proposal: RuleProposal; rule: HealthRule | null }>;
  removed: Map<string, { rule: HealthRule; at: number }>;
  taken: Map<string, { key: string; at: number; work: TicketWork }>;
  /** `known`: the questions, messages and comments there were at the hand-over. */
  handed: Map<number, { card: TaskCard; detail: TaskDetail | undefined; known: ReadonlySet<string> }>;
  grants: Map<string, Grant>;
  /** By the change that says so. */
  dropped: Map<string, { card: TaskCard; asked: Decision[] }>;
}
const befores = new WeakMap<Scene, Before>();

function beforeIn(scene: Scene): Before {
  let before = befores.get(scene);
  if (!before) {
    before = {
      overviews: new Map(),
      sheets: new Map(),
      rules: new Map(),
      answered: new Map(),
      removed: new Map(),
      taken: new Map(),
      handed: new Map(),
      grants: new Map(),
      dropped: new Map(),
    };
    befores.set(scene, before);
  }
  return before;
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => void map.set(key, [...(map.get(key) ?? []), value]);

function taskOf(scene: Scene, id: number): TaskDetail {
  const detail = scene.tasks?.[id];
  if (!detail) throw new Error(`The sample has no task ${id}`);
  return detail;
}

/** Loaded on demand: the stores read this client. */
async function readAgain(what: number | "board" | "setup" | "network") {
  if (what === "setup") {
    const { loadSetup } = await import("../setup/store");
    await loadSetup();
    return;
  }
  if (what === "network") {
    const { readNetwork } = await import("../manage/repositories/model");
    await readNetwork();
  }
  const { loadTask, refreshFactory, useFactory } = await import("../store");
  await refreshFactory();
  if (typeof what === "number" && useFactory.getState().details.has(what)) await loadTask(what);
}

/** Changes the scene a moment later. The window then reads `what` again, a task together with the board. */
function later(scene: Scene, what: number | "board" | "setup" | "network", change: () => void, ms = MOMENT) {
  setTimeout(() => {
    if (currentScene() !== scene) return;
    change();
    readAgain(what).catch(() => undefined);
  }, ms);
}

/** How long each step of making a repository ready is seen. */
const STEP = 600;
/** How long one repository is read. */
const READING = 1500;

/** Makes `id` ready step by step, as the host reports it, until it is stopped. */
function prepare(scene: Scene, id: RepositoryId): void {
  const { repositories, cards }: FactorySnapshot & WithRepositories = scene.factory!;
  const steps = preparation(repositories!.find((r) => r.id === id)!);
  const tasks = cards.filter((c) => waitsIn(c, id)).map((c) => c.id);
  const go = (n: number) =>
    later(
      scene,
      tasks[0] ?? "board",
      () => {
        const next = prepared(scene.factory!, id, steps[n]!);
        if (!next) return;
        scene.factory = next;
        for (const task of tasks) {
          const page = scene.tasks?.[task];
          const card = next.cards.find((c) => c.id === task);
          if (page && card) scene.tasks![task] = { ...page, card };
        }
        if (n + 1 < steps.length) go(n + 1);
      },
      STEP,
    );
  go(0);
}

/** `detail` with the Lead's `text` as the answer to the message `asked`. */
function answered(detail: TaskDetail, asked: string, text: string): TaskDetail {
  const id = `sample-${++posted}`;
  const messages = detail.messages.map((m) =>
    m.id === asked
      ? { ...m, deliveries: m.deliveries.map((d) => ({ ...d, state: "answered" as const, answer: id })) }
      : m,
  );
  const answer = message(id, "Lead", now(), text, { task: detail.card.id, replyTo: asked });
  return { ...detail, messages: [...messages, answer] };
}

/** The person's message in the talk of a task, and who reads it: the Lead unless it names somebody. */
function written(factory: FactorySnapshot, task: number, text: string, over: Partial<Message>): Message {
  const [mention] = mentionsOf(text);
  const named = factory.members.find((m) => m.name === mention || (mention && m.name.startsWith(`${mention}-`)));
  const to = named ?? factory.members.find((m) => m.role === "lead");
  const delivery: Delivery = {
    id: `sample-delivery-${++posted}`,
    to: mention ?? "Lead",
    member: to?.name ?? null,
    state: to?.state === "notAnswering" ? "queued" : "pickedUp",
    atMs: now(),
    reason: null,
    answer: null,
    attempts: 0,
  };
  return message(`sample-${posted}`, "You", now(), text, { task, deliveries: [delivery], ...over });
}

const TONES: Record<OverviewTone, string> = {
  shorter: "Shorter.",
  plainer: "Plainer words.",
  detailed: "More detail.",
};

/** An overview for a task that has none yet: what is to be reached. */
const firstOverview = (detail: TaskDetail): TaskOverview => ({
  lines: [{ mark: "none", text: detail.goal }],
  tone: null,
  reworded: false,
  atMs: now(),
  asked: [],
  pending: false,
  canUndo: false,
});

/** What was asked inside a task, and its overview; `null` for any other change. */
function onTalk(
  scene: Scene,
  factory: FactorySnapshot,
  action: FactoryAction,
): { task: number; message: string | null } | null {
  switch (action.type) {
    case "askInTask": {
      const { task, text, about, proof } = action;
      const detail = taskOf(scene, task);
      const asked = written(factory, task, text, { about, proof });
      scene.tasks![task] = { ...detail, messages: [...detail.messages, asked] };
      const answer = scene.replies?.({ task, text });
      if (answer) later(scene, task, () => void (scene.tasks![task] = answered(taskOf(scene, task), asked.id, answer)));
      return { task, message: asked.id };
    }
    case "overviewAsk": {
      const { task, tone } = action;
      const text = action.text.trim() || (tone && TONES[tone]);
      if (!text) throw new Error("Say how it should read, or choose a tone");
      const detail = taskOf(scene, task);
      const was = detail.overview ?? firstOverview(detail);
      const asked = written(factory, task, text, {
        about: { label: "The overview", task, ticket: null, file: null, quote: null, place: "overview", of: null },
      });
      scene.tasks![task] = {
        ...detail,
        messages: [...detail.messages, asked],
        overview: { ...was, asked: [...was.asked, asked.id], pending: true },
      };
      later(scene, task, () => {
        const answer = scene.replies?.({ task, text });
        const said = "Reworded. The facts are the same, and the old wording is one click away.";
        const next = answered(taskOf(scene, task), asked.id, answer ?? said);
        const { lines, asked: all } = next.overview!;
        push(beforeIn(scene).overviews, task, { ...was, pending: false });
        // What waits for the person or failed is never left out.
        const short = lines.filter((l, i) => i === 0 || l.mark === "you" || l.mark === "failed");
        scene.tasks![task] = {
          ...next,
          overview: {
            lines: tone === "shorter" ? short : lines,
            tone,
            reworded: true,
            atMs: now(),
            asked: all,
            pending: false,
            canUndo: true,
          },
        };
      });
      return { task, message: asked.id };
    }
    case "overviewWrite":
    case "overviewUndo":
    case "overviewFirst": {
      const { task } = action;
      const detail = taskOf(scene, task);
      const { overviews } = beforeIn(scene);
      const is = detail.overview ?? firstOverview(detail);
      const kept = overviews.get(task) ?? [];
      const of = { asked: is.asked, pending: false, atMs: now() };
      let overview: TaskOverview;
      if (action.type === "overviewWrite") {
        push(overviews, task, is);
        overview = { ...is, ...of, lines: action.lines, canUndo: true };
      } else {
        const back = action.type === "overviewUndo" ? kept.at(-1) : kept[0];
        if (!back) throw new Error("There is no earlier wording");
        if (action.type === "overviewUndo") overviews.set(task, kept.slice(0, -1));
        else push(overviews, task, is);
        overview = { ...back, ...of, canUndo: action.type === "overviewFirst" || kept.length > 1 };
      }
      scene.tasks![task] = { ...detail, overview };
      return { task, message: null };
    }
    default:
      return null;
  }
}

/** What the person posts at once in Jira or on the pull request; `null` for any other change. */
function onPost(scene: Scene, action: FactoryAction): { task: number; made: string } | null {
  if (action.type !== "commentPostNow") return null;
  const { task, source, text, replyTo } = action;
  if (source === "jira" && scene.jiraDown) throw new Error(scene.jiraDown);
  const detail = taskOf(scene, task);
  const comments = detail.comments ?? [];
  const id = `posted-${++posted}`;
  const reply: TaskCommentReply = { id, author: "You", role: null, atMs: now(), text, own: true };
  // What waited to be posted there gives way to the person's own words.
  const withReply = (c: TaskComment): TaskComment => ({
    ...c,
    draft: null,
    state: c.state === "new" || c.state === "replyWaits" ? "answered" : c.state,
    replies: [...c.replies, reply],
  });
  const next = comments.some((c) => c.id === replyTo)
    ? comments.map((c) => (c.id === replyTo ? withReply(c) : c))
    : [...comments, comment(id, source, "You", now(), text, { own: true, state: "posted" })];
  scene.tasks![task] = { ...detail, comments: next };
  if (source === "jira") inTicket(scene, task, (d) => [...d.comments, writtenInJira(d, id, text)]);
  return { task, made: id };
}

/** Changes the comments Jira has on the ticket of a card the team does not have; its page shows those. */
function inTicket(scene: Scene, task: number, change: (of: JiraDossier) => JiraComment[]): void {
  const key = scene.factory?.cards.find((c) => c.id === task)?.mirror?.key;
  const dossier = key ? scene.tickets?.[key] : null;
  if (key && dossier) scene.tickets![key] = { ...dossier, comments: change(dossier) };
}

/** A comment of the person's, as Jira gives it back. */
function writtenInJira({ me, issue }: JiraDossier, id: string, markdown: string): JiraComment {
  const written = new Date(now()).toISOString();
  return {
    id,
    author: { name: me, displayName: "Dana", email: null },
    created: written,
    updated: written,
    markdown,
    mentions: [],
    url: `${issue.url}#comment`,
  };
}

/** Undo of `commentPostNow` names what was made, which may stand under another comment. */
function namingReply(scene: Scene, action: FactoryAction): FactoryAction {
  if (action.type !== "commentDelete" || action.reply !== null) return action;
  const comments = scene.tasks?.[action.task]?.comments ?? [];
  if (comments.some((c) => c.id === action.comment)) return action;
  const under = comments.find((c) => c.replies.some((r) => r.id === action.comment));
  return under ? { ...action, comment: under.id, reply: action.comment } : action;
}

const notMeasured = { hits: 0, of: 0, ms: null };

/** What the person says about a rule or a proposal of one; `null` for any other change. */
function onRule(scene: Scene, health: Health, action: FactoryAction): { health: Health; made: string | null } | null {
  const before = beforeIn(scene);
  const proposals = health.proposals ?? [];
  const ruleOf = (id: string | null) => {
    const rule = health.rules.find((r) => r.id === id);
    if (!rule) throw new Error("The rule is gone");
    return rule;
  };
  const put = (rule: HealthRule) => health.rules.map((r) => (r.id === rule.id ? rule : r));
  const reworded = (rule: HealthRule, text: string): HealthRule => {
    push(before.rules, rule.id, rule);
    const was = { text: rule.text ?? rule.title, atMs: rule.rewordedMs ?? rule.atMs, by: rule.by };
    return { ...rule, text, ranUnder: 0, rewordedMs: now(), earlier: [...(rule.earlier ?? []), was].slice(-10) };
  };
  switch (action.type) {
    case "rewordRule": {
      const rule = reworded(ruleOf(action.rule), action.text);
      return { health: { ...health, rules: put(rule) }, made: rule.id };
    }
    case "undoWording": {
      const rule = ruleOf(action.rule);
      const kept = before.rules.get(rule.id) ?? [];
      const last = rule.earlier?.at(-1);
      if (!last) throw new Error("There is no earlier wording");
      before.rules.set(rule.id, kept.slice(0, -1));
      const back = kept.at(-1) ?? { ...rule, text: last.text, rewordedMs: null, earlier: rule.earlier!.slice(0, -1) };
      return { health: { ...health, rules: put(back) }, made: rule.id };
    }
    case "proposeRule": {
      const { rule, name, group, text, message: from } = action;
      const proposal: RuleProposal = {
        id: `proposal-${++posted}`,
        kind: rule === null ? "newRule" : "newWording",
        rule,
        name,
        group,
        text,
        before: rule === null ? null : (ruleOf(rule).text ?? ruleOf(rule).title),
        message: from,
        said: scene.factory?.leadTalk.find((m) => m.id === from)?.text ?? null,
        atMs: now(),
      };
      const others = proposals.filter((p) => rule === null || p.rule !== rule);
      return { health: { ...health, proposals: [...others, proposal] }, made: proposal.id };
    }
    case "answerRule": {
      const proposal = proposals.find((p) => p.id === action.proposal);
      if (!proposal) throw new Error("The proposal was answered already");
      const rest = proposals.filter((p) => p !== proposal);
      const was = proposal.rule === null ? null : ruleOf(proposal.rule);
      before.answered.set(proposal.id, { proposal, rule: was });
      if (!action.accept) return { health: { ...health, proposals: rest }, made: null };
      const rule: HealthRule = was
        ? reworded(was, proposal.text)
        : {
            // It keeps its id, so that its row goes from the one list to the other.
            id: proposal.id,
            source: "lesson",
            about: null,
            title: proposal.text,
            by: "You",
            atMs: now(),
            tasks: [],
            before: notMeasured,
            since: notMeasured,
            name: proposal.name,
            group: proposal.group,
            text: proposal.text,
            suggestedBy: proposal.message === null ? "Lead" : null,
            ranUnder: 0,
            rewordedMs: null,
            earlier: [],
          };
      const rules = was ? put(rule) : [rule, ...health.rules];
      return { health: { ...health, proposals: rest, rules }, made: rule.id };
    }
    case "reopenRule": {
      const kept = before.answered.get(action.proposal);
      if (!kept) throw new Error("The proposal is gone");
      const { proposal, rule } = kept;
      before.answered.delete(proposal.id);
      const rules = rule ? put(rule) : health.rules.filter((r) => r.id !== proposal.id);
      const all = [...proposals, proposal].sort((a, b) => a.atMs - b.atMs);
      return { health: { ...health, rules, proposals: all }, made: null };
    }
    // A rule that was a proposal here; `applyHealth` knows the ones the scenes begin with.
    case "forgetLesson": {
      const at = health.rules.findIndex((r) => r.id === action.lesson);
      if (at < 0 || !before.answered.has(action.lesson)) return null;
      before.removed.set(action.lesson, { rule: health.rules[at]!, at });
      return { health: { ...health, rules: health.rules.filter((_, i) => i !== at) }, made: null };
    }
    case "putBack": {
      const was = before.removed.get(action.rule);
      if (!was) return null;
      before.removed.delete(action.rule);
      const rules = [...health.rules];
      rules.splice(was.at, 0, was.rule);
      return { health: { ...health, rules }, made: action.rule };
    }
    default:
      return null;
  }
}

/** Access that is taken back, or given back as it was; `null` for any other change. */
function onAccess(
  scene: Scene,
  factory: FactorySnapshot,
  action: FactoryAction,
): { next: FactorySnapshot; task: number } | null {
  if (action.type !== "revokeAccess" && action.type !== "giveBackAccess") return null;
  const { grants } = beforeIn(scene);
  const details = Object.values(scene.tasks ?? {});
  const was = [...factory.grants, ...details.flatMap((d) => d.grants)].find((g) => g.id === action.grant);
  if (!was) throw new Error("The access is gone");
  const before = grants.get(was.id);
  const again: Grant = before ?? { ...was, state: "active", endedMs: null };
  if (action.type === "revokeAccess") grants.set(was.id, was);
  const grant: Grant = action.type === "revokeAccess" ? { ...was, state: "revoked", endedMs: now() } : again;
  const put = (list: Grant[]) => list.map((g) => (g.id === grant.id ? grant : g));
  for (const d of details) scene.tasks![d.card.id] = { ...d, grants: put(d.grants) };
  return { next: { ...factory, grants: put(factory.grants) }, task: grant.task };
}

/** Keeps the work a change linked, before the change is undone. */
function keepTaken(scene: Scene, factory: FactorySnapshot, change: string) {
  for (const { key, work } of factory.tickets ?? [])
    work?.forEach((w, at) => {
      if (w.change === change) beforeIn(scene).taken.set(w.id, { key, at, work: w });
    });
}

/** The change linked the ticket itself, not work on it. */
const takesTicket = ({ changes }: TaskDetail, id: string): boolean =>
  changes.some((c) => c.id === id && /^Linked [A-Z]+-\d+(?!\d| to )/.test(c.what));

/** The change linked this work to the ticket of the page. */
const isLinkOf = (factory: FactorySnapshot, page: TaskDetail, work: string, change: string): boolean =>
  !!factory.tickets?.find((n) => n.key === page.ticket?.key)?.work?.some((w) => w.id === work && w.change === change);

/** The ticket's work with what was taken off it, in its place. */
function withWorkBack(scene: Scene, factory: FactorySnapshot, id: string): FactorySnapshot {
  const { taken } = beforeIn(scene);
  const was = taken.get(id);
  if (!was) throw new Error("This work was not taken off its ticket");
  taken.delete(id);
  const work = [...(factory.tickets?.find((t) => t.key === was.key)?.work ?? [])];
  work.splice(was.at, 0, was.work);
  return withNotes(factory, was.key, { work });
}

const SHEET_ACTIONS = [
  "commitInclude",
  "commitLeaveOut",
  "commitDiscard",
  "commitMoveToTask",
  "commitMessage",
  "commitNotSecret",
  "commitUndo",
] as const satisfies readonly FactoryAction["type"][];
type OnSheet = Extract<FactoryAction, { type: (typeof SHEET_ACTIONS)[number] }>;
type Decide = Extract<FactoryAction, { type: "decide" }>;
const isOnSheet = (action: FactoryAction): action is OnSheet => SHEET_ACTIONS.some((type) => type === action.type);

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The sheet after `action`; `task` is the number of a task that is made of its files. */
function sheetAfter(sheet: CommitSheet, action: Exclude<OnSheet, { type: "commitUndo" }>, task: number): CommitSheet {
  if (sheet.pushed && action.type !== "commitInclude") throw new Error("These commits are on the pull request already");
  if (action.type === "commitMessage") {
    const [subject = "", ...body] = action.message.trim().split("\n");
    const said = { subject, body: body.join("\n").trim() || null };
    return { ...sheet, commits: sheet.commits.map((c) => (c.commit === action.commit ? { ...c, ...said } : c)) };
  }
  const paths = action.type === "commitNotSecret" ? [action.path] : action.paths;
  const change = (to: (f: LeftFile) => Partial<LeftFile>) =>
    sheet.left.map((f) => (paths.includes(f.file.path) ? { ...f, ...to(f) } : f));
  const staying = sheet.adding.filter((path) => !paths.includes(path));
  switch (action.type) {
    case "commitInclude":
      if (sheet.left.some((f) => paths.includes(f.file.path) && f.secrets.length)) throw new Error("It holds a secret");
      return { ...sheet, left: change(() => ({ decision: "included" })), adding: [...staying, ...paths] };
    case "commitNotSecret": {
      const left = change((f) => {
        const secrets = f.secrets.filter((s) => !action.prints.includes(s.print));
        return { secrets, decision: secrets.length ? f.decision : "included" };
      });
      const goesIn = left.some((f) => f.file.path === action.path && !f.secrets.length);
      return { ...sheet, left, adding: goesIn ? [...staying, action.path] : staying };
    }
    case "commitDiscard":
      if (sheet.left.some((f) => paths.includes(f.file.path) && !f.canDiscard))
        throw new Error("You changed it by hand, so it stays");
      return { ...sheet, left: change(() => ({ decision: "discarded" })), adding: staying };
    case "commitMoveToTask":
      return { ...sheet, left: change(() => ({ decision: "moved", movedTo: task })), adding: staying };
    case "commitLeaveOut": {
      const out = sheet.commits.flatMap((c) => c.files).filter((f) => paths.includes(f.path));
      const commits = sheet.commits
        .map((c) => ({ ...c, files: c.files.filter((f) => !paths.includes(f.path)) }))
        .filter((c) => c.files.length);
      const added = out.map((file): LeftFile => ({
        file,
        reason: "notPartOfTask",
        why: "You left it out",
        by: "You",
        secrets: [],
        decision: "leftOut",
        canDiscard: true,
        movedTo: null,
      }));
      return { ...sheet, commits, left: [...added, ...change(() => ({ decision: "leftOut" }))], adding: staying };
    }
  }
}

const isAsked = (sheet: CommitSheet) => (f: LeftFile) =>
  sheet.decision !== null && f.decision === null && f.reason === (sheet.state === "heldBack" ? "secret" : "eitherWay");

/**
 * What the person does with a task's changed files. It settles the question about them, which
 * `given` answers when it was the question they answered.
 */
function onSheet(
  scene: Scene,
  factory: FactorySnapshot,
  action: OnSheet,
  given: Decide | null,
): { next: FactorySnapshot; made: string | null } {
  const { task } = action;
  const detail = taskOf(scene, task);
  const { sheet } = detail;
  if (!sheet) throw new Error("Nothing was sorted for this task yet");
  const { sheets } = beforeIn(scene);
  const kept = sheets.get(task) ?? [];
  if (action.type === "commitUndo") {
    const last = kept.at(-1);
    if (last?.id !== action.undo) throw new Error("This can't be undone any more");
    sheets.set(task, kept.slice(0, -1));
    const messages = detail.messages.filter((m) => m.id !== `answer-${last.decision?.id}`);
    scene.tasks![task] = { ...detail, messages, sheet: last.detail.sheet, decisions: last.detail.decisions };
    const cards = factory.cards.filter((c) => c.id !== last.made).map((c) => (c.id === task && last.card) || c);
    const others = factory.decisions.filter((d) => d.id !== last.decision?.id);
    return { next: { ...factory, cards, decisions: last.decision ? [...others, last.decision] : others }, made: null };
  }
  const ids = [...factory.cards, ...factory.setAside].map((c) => c.id);
  const number = action.type === "commitMoveToTask" ? Math.max(0, ...ids) + 1 : null;
  const id = `move-${++posted}`;
  const asked = factory.decisions.find((d) => d.id === sheet.decision);
  const after = sheetAfter(sheet, action, number ?? 0);
  push(sheets, task, {
    id,
    detail,
    card: factory.cards.find((c) => c.id === task),
    decision: asked,
    made: number,
  });
  // One question at a time: it is settled once none of the files it is about is open.
  const settled = sheet.left.some(isAsked(sheet)) && !after.left.some(isAsked(sheet));
  scene.tasks![task] = {
    ...detail,
    sheet: { ...after, undo: id, atMs: now(), ...(settled && { decision: null, state: "ready" as const }) },
  };
  let next = factory;
  if (action.type === "commitMoveToTask") {
    const [file] = sheet.left.filter((f) => action.paths.includes(f.file.path));
    const name = nameIn(action.paths[0] ?? "");
    const title = file?.reason === "onlySpaces" ? `Reformat ${name}` : `Change ${name}`;
    const made = card(number!, { title, order: factory.cards.length, checksTotal: 1, sinceMs: now() });
    next = { ...factory, cards: [...factory.cards, made] };
  }
  if (settled && asked) {
    const option = {
      commitInclude: "include",
      commitLeaveOut: "leaveOut",
      commitDiscard: "leaveOut",
      commitMoveToTask: "move",
      commitNotSecret: "notSecret",
      commitMessage: "",
    }[action.type];
    const answer: Decide = given ?? {
      type: "decide",
      decision: asked.id,
      revision: asked.revision,
      option,
      note: null,
    };
    keepAnswer(scene.tasks, factory, answer);
    next = changed(next, answer).next;
  }
  return { next, made: number === null ? null : String(number) };
}

/** An answer to the Committer's question moves the files it is about; `null` when it is another question. */
function onSheetAnswer(scene: Scene, factory: FactorySnapshot, { decision: id, option }: Decide): OnSheet | null {
  const detail = Object.values(scene.tasks ?? {}).find((d) => d.sheet && d.sheet.decision === id);
  const sheet = detail?.sheet;
  if (!sheet || !factory.decisions.some((d) => d.id === id)) return null;
  const task = detail.card.id;
  const files = sheet.left.filter(isAsked(sheet));
  const paths = files.map((f) => f.file.path);
  const [first] = files;
  if (!first) return null;
  switch (option) {
    case "include":
      return { type: "commitInclude", task, paths };
    case "leaveOut":
      return { type: "commitLeaveOut", task, paths };
    case "move":
      return { type: "commitMoveToTask", task, paths };
    // The value is out of the file, by the person's word or by the Builder's hand.
    case "moveKey":
    case "notSecret":
      return { type: "commitNotSecret", task, path: first.file.path, prints: first.secrets.map((s) => s.print) };
    default:
      return null;
  }
}

const withFound = (setup: Setup, id: string, change: (t: FoundTask) => Partial<FoundTask>): Setup => ({
  ...setup,
  found: setup.found.map((t) => (t.id === id ? { ...t, ...change(t) } : t)),
});

/** The setup after one correction of the person's. */
function edited(setup: Setup, edit: SetupEdit): Setup {
  const { facts } = setup;
  switch (edit.type) {
    case "accept":
      return withFound(setup, edit.task, () => ({ accepted: edit.accepted }));
    case "editTask": {
      const { title, size, priority } = edit;
      return withFound(setup, edit.task, () => ({ title, size, priority }));
    }
    case "whose":
      return withFound(setup, edit.task, () => ({ whose: edit.whose }));
    case "first":
      return {
        ...setup,
        found: setup.found.map((t, i) => ({ ...t, order: t.id === edit.task ? 0 : (t.order ?? i) + 1 })),
      };
    case "same": {
      const other = setup.found.find((t) => t.id === edit.other);
      if (!other) throw new Error("The other task is gone");
      const both = withFound(setup, edit.task, (t) => ({
        sources: [...t.sources, ...other.sources],
        commits: [...t.commits, ...other.commits],
        evidence: [...(t.evidence ?? []), ...(other.evidence ?? [])],
      }));
      return { ...both, found: both.found.filter((t) => t.id !== other.id) };
    }
    case "notPart":
      return withFound(setup, edit.task, (t) => ({ evidence: t.evidence?.filter((e) => e.id !== edit.evidence) }));
    case "add": {
      const added: FoundTask = {
        id: `added-${++posted}`,
        title: edit.title,
        size: "medium",
        priority: "normal",
        state: "toDo",
        origin: "Added by you",
        who: "You",
        sources: [],
        commits: [],
        checks: [],
        partial: false,
        accepted: true,
        whose: "team",
        column: "planned",
      };
      return { ...setup, found: [...setup.found, added] };
    }
    case "command": {
      if (!facts) throw new Error("Nothing was read yet");
      const command: TriedCommand = {
        command: edit.line,
        from: null,
        state: "notTried",
        ms: null,
        passed: null,
        total: null,
        failing: [],
        missing: null,
        note: null,
      };
      return { ...setup, facts: { ...facts, [edit.which]: command } };
    }
    case "follow": {
      if (!facts) throw new Error("Nothing was read yet");
      const others = facts.follows.filter((f) => f.path !== edit.path);
      const file = facts.follows.find((f) => f.path === edit.path);
      const again = file ?? { path: edit.path, lines: null, items: null, skill: false };
      return { ...setup, facts: { ...facts, follows: edit.on ? [...others, again] : others } };
    }
    case "answerQuestion": {
      const talk = (setup.talk ?? []).map((l) => (l.id === edit.line ? { ...l, answered: true } : l));
      return { ...setup, talk: [...talk, spoken("You", edit.text)] };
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

const spoken = (who: string, text: string, over: Partial<SetupLine> = {}): SetupLine => ({
  id: `line-${++posted}`,
  who,
  text,
  atMs: now(),
  options: [],
  question: null,
  answered: false,
  pending: false,
  ...over,
});

/** The setup of the scene that answers, to change it. */
function openSetup(): { scene: Scene; setup: Setup; put: (next: Partial<Setup>) => Setup } {
  const scene = currentScene();
  if (!scene?.setup) throw new Error("The sample has no setup");
  const put = (next: Partial<Setup>) => {
    const { setup } = scene;
    if (!setup) throw new Error("The sample has no setup");
    return (scene.setup = { ...setup, ...next, revision: setup.revision + 1 });
  };
  return { scene, setup: scene.setup, put };
}

/** The scene that answers, when it has a design book; with or without a factory. */
async function withBook(): Promise<Scene & { design: DesignBook }> {
  const scene = currentScene();
  // The same object: what is written to it is what the scene has.
  return scene?.design ? (scene as Scene & { design: DesignBook }) : missing("design book");
}

/** Answers from the scene as it is; `sampleClient` asks the scene's own answers first. */
const own: FactoryClient = {
  snapshot: async () => currentScene()?.factory ?? null,
  task: async (id) => {
    const { factory, tasks, beside } = currentScene() ?? {};
    const card = factory?.cards.find((c) => c.id === id);
    if (tasks && !tasks[id] && beside?.[id] && card)
      tasks[id] = { ...beside[id](), card, decisions: factory!.decisions.filter((d) => d.task === id) };
    return tasks?.[id] ?? missing(`task ${id}`);
  },
  taskTrace: async (id) => currentScene()?.texts?.[`${id}:trace`] ?? missing(`trace of ${id}`),
  standup: async (range, day) => standupOf(currentScene()?.standups, range, day) ?? missing("standup"),
  readComments: async () => ({ jira: null, pullRequest: null }),
  act: async (action): Promise<FactoryReceipt> => {
    const scene = currentScene();
    const factory = scene?.factory;
    if (!factory) return missing("factory");
    if (onQuick(scene, action))
      return {
        revision: scene.factory!.revision,
        task: action.type === "decide" ? (factory.decisions.find((d) => d.id === action.decision)?.task ?? null) : null,
        made: null,
        message: null,
        next: null,
        repeated: false,
      };
    const revision = factory.revision + 1;
    let task: number | null = null;
    let made: string | null = null;
    let next = { ...factory, revision };
    const commented = onPost(scene, action) ?? onComment(scene.tasks, namingReply(scene, action));
    if (commented) {
      if (action.type === "commentDelete")
        inTicket(scene, commented.task, (d) => d.comments.filter((c) => c.id !== action.comment));
      const after = scene.tasks?.[commented.task];
      // The card of a review counts the threads of its pull request.
      if (after?.review) {
        const kept = followed(after);
        scene.tasks![commented.task] = kept;
        next = withCard(next, commented.task, kept.card);
      }
      scene.factory = next;
      return { revision, ...commented, message: null, next: null, repeated: false };
    }
    const briefed = onBrief(scene, next, action);
    if (briefed) {
      scene.factory = briefed.next;
      if (briefed.after) later(scene, briefed.task, briefed.after);
      return { revision, task: briefed.task, message: null, made: null, next: null, repeated: false };
    }
    const answer = action.type === "decide" ? action : null;
    const move = isOnSheet(action) ? action : answer && onSheetAnswer(scene, factory, answer);
    if (answer && !move) keepAnswer(scene.tasks, factory, answer);
    if (action.type === "undoChange") keepTaken(scene, factory, action.change);
    const shown = healthOf(scene);
    const healed = shown && (onRule(scene, shown, action) ?? applyHealth(shown, action));
    const talked = onTalk(scene, factory, action);
    const access = onAccess(scene, next, action);
    const located = onRepositories(next, action);
    const knowing = onNetwork(scene, next, action);
    let said: string | null = null;
    const open = "task" in action && typeof action.task === "number" ? scene.tasks?.[action.task] : undefined;
    const review = open && reviewed(open, action);
    if (move) {
      ({ next, made } = onSheet(scene, next, move, answer));
      ({ task } = move);
    } else if (talked) ({ task, message: said } = talked);
    else if (access) ({ next, task } = access);
    else if (located) {
      ({ next, task, made } = located);
      joinAdded(scene, next);
    } else if (knowing) next = knowing;
    else if (action.type === "putBackWork") {
      next = withWorkBack(scene, next, action.work);
      ({ task } = action);
    } else if (review) {
      task = review.card.id;
      scene.tasks![task] = review;
      next = withCard(next, task, review.card);
    } else if (action.type === "post" || action.type === "askLead") {
      const ask = action.type === "askLead" ? action : null;
      const post = action.type === "post" ? action : null;
      const to = factory.members.find((m) => m.role === "lead");
      const message: Message = {
        id: `sample-${++posted}`,
        task: post?.task ?? null,
        kind: "text",
        author: "You",
        text: action.text,
        atMs: now(),
        editedMs: null,
        earlier: [],
        replyTo: post?.replyTo ?? null,
        round: null,
        candidate: null,
        deliveries:
          ask && to?.state === "notAnswering"
            ? [
                {
                  id: `sample-delivery-${posted}`,
                  to: to.name,
                  member: to.name,
                  state: "queued",
                  atMs: now(),
                  reason: null,
                  answer: null,
                  attempts: 0,
                },
              ]
            : [],
        proof: action.proof,
        grant: null,
        decision: null,
        change: null,
        links: [],
        pin: post?.pin ?? null,
        trail: null,
        about: ask?.about ?? null,
      };
      ({ task } = message);
      const detail = task === null ? undefined : scene.tasks?.[task];
      if (task === null) next = { ...next, leadTalk: [...next.leadTalk, message] };
      else if (detail) scene.tasks![task] = { ...detail, messages: [...detail.messages, message] };
    } else if (action.type === "resolvePin") {
      const detail = Object.values(scene.tasks ?? {}).find((d) => d.messages.some((m) => m.id === action.message));
      if (!detail) return missing("comment");
      task = detail.card.id;
      const messages = detail.messages.map((m) =>
        m.id === action.message && m.pin ? { ...m, pin: { ...m.pin, state: "resolved" as const } } : m,
      );
      scene.tasks![task] = { ...detail, messages };
    } else if (action.type === "runChecks") {
      const detail = scene.tasks?.[action.task];
      if (!detail) return missing(`task ${action.task}`);
      const again = (id: string) => action.checks.length === 0 || action.checks.includes(id);
      task = action.task;
      scene.tasks![task] = {
        ...detail,
        checks: detail.checks.map((c) =>
          again(c.id)
            ? { ...c, state: "notRun", note: null, expected: null, cause: null, by: null, atMs: null, proof: [] }
            : c,
        ),
      };
    } else if (action.type === "askAgain" || action.type === "stopAnswer") {
      const { message: id } = action;
      const change: Partial<Delivery> =
        action.type === "stopAnswer"
          ? { state: "blocked", reason: "You stopped it.", atMs: now() }
          : { state: "pickedUp", reason: null, atMs: now() };
      const settled = (messages: Message[]) =>
        messages.map((m) => (m.id === id ? { ...m, deliveries: m.deliveries.map((d) => ({ ...d, ...change })) } : m));
      const of = Object.values(scene.tasks ?? {}).find((d) => d.messages.some((m) => m.id === id));
      said = id;
      if (of) scene.tasks![(task = of.card.id)] = { ...of, messages: settled(of.messages) };
      else next = { ...next, leadTalk: settled(next.leadTalk) };
    } else if (action.type === "pause")
      next = { ...next, members: pausedTeam(next.members), paused: true, pausedReason: action.reason };
    else if (action.type === "resume") {
      const members = next.members.map((m) =>
        m.state === "paused" && m.role !== "lead" ? { ...m, state: m.task === null ? "idle" : "working" } : m,
      ) as typeof next.members;
      next = { ...next, members, paused: false, pausedReason: null };
    } else if (action.type === "setModel")
      next = {
        ...next,
        members: next.members.map((m) =>
          m.name === action.member
            ? {
                ...m,
                model: action.model,
                ...(m.state === "notAnswering" && { state: "idle" as const, activity: null, sinceMs: null }),
              }
            : m,
        ),
      };
    else if (action.type === "dismissRecap") next = { ...next, recap: null };
    else if (action.type === "dismissResumed") next = { ...next, resumed: null };
    else if (action.type === "setLimits") next = withNewLimits(next, action.limits);
    else if (action.type === "setTaskServers") {
      task = action.task;
      const detail = scene.tasks?.[task];
      if (detail?.usage)
        scene.tasks![task] = { ...detail, usage: { ...detail.usage, serversOff: [...action.off].sort() } };
    } else if (action.type.startsWith("design") && scene.design) {
      const applied = applyDesign(scene.design, action);
      scene.design = applied.book;
      next = {
        ...next,
        designsWaiting: applied.book.pages.filter((p) => isToChoose(p) && p.choice?.mix == null).length,
      };
      made = applied.made;
      if (action.type === "designMakeTask") task = SAMPLE_TASK;
    } else if (action.type === "answerProposal" && ofLookBack(scene, action.proposal)) {
      scene.retros = scene.retros!.map((r) => ({
        ...r,
        proposals: r.proposals.map((p) => (p.id === action.proposal ? { ...p, approved: action.approve } : p)),
      }));
      next = { ...next, healthWaiting: waitingIn(scene) };
    } else if (reopened(action) !== null) {
      scene.retros = scene.retros?.map((r) => ({
        ...r,
        proposals: r.proposals.map((p) => (p.id === reopened(action) ? { ...p, approved: null, effect: null } : p)),
      }));
      next = { ...next, healthWaiting: waitingIn(scene) };
    } else if (healed) {
      scene.health = healed.health;
      made = healed.made;
      next = {
        ...withMembers(next, shown, healed.health),
        healthWaiting: waitingIn(scene),
        ...(next.rulesInEffect !== undefined && { rulesInEffect: healed.health.rules.length }),
      };
    } else if (!action.type.startsWith("standup")) {
      ({ next, task } = onTicket(scene, next, action) ?? changed(next, action));
      const detail = task === null ? undefined : scene.tasks?.[task];
      if (detail && (action.type === "restart" || action.type === "assign"))
        scene.tasks![detail.card.id] = { ...detail, silence: null };
      else if (detail?.conflict && action.type === "takeMerge") {
        const id = detail.card.id;
        scene.tasks![id] = { ...detail, conflict: { ...detail.conflict, withPerson: true } };
        next = { ...next, decisions: withMergeTaken(next, detail) };
        next = withCard(next, id, { state: "needsYou" });
      } else if (detail?.conflict && action.type === "decide") {
        // Whoever merges, the Builder has the task next.
        const { card, conflict } = detail;
        next = withCard(next, card.id, { state: "building" });
        scene.tasks![card.id] = {
          ...detail,
          card: { ...card, state: "building" },
          conflict: { ...conflict, withPerson: false },
        };
      }
    }
    // The task's own page reads the same card, and its questions as the project has them.
    const page = task === null ? undefined : scene.tasks?.[task];
    const fresh = [...next.cards, ...next.setAside].find((c) => c.id === task);
    if (page && fresh)
      scene.tasks![page.card.id] = {
        ...page,
        ...(action.type === "undoChange" && {
          ...(takesTicket(page, action.change) && { ticket: null }),
          changes: page.changes.map((c) => (c.id === action.change ? { ...c, undone: true } : c)),
        }),
        // The host writes a record of its own for it; here the old one stands again.
        ...(action.type === "putBackWork" && {
          changes: page.changes.map((c) => (isLinkOf(next, page, action.work, c.id) ? { ...c, undone: false } : c)),
        }),
        card: fresh,
        decisions: page.decisions.map((d) => next.decisions.find((o) => o.id === d.id) ?? d),
      };
    if (scene.standups) scene.standups = applyStandup(scene.standups, action);
    scene.factory = next;
    if (action.type === "addTask" && task !== null && next.cards.some((c) => c.id === task && c.quick)) {
      const id = task;
      later(scene, id, () => buildQuick(scene, id, "Reading what is there"));
    }
    const asked = action as unknown as RepositoryAction;
    if (asked.type === "approveWork") prepare(scene, asked.repository);
    if (knowing && startsReading(action)) read(scene);
    return { revision, task, message: said, made, next: null, repeated: false };
  },
  setupStart: async () => currentScene()?.setup ?? missing("setup"),
  setup: async () => currentScene()?.setup ?? null,
  setupEdit: async (_revision, edit) => {
    const { setup, put } = openSetup();
    const next = edited(setup, edit);
    return next === setup ? setup : put(next);
  },
  setupCancel: async () => {},
  setupLook: async () => {
    const { setup } = currentScene() ?? {};
    return {
      stacks: [],
      branches: 0,
      trackers: [],
      trackersSignedIn: false,
      agent: "Claude Code",
      agentInstalled: true,
      agentInstall: null,
      git: setup?.facts?.git ?? "ready",
      firstCommitFiles: 0,
      leftOut: [],
      host: null,
      canOpenPullRequests: false,
    };
  },
  setupForget: async () => {
    const scene = currentScene();
    if (scene) scene.setup = null;
  },
  setupTry: async (which) => {
    const { scene, setup, put } = openSetup();
    if (!setup.facts) return missing("facts of the project");
    const tried = (change: Partial<TriedCommand>) => {
      const facts = scene.setup?.facts;
      if (facts) put({ facts: { ...facts, ...Object.fromEntries(which.map((w) => [w, { ...facts[w], ...change }])) } });
    };
    tried({ state: "trying", ms: null, passed: null, total: null, failing: [], missing: null, note: null });
    later(scene, "setup", () => tried({ state: "passed", ms: MOMENT }));
  },
  setupAsk: async (text) => {
    const { scene, setup, put } = openSetup();
    put({ talk: [...(setup.talk ?? []), spoken("You", text)] });
    const answer = scene.replies?.({ task: null, text });
    if (answer) later(scene, "setup", () => put({ talk: [...(scene.setup?.talk ?? []), spoken("Lead", answer)] }));
  },
  setupFirstCommit: async () => [],
  setupRepository: async () => {
    const { setup, put } = openSetup();
    if (setup.facts) put({ facts: { ...setup.facts, git: "ready" } });
  },
  activate: async () => {
    const scene = currentScene();
    // It stays to be read, with what the team started from.
    if (scene?.setup) scene.setup = { ...scene.setup, acceptedMs: now() };
  },
  undoStartPreview: async () => {
    const possible = currentScene()?.factory?.startCanBeUndone ?? false;
    return {
      possible,
      whyNot: possible ? null : "Work was finished since the start.",
      removes: possible ? [{ kind: "record", text: "The factory's record", meta: null }] : [],
      stays: [],
      keptFiles: [],
    };
  },
  undoStart: async () => {
    const scene = currentScene();
    if (!scene?.factory?.startCanBeUndone) return missing("start that can be undone");
    scene.factory = null;
    if (scene.setup) scene.setup = { ...scene.setup, acceptedMs: null };
  },
  // A review of the sample is about the one kind it was read as.
  kinds: async () => (currentScene()?.factory ? [...KINDS] : []),
  branches: async () => BRANCHES,
  hosts: async () => currentScene()?.hosts ?? [],
  projects: async () => currentScene()?.projects ?? [],
  design: async (known) => {
    const scene = currentScene();
    // Without a factory the host looks for the project's files, and says when there are none.
    if (scene?.factory === null && !scene.design) return { stamp: "", book: null };
    const book = scene?.design ?? (await missing("design book"));
    const stamp = stampOf(book);
    return { stamp, book: stamp === known ? null : book };
  },
  // The factory finds nothing without a book, and says so in place of the drawing.
  drawing: async (of) => drawingOf(currentScene()?.design, of),
  drawingVersions: async (spot) => currentScene()?.designVersions?.[spot] ?? [],
  designDifference: async (spot) => {
    const scene = currentScene();
    const found = scene?.designChanges?.[spot];
    if (found) return found;
    const on = scene?.design?.frames.find((f) => spot === f.id || spot.startsWith(`${f.id}/`));
    const state = on?.states.find((s) => spot === `${on.id}/${s.id}`) ?? on?.states[0];
    return {
      from: state?.from ?? null,
      movedOn: state?.movedOn ?? false,
      differences: [],
      css: "",
      tokens: [],
      sources: [],
    };
  },
  designApprove: async (approve) => approveDesigns(await withBook(), { id: crypto.randomUUID(), approve }),
  designTakeBack: async (approval) => takeBackDesigns(await withBook(), approval),
  designStory: async (group, story) => writeStory(await withBook(), group, story),
  designChoose: async (page, option, note) => {
    const scene = await withBook();
    const { choice } = scene.design.pages.find((p) => p.id === page) ?? {};
    if (!choice?.options.some((o) => o.letter === option)) throw new Error(`There is no design ${option} here`);
    scene.design = applyDesign(scene.design, { type: "designChoose", page, option, note }).book;
    if (scene.factory) scene.factory = { ...scene.factory, revision: scene.factory.revision + 1 };
  },
  capture: async ({ screens }) => {
    const book = currentScene()?.design ?? (await missing("design book"));
    return captureSample(book, screens);
  },
  draw: async (request) => {
    const scene = currentScene();
    if (!scene?.design || !scene.factory) return missing("design book");
    if (request.type === "restore") {
      const { spot } = request;
      const [page, name, id] = spot.split("/");
      const states = scene.design.frames.find((f) => f.id === `${page}/${name}`)?.states;
      const before = states?.find((s) => s.id === id)?.digest;
      const earlier = scene.designVersions?.[spot] ?? [];
      if (before && earlier[0]?.digest !== before) {
        const replaced = { digest: before, atMs: now(), by: "You", note: "" };
        scene.designVersions = { ...scene.designVersions, [spot]: [replaced, ...earlier] };
      }
    }
    const applied = applyDraw(scene.design, request);
    scene.design = applied.book;
    scene.factory = { ...scene.factory, revision: scene.factory.revision + 1 };
    return {
      revision: scene.factory.revision,
      task: null,
      message: null,
      made: applied.made,
      next: null,
      repeated: false,
    };
  },
  // The entries of the sample are its foundations.
  foundations: async () => {
    const scene = currentScene();
    if (!scene?.design) return missing("design book");
    const found = scene.design.entries.filter((e) => ["colour", "type", "spacing"].includes(e.kind)).length;
    scene.design = { ...scene.design, foundationsRead: true };
    return { found, new: 0, changed: 0, gone: 0, own: found, left: 0, withheld: 0 };
  },
  skills: async () => currentScene()?.skills ?? [],
  search: async () => currentScene()?.hits ?? [],
  retros: async () => currentScene()?.retros ?? [],
  models: async () => {
    const scene = currentScene();
    return scene?.models ?? [everyModelOf(scene?.factory?.team ?? scene?.setup?.team ?? [])];
  },
  health: async (edges) => {
    const scene = currentScene();
    return (scene && healthOf(scene)) ?? noHealth(edges);
  },
  retroMake: async () => currentScene()?.retros?.[0] ?? missing("retrospective"),
  proof: async (digest) => ({
    mime: "text/plain",
    text: currentScene()?.texts?.[digest] ?? "",
    base64: null,
    path: digest,
  }),
  flowRun: async (digest) => currentScene()?.flowRuns?.[digest] ?? missing("flow run"),
  candidateDiff: async (task, letter, against) =>
    currentScene()?.texts?.[[task, letter, ...(against ? [against] : [])].join(":")] ??
    (against ? missing(`change from ${against} to ${letter}`) : ""),
  workDiff: async (task) => ({ base: "9e04c1d7", diff: currentScene()?.texts?.[`${task}:work`] ?? "" }),
  sheetDiff: async (task, commit) => currentScene()?.texts?.[`${task}:sheet:${commit ?? "left"}`] ?? "",
  commitPlan: async (paths) => ({
    id: `plan-${++posted}`,
    branch: "main",
    head: "9e04c1d7",
    commits: [
      {
        id: "1",
        subject: paths.length === 1 ? `Change ${nameIn(paths[0]!)}` : `Change ${paths.length} files`,
        body: null,
        files: paths.map((path) => ({ path, from: null, state: "modified", added: 1, removed: 1 })),
      },
    ],
    left: [],
    note: null,
  }),
  commitCreate: async (plan) => ({
    branch: plan.branch,
    commits: plan.commits.map(() => `c0${(++posted).toString(16).padStart(6, "0")}`),
    note: null,
  }),
  commitUndo: async () => {},
  startNow: async (id) => {
    const scene = currentScene();
    const factory = scene?.factory;
    if (!factory?.usage.queue?.some((s) => s.id === id)) return missing(`waiting start ${id}`);
    const usage = { ...factory.usage, queue: factory.usage.queue.filter((s) => s.id !== id) };
    scene!.factory = { ...factory, usage, revision: factory.revision + 1 };
  },
  coverage: async (task, letter) => currentScene()?.coverage?.[`${task}:${letter}`] ?? null,
  readFile: async (path) =>
    (docBackend() as { files?: Map<string, string> }).files?.get(path) ?? missing(`file ${path}`),
  restorePreview: async () => currentScene()?.restore ?? missing("version"),
  leaveOutSource: async (source, out) => {
    const scene = currentScene();
    const factory = scene?.factory;
    if (!factory) return missing("factory");
    // Reading it again is the next step; here it has been read before.
    const back = (s: Source): Source => ({ ...leftOut(s, false), state: "done", lastMs: now() });
    const sources = factory.sources.map((s) => (s.id !== source ? s : out ? leftOut(s, true) : back(s)));
    scene.factory = { ...factory, sources, revision: factory.revision + 1 };
  },
  refreshSources: async (source) => {
    const scene = currentScene();
    const factory = scene?.factory;
    if (!factory) return missing("factory");
    const { outside } = factory;
    // A scene that shows Jira out of reach stays so, unless its `jiraDown` was taken back.
    const problem = scene.jiraDown === undefined ? (outside?.problem ?? null) : scene.jiraDown;
    const isRead = ({ id, state }: Source) =>
      (source === null || id === source) &&
      (state === "done" || state === "failed") &&
      !(id === "jira" && problem !== null);
    const sources = factory.sources.map((s): Source => (isRead(s) ? { ...s, state: "done", lastMs: now() } : s));
    const reads = source === null && !!outside;
    scene.factory = { ...factory, sources, ...(reads && { outside: { ...outside, reading: true } }) };
    if (!reads) return;
    later(scene, "board", () => {
      const at = scene.factory;
      if (!at?.outside) return;
      const lastMs = problem === null ? now() : at.outside.lastMs;
      scene.factory = { ...at, outside: { reading: false, lastMs, problem } };
    });
  },
  cleanupPreview: async () => currentScene()?.cleanup ?? missing("cleaning"),
  editDiff: async (edit) => currentScene()?.texts?.[edit] ?? "",
  keepRunning: async () => currentScene()?.factory?.host ?? missing("factory"),
  turnOff: async () => {
    const scene = currentScene();
    if (scene) Object.assign(scene, { off: scene.factory, factory: null });
  },
  ticket: async (key) => {
    const scene = currentScene();
    const dossier = scene?.tickets?.[key];
    if (!dossier) return scene?.jiraDown ? Promise.reject(new Error(scene.jiraDown)) : missing(`ticket ${key}`);
    if (scene.jiraDown) return { ...dossier, offline: scene.jiraDown };
    // What was read a few minutes ago stands as it was.
    const readMs = now() - dossier.readMs < 5 * 60_000 ? dossier.readMs : now();
    return { ...dossier, readMs, offline: null };
  },
  ticketHistory: async () => {
    const down = currentScene()?.jiraDown;
    if (down) throw new Error(down);
    return [];
  },
  ticketWorkHistory: async () => ({ commits: [], pullRequests: [], me: null, missing: null }),
  ticketComment: async (key, markdown) => {
    const { dossier, put } = inJira(key);
    const comment = writtenInJira(dossier, `sample-${++posted}`, markdown);
    put({ ...dossier, comments: [...dossier.comments, comment] });
    return comment;
  },
  ticketCommentDelete: async (key, id) => {
    const { dossier, put } = inJira(key);
    if (!dossier.comments.some((c) => c.id === id)) throw new Error("The comment is gone");
    put({ ...dossier, comments: dossier.comments.filter((c) => c.id !== id) });
  },
  ticketMove: async (key, target) => {
    const { scene, dossier, put } = inJira(key);
    const { issue } = dossier;
    // As Jira takes it: a transition's id or name, or the name of the status it leads to.
    const named = (name: string | null | undefined) => name?.trim().toLowerCase() === target.trim().toLowerCase();
    const transition = issue.transitions.find((t) => t.id === target || named(t.name) || named(t.to?.name));
    if (!transition?.to) throw new Error(`${key} can't move there`);
    // The workflow goes both ways: the status it leaves is one it can go back to.
    const from = issue.status;
    const back = from && !issue.transitions.some((t) => t.to?.name === from.name);
    const transitions = back
      ? [...issue.transitions, { id: `back-${issue.transitions.length + 1}`, name: from.name, to: from }]
      : issue.transitions;
    put({ ...dossier, issue: { ...issue, status: transition.to, transitions } });
    // The host shows the move on the ticket's card at once.
    const { name, category } = transition.to;
    const card = scene.factory && cardOfTicket(scene.factory, key);
    if (scene.factory && card?.mirror && card.external)
      scene.factory = withCard(scene.factory, card.id, {
        state: columnOf(transition.to),
        line: `${name} in Jira`,
        mirror: { ...card.mirror, status: name, category },
        external: { ...card.external, state: name },
      });
    return { moved: true, status: transition.to.name, transition };
  },
  ticketWatch: async (key) => void inJira(key),
  repositoryLook: async (_signal, source) => lookedAt(currentScene()?.factory, source),
  repositoryTry: async (_signal, _repository, build, tests) => triedIn([build, tests]),
  ...networkAnswers(currentScene),
  kept: async () => !!currentScene()?.off,
  upgraded: async () => null,
  turnOn: async (fresh) => {
    const scene = currentScene();
    if (!scene?.off) return missing("factory that was turned off");
    if (!fresh) scene.factory = scene.off;
    scene.off = undefined;
  },
};

type Answer = (this: FactoryClient, ...asked: unknown[]) => unknown;

/** Each call asks the scene's own answers first; one of those can hand on to the sample's with `this`. */
const stamps = new WeakMap<DesignBook, string>();
let stamped = 0;
/** A book is never changed in place, so each one is a state of its own. */
function stampOf(book: DesignBook): string {
  let stamp = stamps.get(book);
  if (!stamp) stamps.set(book, (stamp = `sample-${++stamped}`));
  return stamp;
}

export const sampleClient = Object.fromEntries(
  Object.entries(own).map(([name, answer]) => [
    name,
    (...asked: unknown[]) => {
      const mine = currentScene()?.answers?.[name as keyof FactoryClient];
      return ((mine ?? answer) as Answer).apply(own, asked);
    },
  ]),
) as unknown as FactoryClient;

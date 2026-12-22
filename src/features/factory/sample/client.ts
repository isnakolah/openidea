/** Answers the factory's calls from the current scene; simple changes are applied to it. */
import type {
  FactoryAction,
  FactoryReceipt,
  FactorySnapshot,
  JiraComment,
  Message,
  TaskCard,
  TicketNotes,
} from "@/platform/ipc";
import type { FactoryClient } from "../client";
import { now } from "../shared/format";
import { applyDesign } from "./design";
import { currentScene, type Scene } from "./scene";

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

/** What the person does with a Jira ticket; `null` for any other change. */
function onTicket(
  scene: Scene,
  factory: FactorySnapshot,
  action: FactoryAction,
): { next: FactorySnapshot; task: number | null } | null {
  switch (action.type) {
    case "handToTeam": {
      const card = factory.cards.find((c) => c.id === action.task)!;
      const ticket = card.mirror!.key;
      const detail = scene.tasks?.[action.task];
      const checksTotal = detail?.checks.length ?? 0;
      const handed: Partial<TaskCard> = { mirror: null, ticket, state: "planned", line: "", checksTotal };
      if (detail) scene.tasks![action.task] = { ...detail, card: { ...detail.card, ...handed } };
      return { next: withCard(factory, action.task, handed), task: action.task };
    }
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

/** A Jira write: refused while Jira is out of reach, like a read. */
function inJira(key: string) {
  const scene = currentScene();
  const dossier = scene?.tickets?.[key];
  if (scene?.jiraDown) throw new Error(scene.jiraDown);
  if (!scene || !dossier) throw new Error(`The sample has no ticket ${key}`);
  return { scene, dossier, put: (next: typeof dossier) => void (scene.tickets![key] = next) };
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
          setAside: [...factory.setAside, { ...card, line: action.reason }],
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
          cards: [...factory.cards, { ...card, state: "planned", hold: null, order: factory.cards.length }],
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
      const { title, size, priority, checks, after } = action.task;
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
      };
      return { next: { ...factory, cards: [...factory.cards, card] }, task: id };
    }
    case "assign":
      return { next: withCard(factory, action.task, { people: [action.member] }), task: action.task };
    case "undoChange":
      return {
        next: {
          ...factory,
          plan: {
            ...factory.plan,
            changes: factory.plan.changes.map((c) => (c.id === action.change ? { ...c, undone: true } : c)),
          },
        },
        task: null,
      };
    default:
      throw new Error("The sample does not do this");
  }
}

export const sampleClient: FactoryClient = {
  snapshot: async () => currentScene()?.factory ?? null,
  task: async (id) => currentScene()?.tasks?.[id] ?? missing(`task ${id}`),
  act: async (action): Promise<FactoryReceipt> => {
    const scene = currentScene();
    const factory = scene?.factory;
    if (!factory) return missing("factory");
    const revision = factory.revision + 1;
    let task: number | null = null;
    let made: string | null = null;
    let next = { ...factory, revision };
    if (action.type === "post") {
      const message: Message = {
        id: `sample-${++posted}`,
        task: action.task,
        kind: "text",
        author: "You",
        text: action.text,
        atMs: now(),
        editedMs: null,
        earlier: [],
        replyTo: action.replyTo,
        round: null,
        candidate: null,
        deliveries: [],
        proof: action.proof,
        grant: null,
        decision: null,
        change: null,
        links: [],
        pin: action.pin,
        trail: null,
      };
      task = action.task;
      const detail = task === null ? undefined : scene.tasks?.[task];
      if (task === null) next = { ...next, leadTalk: [...next.leadTalk, message] };
      else if (detail) scene.tasks![task] = { ...detail, messages: [...detail.messages, message] };
    } else if (action.type === "pause") next = { ...next, paused: true, pausedReason: action.reason };
    else if (action.type === "resume") next = { ...next, paused: false, pausedReason: null };
    else if (action.type === "decide")
      next = { ...next, decisions: next.decisions.filter((d) => d.id !== action.decision) };
    else if (action.type === "dismissRecap") next = { ...next, recap: null };
    else if (action.type === "dismissResumed") next = { ...next, resumed: null };
    else if (action.type === "setLimits") next = { ...next, limits: action.limits };
    else if (action.type.startsWith("design") && scene.design) {
      const applied = applyDesign(scene.design, action);
      scene.design = applied.book;
      made = applied.made;
    } else ({ next, task } = onTicket(scene, next, action) ?? changed(next, action));
    scene.factory = next;
    return { revision, task, message: null, made, next: null, repeated: false };
  },
  setupStart: async () => currentScene()?.setup ?? missing("setup"),
  setup: async () => currentScene()?.setup ?? null,
  setupEdit: async () => currentScene()?.setup ?? missing("setup"),
  setupCancel: async () => {},
  activate: async () => {},
  kinds: async () => [currentScene()?.factory?.kind].filter((k) => k !== undefined),
  hosts: async () => currentScene()?.hosts ?? [],
  projects: async () => currentScene()?.projects ?? [],
  design: async () => currentScene()?.design ?? missing("design book"),
  skills: async () => currentScene()?.skills ?? [],
  search: async () => currentScene()?.hits ?? [],
  retros: async () => currentScene()?.retros ?? [],
  retroMake: async () => currentScene()?.retros?.[0] ?? missing("retrospective"),
  proof: async (digest) => ({
    mime: "text/plain",
    text: currentScene()?.texts?.[digest] ?? "",
    base64: null,
    path: digest,
  }),
  candidateDiff: async (task, letter) => currentScene()?.texts?.[`${task}:${letter}`] ?? "",
  restorePreview: async () => currentScene()?.restore ?? missing("version"),
  refreshSources: async () => {},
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
    return scene.jiraDown ? { ...dossier, offline: scene.jiraDown } : { ...dossier, readMs: now(), offline: null };
  },
  ticketComment: async (key, markdown) => {
    const { dossier, put } = inJira(key);
    const written = new Date(now()).toISOString();
    const comment: JiraComment = {
      id: `sample-${++posted}`,
      author: { name: dossier.me, displayName: "Dana", email: null },
      created: written,
      updated: written,
      markdown,
      mentions: [],
      url: `${dossier.issue.url}#comment`,
    };
    put({ ...dossier, comments: [...dossier.comments, comment] });
  },
  ticketMove: async (key, target) => {
    const { dossier, put } = inJira(key);
    const { issue } = dossier;
    const transition = issue.transitions.find((t) => t.id === target);
    if (!transition?.to) throw new Error(`${key} can't move there`);
    put({ ...dossier, issue: { ...issue, status: transition.to } });
    return { moved: true, status: transition.to.name, transition };
  },
  ticketWatch: async (key) => void inJira(key),
  kept: async () => !!currentScene()?.off,
  turnOn: async (fresh) => {
    const scene = currentScene();
    if (!scene?.off) return missing("factory that was turned off");
    if (!fresh) scene.factory = scene.off;
    scene.off = undefined;
  },
};

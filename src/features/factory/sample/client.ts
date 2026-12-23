/** Answers the factory's calls from the current scene; simple changes are applied to it. */
import { docBackend } from "@/editor/core/backend";
import type {
  Decision,
  FactoryAction,
  FactoryReceipt,
  FactorySnapshot,
  JiraComment,
  Limits,
  Message,
  TaskCard,
  TaskDetail,
  TicketNotes,
} from "@/platform/ipc";
import type { FactoryClient } from "../client";
import { now } from "../shared/format";
import { cardOfTicket } from "../shared/ticketSummary";
import { columnOf } from "../task/ticketModel";
import { waits } from "../design/work";
import { keepAnswer, onComment } from "./comments";
import { applyDesign } from "./design";
import { applyHealth, healthOf, noHealth } from "./health";
import { followed, reviewed } from "./review";
import { currentScene, type Scene } from "./scene";
import { applyStandup, standupOf } from "./standup";
import { decision } from "./table";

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
      const issue = scene.tickets?.[ticket]?.issue;
      if (detail)
        scene.tasks![action.task] = {
          ...detail,
          ...scene.handed?.[action.task]?.(),
          card: { ...detail.card, ...handed },
          ticket: issue ? { key: ticket, title: issue.summary, kind: issue.type, url: issue.url } : null,
        };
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
      return {
        next: {
          ...(linked ? withCard(factory, linked.card.id, { ticket: null }) : factory),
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

export const sampleClient: FactoryClient = {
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
    const revision = factory.revision + 1;
    let task: number | null = null;
    let made: string | null = null;
    let next = { ...factory, revision };
    const commented = onComment(scene.tasks, action);
    if (commented) {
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
    if (action.type === "decide") keepAnswer(scene.tasks, factory, action);
    const shown = healthOf(scene);
    const healed = shown && applyHealth(shown, action);
    const open = "task" in action && typeof action.task === "number" ? scene.tasks?.[action.task] : undefined;
    const review = open && reviewed(open, action);
    if (review) {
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
    } else if (action.type === "pause") next = { ...next, paused: true, pausedReason: action.reason };
    else if (action.type === "resume") next = { ...next, paused: false, pausedReason: null };
    else if (action.type === "setModel")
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
      next = { ...next, designsWaiting: applied.book.pages.filter(waits).length };
      made = applied.made;
    } else if (healed) {
      scene.health = healed.health;
      made = healed.made;
      next = { ...next, healthWaiting: healed.health.suggestions.length };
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
    const own = task === null ? undefined : scene.tasks?.[task];
    const fresh = [...next.cards, ...next.setAside].find((c) => c.id === task);
    if (own && fresh)
      scene.tasks![own.card.id] = {
        ...own,
        ...(action.type === "undoChange" && {
          ticket: null,
          changes: own.changes.map((c) => (c.id === action.change ? { ...c, undone: true } : c)),
        }),
        card: fresh,
        decisions: own.decisions.map((d) => next.decisions.find((o) => o.id === d.id) ?? d),
      };
    if (scene.standups) scene.standups = applyStandup(scene.standups, action);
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
  coverage: async (task, letter) => currentScene()?.coverage?.[`${task}:${letter}`] ?? null,
  readFile: async (path) =>
    (docBackend() as { files?: Map<string, string> }).files?.get(path) ?? missing(`file ${path}`),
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
    if (scene.jiraDown) return { ...dossier, offline: scene.jiraDown };
    // What was read a few minutes ago stands as it was.
    const readMs = now() - dossier.readMs < 5 * 60_000 ? dossier.readMs : now();
    return { ...dossier, readMs, offline: null };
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
  kept: async () => !!currentScene()?.off,
  turnOn: async (fresh) => {
    const scene = currentScene();
    if (!scene?.off) return missing("factory that was turned off");
    if (!fresh) scene.factory = scene.off;
    scene.off = undefined;
  },
};

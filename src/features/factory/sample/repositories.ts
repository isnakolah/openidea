/** What the sample does with the repositories of its factory: added, given to a task, approved, changed, stopped. */
import type { CommitRules, FactoryAction, FactorySnapshot, TaskCard, TriedCommand } from "@/platform/ipc";
import { now } from "../shared/format";
import { nameOf } from "../shared/names";
import { canBePlaced, isUnplaced, repositoryId } from "../shared/repository";
import {
  HOME,
  type InRepository,
  type RepositoryAction,
  type RepositoryFound,
  type RepositoryId,
  type RepositoryLanding,
  type RepositorySource,
  type RepositorySummary,
  type Terms,
  type WithRepositories,
} from "../shared/repositoryTypes";

type Known = FactorySnapshot & WithRepositories;

const COMMIT: CommitRules = {
  never: [".openidea/**", ".env*", "*.pem", "*.key"],
  largerThanKb: 1024,
  group: "concern",
  message: "history",
  lastLine: "nothing",
};

/** Works like any other of the story; `over` says what is different. */
export const repository = (id: RepositoryId, over: Partial<RepositorySummary> = {}): RepositorySummary => ({
  id,
  name: id,
  home: false,
  work: "works",
  root: `/dev/${id}`,
  worktrees: `/dev/${id}.worktrees`,
  terms: {
    branch: "main",
    landing: { type: "pullRequest", target: "main" },
    commit: COMMIT,
    build: "dotnet build",
    tests: "dotnet test",
    builders: 1,
    testers: 1,
  },
  reviewers: [],
  remote: addressOf(id),
  webUrl: null,
  landing: { type: "pullRequest", provider: "azureDevOps" },
  step: null,
  tried: [],
  trouble: null,
  buildersNow: 0,
  testersNow: 0,
  cloned: false,
  revision: 1,
  ...over,
});

const addressOf = (name: string) => `https://dev.azure.com/example/project/_git/${name}`;

const NO_WAY =
  "Finished work can't land there: its remote is not on Azure DevOps, where pull requests are opened. It can be read.";
const landingAt = (remote: string | null): RepositoryLanding =>
  remote?.startsWith("https://dev.azure.com/")
    ? { type: "pullRequest", provider: "azureDevOps" }
    : { type: "nowhere", why: NO_WAY };

/** Home alone is not in the snapshot; it is once there is another one. */
const allOf = (factory: Known): readonly RepositorySummary[] =>
  factory.repositories?.length ? factory.repositories : [repository(HOME, { name: factory.title, home: true })];

const nameFrom = (source: RepositorySource) =>
  (source.type === "folder" ? source.path : source.url)
    .replace(/[\\/]+$/, "")
    .split(/[\\/:]/)
    .at(-1)!
    .replace(/\.git$/, "");

export function lookedAt(factory: Known | null | undefined, source: RepositorySource): RepositoryFound {
  const name = nameFrom(source);
  if (!name || (source.type === "address" && !/^(https?:|ssh:|git@)/.test(source.url)))
    throw new Error("Nothing answers at this address");
  const same = (r: RepositorySummary) =>
    source.type === "folder" ? r.root === source.path : r.remote === source.url.replace(/\.git$/, "");
  const remote = source.type === "address" ? source.url : addressOf(name);
  const landing = landingAt(remote);
  return {
    name,
    remote,
    branch: "main",
    build: "dotnet build",
    tests: "dotnet test",
    reviewers: [],
    folder: source.type === "folder" ? source.path : null,
    known: factory ? (allOf(factory).find(same)?.id ?? null) : null,
    landing: landing.type === "nowhere" ? landing.why : null,
  };
}

export const triedIn = (commands: readonly (string | null)[]): TriedCommand[] =>
  commands.map((command) => ({
    command,
    from: null,
    state: command === null ? "notTried" : "passed",
    ms: command === null ? null : 4200,
    passed: null,
    total: null,
    failing: [],
    missing: null,
    note: null,
  }));

/**
 * What the host tells while it makes `repository` ready, one after the other: it is cloned where there is no folder,
 * fetched, and each command is tried. The last one says that the team works there.
 */
export function preparation({ id, root, worktrees, cloned, terms, tried: had }: RepositorySummary) {
  const commands = [...new Set([terms.build, terms.tests].filter((c) => c !== null))];
  const others = had.filter((t) => t.command === null || !commands.includes(t.command));
  const result = (command: string) =>
    had.find((t) => t.command === command && t.state === "passed") ?? triedIn([command])[0]!;
  const trying = (command: string): TriedCommand => ({ ...triedIn([command])[0]!, state: "trying", ms: null });
  const waiting = (command: string): TriedCommand => ({ ...trying(command), state: "notTried" });
  const at = root ?? `/dev/${id}`;
  const folder = { root: at, worktrees: worktrees ?? `${at}.worktrees`, cloned: cloned || root === null };
  const steps: Partial<RepositorySummary>[] = [
    ...(root === null ? [{ step: { type: "cloning" as const } }] : []),
    { ...folder, step: { type: "fetching" } },
    ...commands.map((command, now) => ({
      step: { type: "trying" as const, command },
      tried: [...others, ...commands.map((c, i) => (i < now ? result(c) : i === now ? trying(c) : waiting(c)))],
    })),
    { work: "works", step: null, tried: [...others, ...commands.map(result)] },
  ];
  return steps;
}

/** One step of it; `null` when it is not being prepared any more. What waited there goes on after the last one. */
export function prepared(factory: Known, id: RepositoryId, step: Partial<RepositorySummary>): Known | null {
  if (factory.repositories?.find((r) => r.id === id)?.work !== "preparing") return null;
  const isReady = step.work === "works";
  return {
    ...factory,
    revision: factory.revision + 1,
    repositories: factory.repositories.map((r) =>
      r.id === id ? { ...r, ...step, revision: r.revision + (isReady ? 1 : 0) } : r,
    ),
    cards: isReady ? factory.cards.map((c) => (waitsIn(c, id) ? { ...c, hold: null } : c)) : factory.cards,
  };
}

/** Nobody has begun it, and it is the team's. */
export const waitsIn = (card: TaskCard, id: RepositoryId): boolean =>
  repositoryId(card) === id && !card.mirror && canBePlaced(card);

interface Done {
  next: FactorySnapshot;
  task: number | null;
  made: string | null;
}

/** The questions about the first work there are answered. */
const settled = (factory: Known, id: RepositoryId) => {
  const there = new Set(factory.cards.filter((c) => repositoryId(c) === id).map((c) => c.id));
  return factory.decisions.filter((d) => (d.kind as string) !== "firstWork" || d.task === null || !there.has(d.task));
};

/** No count rises above what this machine takes. */
function withinMachine({ limits }: Known, { name, terms: had }: RepositorySummary, asked: Terms): void {
  for (const [field, word] of [
    ["builders", "Builder"],
    ["testers", "Tester"],
  ] as const) {
    const [most, n] = [limits[field], asked[field]];
    if (n > most && n > had[field])
      throw new Error(
        `This machine has ${most} ${word}${most === 1 ? "" : "s"} at most, and ${name} would get ${n}. Change that in the limits first.`,
      );
  }
}

/** `null`: it is not about a repository. */
export function onRepositories(factory: Known, asked: FactoryAction): Done | null {
  const action = asked as unknown as RepositoryAction;
  const all = allOf(factory);
  const change = (
    id: RepositoryId,
    of: (r: RepositorySummary) => Partial<RepositorySummary>,
    over: Partial<Known> = {},
  ) => {
    const next: Known = {
      ...factory,
      ...over,
      repositories: all.map((r) => (r.id === id ? { ...r, ...of(r), revision: r.revision + 1 } : r)),
    };
    return next;
  };
  const read = (id: RepositoryId, revision: number) => {
    const found = all.find((r) => r.id === id);
    if (!found) throw new Error(`The sample has no repository ${id}`);
    if (found.revision !== revision) throw new Error("The repository has changed since you read it");
  };
  /** What nobody has begun there waits, and says for what. */
  const holding = (id: RepositoryId, text: string): TaskCard[] => {
    const hold = { reason: "repository", text, sinceMs: now() } as unknown as TaskCard["hold"];
    return factory.cards.map((c) => (waitsIn(c, id) ? { ...c, hold } : c));
  };
  /** What nobody has begun there goes out of it, and asks for its repository. */
  const ruledOut = (id: RepositoryId, which: (c: TaskCard) => boolean): Known => {
    const waits = (c: TaskCard) => canBePlaced(c) && !isUnplaced(c) && repositoryId(c) === id;
    const cards = factory.cards.map((c): TaskCard & InRepository => {
      if (!waits(c) || !which(c)) return c;
      const text = `Choose the repository of ${nameOf(c)}.`;
      const hold = { reason: "repository", text, sinceMs: now() } as unknown as TaskCard["hold"];
      return { ...c, repository: null, hold };
    });
    // The question goes on for the others; where the team works there is none.
    if (all.find((r) => r.id === id)?.work !== "asked" || cards.some(waits)) return { ...factory, cards };
    return change(id, () => ({ work: "readOnly" }), { cards, decisions: settled(factory, id) });
  };
  switch (action.type) {
    case "addRepository": {
      const found = lookedAt(factory, action.source);
      if (found.known !== null) return { next: factory, task: null, made: found.known };
      const name = action.name ?? found.name;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const isFree = (id: string) => !all.some((r) => r.id === id);
      let id = slug;
      for (let n = 2; !isFree(id); n++) id = `${slug}-${n}`;
      const { folder, remote } = found;
      const root = folder ?? `/dev/${id}`;
      const added = repository(id, {
        name,
        work: "readOnly",
        remote,
        root,
        worktrees: `${root}.worktrees`,
        cloned: folder === null,
        landing: landingAt(remote),
      });
      const next: Known = { ...factory, repositories: [...all, added] };
      return { next, task: null, made: id };
    }
    case "setTaskRepository": {
      const { task, repository: id } = action;
      if (!all.some((r) => r.id === id)) throw new Error(`The sample has no repository ${id}`);
      const cards = factory.cards.map((c): TaskCard & InRepository =>
        c.id === task ? { ...c, repository: id === HOME ? null : id, hold: isUnplaced(c) ? null : c.hold } : c,
      );
      const isTeams = !factory.cards.find((c) => c.id === task)?.mirror;
      // Its first task there asks whether the team may work in it.
      const next = change(id, (r) => (isTeams && r.work === "readOnly" ? { work: "asked" } : {}), { cards });
      return { next, task, made: null };
    }
    case "approveWork": {
      const { repository: id, terms, revision } = action;
      read(id, revision);
      const { name, landing } = all.find((r) => r.id === id)!;
      if (landing.type === "nowhere") throw new Error(landing.why);
      const cards = holding(id, `${name} is being prepared.`);
      const task = cards.find((c) => waitsIn(c, id))?.id ?? null;
      // The sample's client takes it on from here, by `preparation`.
      const next = change(id, () => ({ work: "preparing", step: null, trouble: null, terms }), {
        cards,
        decisions: settled(factory, id),
      });
      return { next, task, made: null };
    }
    case "editTerms": {
      const { repository: id, terms, revision, also = [], undo = false } = action;
      const edits = new Map([{ repository: id, terms, revision }, ...also].map((e) => [e.repository, e]));
      // All of them or none.
      for (const e of edits.values()) {
        read(e.repository, e.revision);
        if (!undo)
          withinMachine(
            factory,
            all.find((r) => r.id === e.repository)!,
            e.terms,
          );
      }
      const repositories = all.map((r) => {
        const edit = edits.get(r.id);
        return edit ? { ...r, terms: edit.terms, revision: r.revision + 1 } : r;
      });
      const next: Known = { ...factory, repositories };
      return { next, task: null, made: null };
    }
    case "refuseWork": {
      const { repository: id, task } = action;
      const refused = all.find((r) => r.id === id);
      if (refused?.work === "works") throw new Error(`The team works in ${id} already`);
      if (refused?.work === "preparing") throw new Error(`${refused.name} is being prepared.`);
      return { next: ruledOut(id, (c) => task === null || c.id === task), task, made: null };
    }
    case "unplaceTask": {
      const { task } = action;
      const card = factory.cards.find((c) => c.id === task);
      if (!card) throw new Error(`The sample has no task ${task}`);
      const id = repositoryId(card);
      const name = all.find((r) => r.id === id)?.name ?? id;
      if (!canBePlaced(card)) throw new Error(`The work on ${nameOf(card)} has begun, so it stays in ${name}.`);
      return { next: ruledOut(id, (c) => c.id === task), task, made: null };
    }
    case "stopWork": {
      const { repository: id } = action;
      const name = all.find((r) => r.id === id)?.name ?? id;
      const cards = holding(id, `Work in ${name} is stopped.`);
      return { next: change(id, () => ({ work: "stopped", step: null }), { cards }), task: null, made: null };
    }
    default:
      return null;
  }
}

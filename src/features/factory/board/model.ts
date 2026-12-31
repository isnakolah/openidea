/** What the board shows and how the keyboard walks it, without any drawing. */
import type { tx as txNow } from "@/platform/i18n";
import type {
  Decision,
  FactorySnapshot,
  Member,
  Role,
  TaskCard,
  TaskPriority,
  TaskSize,
  TaskState,
} from "@/platform/ipc";
import { designsOf } from "../shared/designsOf";
import { worded } from "../shared/hostWords";
import { nameOf } from "../shared/names";
import { closedOnWord } from "../shared/onWord";
import { isElsewhere, repositoriesOf, repositoryId, repositoryName } from "../shared/repository";
import type { RepositoryId, WithRepositories } from "../shared/repositoryTypes";
import { ticketOf } from "../shared/ticketSummary";
import { familyOf, isParent, underParents, type Family } from "../task/parts/model";

/** A column of the board. A card that needs the person stays in the one its work has come to, a quick one in Building. */
export type Column = Exclude<TaskState, "needsYou">;

export const COLUMNS: readonly Column[] = ["planned", "building", "testing", "review", "done"];

export function columnOf(card: Pick<TaskCard, "state" | "waitsIn" | "pullRequest" | "quick">): Column {
  // Nobody tests a quick task: while it is in Testing the whole suite runs on it.
  if (card.state !== "needsYou" && !(card.quick && card.state === "testing")) return card.state;
  const at = card.waitsIn;
  return at && at !== "needsYou" ? at : card.pullRequest ? "review" : "building";
}

/**
 * Work the team does not have: a ticket as Jira has it, or a branch, a conversation or a pull request of the
 * person's own. It can be handed to the team.
 */
export const isOutside = (card: Pick<TaskCard, "mirror" | "own">) => !!card.mirror || !!card.own;

/** The Committer asks about a file that could go either way: it stays out until then, and the work goes on. */
export const holdsNothing = (decision: Pick<Decision, "id" | "blocks">) =>
  decision.id.startsWith("commit-") && decision.blocks.length === 0;

/** The cards that wait for the person: stopped until they answer, or going on with a question open. */
export function askingCards(factory: Pick<FactorySnapshot, "cards" | "decisions">): ReadonlySet<number> {
  const asked = decisionsByTask(factory);
  // A blocked Jira ticket and their own branch ask them nothing.
  return new Set(
    factory.cards.filter((c) => !isOutside(c) && (c.state === "needsYou" || asked.has(c.id))).map((c) => c.id),
  );
}

interface NeedYou {
  /** Each task once, and each question about the whole project. */
  count: number;
  /** The tasks of them that stand on the board. */
  cards: ReadonlySet<number>;
}

/** What waits for the person: one number for the board, the status bar and the Lead's window. */
export function needYou(factory: Pick<FactorySnapshot, "cards" | "decisions">): NeedYou {
  const cards = askingCards(factory);
  const onBoard = new Set(factory.cards.map((c) => c.id));
  const elsewhere = waitingDecisions(factory).filter((d) => d.task === null || !onBoard.has(d.task));
  return { count: cards.size + new Set(elsewhere.map((d) => d.task ?? d.id)).size, cards };
}

/** The words for that number, the same in each of the three places. */
export const needYouText = (tx: typeof txNow, needs: number) =>
  needs === 1 ? tx("1 needs you") : tx`${needs} need you`;

/** It has a place in the order of Planned, which the person can change. */
export const isMovable = (card: TaskCard) => card.state === "planned" && !isOutside(card);

/** Finished work lands by pull request. */
export const landsByPullRequest = (factory: Pick<FactorySnapshot, "delegation">) =>
  factory.delegation.landing?.type === "pullRequest";

/** The factory merges this task itself and no pull request is ever opened for it. Another repository always has them. */
export const landsHere = (card: TaskCard, factory: Pick<FactorySnapshot, "delegation">) =>
  !landsByPullRequest(factory) && !isElsewhere(card) && !card.pullRequest;

/** The branch its work lands in: the one it began on, else that of its own repository. */
export const landsIn = (card: TaskCard, factory: Pick<FactorySnapshot, "delegation" | "repositories">): string =>
  (isElsewhere(card) ? null : card.fromBranch) ??
  factory.repositories?.find((r) => r.id === repositoryId(card))?.terms.branch ??
  factory.delegation.branch;

/** The project has Jira, so that a task can be missing there. */
export const hasJira = (factory: Pick<FactorySnapshot, "sources" | "cards">) =>
  factory.sources.some((s) => s.id === "jira" && s.state !== "skipped") ||
  factory.cards.some((c) => ticketOf(c) !== null);

/** Work of the team waits in a pull request here, at home or in another repository. */
export const opensPullRequests = (factory: Pick<FactorySnapshot, "delegation"> & WithRepositories) =>
  landsByPullRequest(factory) || repositoriesOf(factory).length > 0;

/**
 * "In review" is where a pull request waits. Where all work is merged here it is a column only while something is in
 * it: a ticket, or a pull request of the person's own.
 */
export const hasReview = (factory: Pick<FactorySnapshot, "delegation" | "cards"> & WithRepositories) =>
  opensPullRequests(factory) || factory.cards.some((c) => columnOf(c) === "review");

export interface BoardFilter {
  text: string;
  /** Only these cards: another view asked to show them. */
  tasks: readonly number[];
  sizes: readonly TaskSize[];
  priorities: readonly TaskPriority[];
  /** Only cards one of these people is on. */
  people: readonly string[];
  /** Only cards that wait for something: held, sent back, failed or asking. */
  attention: boolean;
  /** Only cards with a question for the person. */
  needsYou: boolean;
  /** Only cards that changed in Jira or Azure DevOps since the person looked. */
  updates: boolean;
  only: OnlyCards | null;
  /** Only cards of these repositories, `home` among them. */
  repositories: readonly RepositoryId[];
}

/** Being worked on, with a Jira ticket, or a ticket of the person's own. */
export type OnlyCards = "working" | "jira" | "mine";

export const NO_FILTER: BoardFilter = {
  text: "",
  tasks: [],
  sizes: [],
  priorities: [],
  people: [],
  attention: false,
  needsYou: false,
  updates: false,
  only: null,
  repositories: [],
};

/** Choices of the two filter menus; the search text and the two buttons beside it are not among them. */
export const filterCount = (f: BoardFilter) =>
  (f.tasks.length ? 1 : 0) +
  f.sizes.length +
  f.priorities.length +
  f.people.length +
  (f.attention ? 1 : 0) +
  (f.only ? 1 : 0) +
  f.repositories.length;

export const isFiltered = (f: BoardFilter) => f.text.trim() !== "" || f.needsYou || f.updates || filterCount(f) > 0;

/** The filter without repositories that are not there any more: what no menu offers must not hide cards. */
export function filterFor(factory: WithRepositories, f: BoardFilter): BoardFilter {
  if (f.repositories.length === 0) return f;
  const known = new Set(repositoriesOf(factory).map((r) => r.id));
  const repositories = f.repositories.filter((id) => known.has(id));
  return repositories.length === f.repositories.length ? f : { ...f, repositories };
}

export interface RepositoryRow {
  id: RepositoryId;
  name: string;
  /** Tasks the team has there that are not done. */
  count: number;
}

/** The repositories to choose from: those with work, and the one that is chosen. Empty while home is alone. */
export function repositoryRows(
  factory: Pick<FactorySnapshot, "cards"> & WithRepositories,
  chosen: readonly RepositoryId[],
): RepositoryRow[] {
  const counts = new Map<RepositoryId, number>();
  for (const card of factory.cards) {
    // One with sub-tasks is worked on in theirs.
    if (isOutside(card) || card.review || isParent(card) || columnOf(card) === "done") continue;
    const id = repositoryId(card);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return repositoriesOf(factory)
    .map(({ id, name }) => ({ id, name, count: counts.get(id) ?? 0 }))
    .filter((r) => r.count > 0 || chosen.includes(r.id));
}

/** The tasks a planned one waits for, by name, where that is worth a word: with several repositories, or for designs. */
export function waitsBehind(card: TaskCard, factory: Pick<FactorySnapshot, "cards"> & WithRepositories): string[] {
  if (card.state !== "planned" || isOutside(card) || isHeld(card)) return [];
  // What builds the designs of one story is built in the order of its rows, in one repository too.
  if (repositoriesOf(factory).length === 0 && !designsOf(card)) return [];
  return factory.cards.filter((c) => card.after.includes(c.id) && c.state !== "done").map(nameOf);
}

/** Waiting on a card it depends on is ordinary order, not something to look at. */
export const isHeld = (card: TaskCard) => card.hold !== null && card.hold.reason !== "dependency";

export const wantsAttention = (card: TaskCard) =>
  card.state === "needsYou" || (card.state !== "done" && (card.checksFailed > 0 || card.returns > 0 || isHeld(card)));

const isOnly: Record<OnlyCards, (card: TaskCard) => boolean> = {
  working: (card) => !isOutside(card) && (card.state === "building" || card.state === "testing"),
  jira: (card) => ticketOf(card) !== null,
  mine: (card) => card.mirror?.kind === "assigned",
};

const name = (person: string) => person.toLowerCase().replace(/-/g, " ");

/** A number leads to the card it names, not to the ones that mention it. */
const NUMBERS = /#\d+/g;

const NO_NAMES: WithRepositories = { projectId: "" };
/** Its id, which was made from its name. */
const elsewhere = (card: TaskCard) => repositoryName(card, NO_NAMES);

/** `asks`: the card waits for the person. `family`: where its sub-tasks are, and the task it is one of. */
export function matches(
  card: TaskCard,
  f: BoardFilter,
  asks = card.state === "needsYou" && !isOutside(card),
  family: Family = familyOf(card, { cards: [] }),
): boolean {
  if (f.tasks.length && !f.tasks.includes(card.id)) return false;
  if (f.sizes.length && !f.sizes.includes(card.size)) return false;
  if (f.priorities.length && !f.priorities.includes(card.priority)) return false;
  if (f.people.length && !card.people.some((p) => f.people.includes(p))) return false;
  if (f.attention && !wantsAttention(card)) return false;
  if (f.needsYou && !asks) return false;
  if (f.updates && !card.update) return false;
  if (f.only && !isOnly[f.only](card)) return false;
  if (f.repositories.length && !family.repositories.some((id) => f.repositories.includes(id))) return false;
  const { mirror, review, update, pullRequest } = card;
  // All that the card shows, and its pull requests by number or as "PR 8768".
  const requests = [review?.pullRequest, pullRequest?.id, ...(mirror?.pullRequests ?? []).map((p) => p.id)];
  const said = [card.line, worded(card.line), update?.text].map((line) => line?.replace(NUMBERS, ""));
  const text = [
    review ? "" : `#${card.id}`,
    nameOf(card),
    ...requests.map((id) => id && `PR ${id}`),
    card.title,
    ...said,
    ...card.people.map(name),
    mirror?.assignee,
    review?.author,
    update?.who,
    elsewhere(card),
    family.parent,
  ]
    .join(" ")
    .toLowerCase();
  // Every word, in any order: "builder drag" finds Builder 3's table plan drag.
  return f.text
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export interface Lane {
  state: Column;
  /** All cards of the column. */
  total: number;
  /** The cards the filter lets through, in order. */
  cards: TaskCard[];
  /** The cards of the board that wait for the person. */
  asking: ReadonlySet<number>;
  limit: number | null;
  held: string | null;
}

/** What waits for the person first, then the team's own work, then what it does not build: Jira tickets and reviews. */
const rank = (card: TaskCard, first: ReadonlySet<number>) =>
  isOutside(card) ? 2 : first.has(card.id) ? 0 : card.review ? 2 : 1;

/** Newest version first in Done, the agreed order everywhere else. */
export function lanesOf(
  factory: Pick<FactorySnapshot, "cards" | "columns" | "decisions" | "delegation"> & WithRepositories,
  filter: BoardFilter,
  review = hasReview(factory),
): Lane[] {
  const filtered = isFiltered(filter);
  const asking = askingCards(factory);
  const held = new Set(waitingDecisions(factory).flatMap((d) => (holdsNothing(d) ? [] : [d.task])));
  // What goes on without an answer keeps its place.
  const first = new Set(
    factory.cards.filter((c) => asking.has(c.id) && (c.state === "needsYou" || held.has(c.id))).map((c) => c.id),
  );
  return COLUMNS.filter((state) => state !== "review" || review).map((state) => {
    const all = factory.cards.filter((c) => columnOf(c) === state);
    const shown = filtered ? all.filter((c) => matches(c, filter, asking.has(c.id), familyOf(c, factory))) : all;
    const column = factory.columns.find((c) => c.state === state);
    const sorted = shown.sort(
      state === "done"
        ? (a, b) => (b.version ?? 0) - (a.version ?? 0) || b.sinceMs - a.sinceMs
        : (a, b) => rank(a, first) - rank(b, first) || a.order - b.order || a.id - b.id,
    );
    // The order of Planned is the one work starts in, so only what the team does not have moves there.
    const isFree = (card: TaskCard, parent: TaskCard) =>
      rank(card, first) === rank(parent, first) && (state !== "planned" || !isMovable(card));
    return {
      state,
      total: all.length,
      cards: state === "done" ? sorted : underParents(sorted, factory, isFree),
      asking,
      limit: column?.limit ?? null,
      held: column?.held ?? null,
    };
  });
}

export interface Unfolded {
  /** Done stands open; closed it is a strip with its count. */
  done: boolean;
  /** What was delivered before the factory is listed in it. */
  earlier: boolean;
}

/** The cards on screen, which is where the keyboard walks. */
export const shownLanes = (lanes: readonly Lane[], open: Unfolded): Lane[] =>
  lanes.map((l) => {
    if (l.state !== "done") return l;
    if (!open.done) return { ...l, cards: [] };
    return open.earlier ? l : { ...l, cards: l.cards.filter((c) => !isEarlier(c)) };
  });

/** The card the board starts on: the one selected before, else the first question, else the first card. */
export function startCard(lanes: readonly Lane[], selected: number | null): number | null {
  const all = lanes.flatMap((l) => l.cards);
  if (selected !== null && all.some((c) => c.id === selected)) return selected;
  return (lanes.flatMap((l) => l.cards.filter((c) => l.asking.has(c.id)))[0] ?? all[0])?.id ?? null;
}

/** The card that takes the place of `gone`, which left the board: the next in its column, else the one before. */
export function besideGone(before: readonly Lane[], after: readonly Lane[], gone: number): number | null {
  const here = new Set(after.flatMap((l) => l.cards.map((c) => c.id)));
  const was = before.find((l) => l.cards.some((c) => c.id === gone))?.cards.map((c) => c.id) ?? [];
  const at = was.indexOf(gone);
  const near = [...was.slice(at + 1), ...was.slice(0, Math.max(0, at)).reverse()];
  return near.find((id) => here.has(id)) ?? startCard(after, null);
}

export type Move = "up" | "down" | "left" | "right" | "first" | "last";

/**
 * Where an arrow, Home or End goes from `from`. Left and right keep the height as far as the next
 * column reaches and pass over empty columns; at an edge the selection stays.
 */
export function moveFrom(lanes: readonly Lane[], from: number | null, move: Move): number | null {
  const lane = lanes.findIndex((l) => l.cards.some((c) => c.id === from));
  if (lane < 0) return startCard(lanes, null);
  const cards = lanes[lane]!.cards;
  const at = cards.findIndex((c) => c.id === from);
  switch (move) {
    case "up":
      return cards[Math.max(0, at - 1)]!.id;
    case "down":
      return cards[Math.min(cards.length - 1, at + 1)]!.id;
    case "first":
      return cards[0]!.id;
    case "last":
      return cards.at(-1)!.id;
    case "left":
    case "right": {
      const step = move === "left" ? -1 : 1;
      for (let i = lane + step; i >= 0 && i < lanes.length; i += step) {
        const next = lanes[i]!.cards;
        if (next.length) return next[Math.min(at, next.length - 1)]!.id;
      }
      return from;
    }
  }
}

/**
 * The card typing `text` reaches: by number ("42", "#42"), by its key ("ord-733", "733") or by the start of a word
 * in the title.
 * One more letter keeps a card that still matches; the same letter again goes to the next one.
 */
export function typeAhead(lanes: readonly Lane[], from: number | null, text: string): number | null {
  const typed = text.toLowerCase();
  const number = /^#?\d+$/.test(typed);
  const again = !number && typed.length > 1 && [...typed].every((c) => c === typed[0]);
  const query = number ? typed.replace("#", "") : again ? typed[0]! : typed;
  if (!query || query === "#") return null;
  const cards = lanes.flatMap((l) => l.cards);
  const at = cards.findIndex((c) => c.id === from);
  const start = at < 0 ? 0 : typed.length > 1 && !again ? at : at + 1;
  const order = [...cards.slice(start), ...cards.slice(0, start)];
  const byItself = (c: TaskCard) =>
    number
      ? String(c.id).startsWith(query)
      : c.title.toLowerCase().startsWith(query) || c.title.toLowerCase().includes(` ${query}`);
  const byName = (c: TaskCard) => {
    const name = nameOf(c).toLowerCase();
    return number ? !typed.startsWith("#") && /\d+$/.exec(name)?.[0].startsWith(query) : name.startsWith(query);
  };
  return (order.find(byItself) ?? order.find(byName))?.id ?? null;
}

/** `ids` with `id` put before the card that is now at `index`. */
export function reorder(ids: readonly number[], id: number, index: number): number[] {
  const at = ids.indexOf(id);
  if (at < 0) return [...ids];
  const rest = ids.filter((i) => i !== id);
  rest.splice(Math.max(0, Math.min(rest.length, index > at ? index - 1 : index)), 0, id);
  return rest;
}

/**
 * The full order of Planned after moving a card among the cards a filter shows: hidden cards keep
 * their places relative to the card before them.
 */
export function reorderShown(all: readonly number[], shown: readonly number[], id: number, index: number): number[] {
  const next = reorder(shown, id, index);
  const before = next[next.indexOf(id) - 1];
  const after = next[next.indexOf(id) + 1];
  if (before !== undefined) return reorder(all, id, all.indexOf(before) + 1);
  return after === undefined ? [...all] : reorder(all, id, all.indexOf(after));
}

export const sameOrder = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** The card and the side of it a pointer at `y` is on, as an index into the lane. */
export function dropIndex(rects: readonly { top: number; height: number }[], y: number): number {
  const i = rects.findIndex((r) => y < r.top + r.height / 2);
  return i < 0 ? rects.length : i;
}

/** Looking only: another tool runs the project, or the factory's computer is out of reach. */
export const isFixed = (factory: Pick<FactorySnapshot, "host" | "external">) =>
  !factory.host.connected || factory.external === "inspect";

/** Delivered before the factory started: taken over from the project's history, so it has no version. */
export const isEarlier = (card: Pick<TaskCard, "state" | "version" | "closed">) =>
  card.state === "done" && card.version === null && !closedOnWord(card);

/** The comments in Jira of a ticket the board only shows, or those on its pull request that are open. */
export function commentCount({ mirror, own, pullRequest }: Pick<TaskCard, "mirror" | "own" | "pullRequest">): number {
  if (mirror) return mirror.comments ?? 0;
  if (own) return own.threads;
  return pullRequest?.state === "open" ? pullRequest.threads : 0;
}

interface WorkNow {
  /** The tasks somebody of the team is on right now, each once. */
  total: number;
  /** The same tasks by the column they stand in; only columns that have one. */
  columns: readonly (readonly [Column, number])[];
  /** What waits for the person (`needYou`). */
  asking: number;
}

/**
 * What the status bar says and what its tooltip explains, so that the parts always add up to the number. A column
 * alone is no answer: a task can stand in Building while nobody is on it, and a ticket the team only follows is in one too.
 */
export function workNow(factory: Pick<FactorySnapshot, "members" | "cards" | "decisions">): WorkNow {
  const inHand = new Set(factory.members.flatMap((m) => (m.state === "working" && m.role !== "lead" ? [m.task] : [])));
  const cards = factory.cards.filter((c) => !isOutside(c) && inHand.has(c.id));
  const columns = COLUMNS.map((state) => [state, cards.filter((c) => columnOf(c) === state).length] as const);
  return { total: cards.length, columns: columns.filter(([, n]) => n > 0), asking: needYou(factory).count };
}

/** The tasks that take every place in Building, so that nothing new starts; empty while a Builder is free. */
export function buildersBusy(factory: Pick<FactorySnapshot, "cards" | "members" | "limits" | "paused">): number[] {
  if (factory.paused) return [];
  const { builders } = factory.limits;
  const building = factory.cards
    .filter((c) => c.state === "building" && !isOutside(c) && !c.review && !isHeld(c) && !isParent(c))
    .map((c) => c.id);
  if (building.length >= builders) return building;
  const held = factory.members.flatMap((m) =>
    m.role === "builder" && m.state !== "gone" && m.task !== null ? [m.task] : [],
  );
  return new Set(held).size >= builders ? [...new Set(held)] : [];
}

/** Decisions that wait for the person, oldest first. */
export const waitingDecisions = (factory: Pick<FactorySnapshot, "decisions">) =>
  factory.decisions.filter((d) => d.state === "waiting").sort((a, b) => a.askedMs - b.askedMs);

/** The question each card waits with; of several the oldest. */
export function decisionsByTask(factory: Pick<FactorySnapshot, "decisions">): ReadonlyMap<number, Decision> {
  const out = new Map<number, Decision>();
  for (const d of waitingDecisions(factory)) if (d.task !== null && !out.has(d.task)) out.set(d.task, d);
  return out;
}

const NEXT_IN: Partial<Record<Column, Role>> = { building: "builder", testing: "tester", review: "reviewer" };

export interface Holder {
  role: Role;
  /** Who of the team; `null` when only the kind of work is known. */
  member: Member | null;
  /** Everybody the member is told apart from. */
  team?: readonly Member[];
}

/** Whose hands a card is in; one that waits for the person goes on with whoever does its column's work. */
export function whoHas(factory: Pick<FactorySnapshot, "members">, card: TaskCard): Holder | null {
  if (isOutside(card) || isParent(card) || card.state === "planned" || card.state === "done") return null;
  const here = factory.members.filter((m) => m.role !== "lead" && m.state !== "gone");
  // While what the Builder left is sorted into commits, the card is in the Committer's hands.
  const sorts = (m: Member) => m.role === "committer" && m.state === "working" && m.task === card.id;
  const member =
    here.find(sorts) ?? here.find((m) => m.task === card.id) ?? here.find((m) => card.people.includes(m.name));
  if (member) return { role: member.role, member, team: factory.members };
  const role = card.state === "needsYou" ? NEXT_IN[columnOf(card)] : undefined;
  return role ? { role, member: null } : null;
}

/** Cards that changed outside; what is done is counted on its own strip. */
export const updatesOf = (factory: Pick<FactorySnapshot, "cards">) =>
  factory.cards.filter((c) => c.update && columnOf(c) !== "done").length;

/** Something came to Done by itself since the person looked. */
export const isNewlyDone = (card: TaskCard) => card.state === "done" && (card.fresh || !!card.update);

export interface Sync {
  /** Jira is read for the first time, so its cards are still to come. */
  first: boolean;
  reading: boolean;
  lastMs: number | null;
  problem: string | null;
  /** "14 of 31" of the first reading, once that is known. */
  progress: { read: number; total: number } | null;
}

/** Where Jira tickets and pull requests come from, by the ids of their sources. */
export const outsideSources = (factory: Pick<FactorySnapshot, "sources">) =>
  factory.sources.filter((s) => (s.id === "jira" || s.id === "azure") && s.state !== "skipped");

/** How many open tickets and pull requests the board has from outside, by the ids of their sources. */
export function outsideCounts({ cards }: Pick<FactorySnapshot, "cards">): Readonly<Record<string, number>> {
  const open = cards.filter((c) => columnOf(c) !== "done");
  const requests = open.flatMap((c) => [
    c.review?.state === "open" ? c.review.pullRequest : null,
    c.pullRequest?.state === "open" ? c.pullRequest.id : null,
    c.own?.pullRequest ?? null,
    ...(c.mirror?.pullRequests ?? []).filter((p) => p.status === "active").map((p) => p.id),
  ]);
  return {
    jira: new Set(open.map(ticketOf).filter((key) => key !== null)).size,
    azure: new Set(requests.filter((id) => id !== null)).size,
  };
}

/** How fresh what comes from outside is; `null` when nothing does. */
export function syncOf(factory: Pick<FactorySnapshot, "outside" | "sources" | "cards">): Sync | null {
  const sources = outsideSources(factory);
  const read = sources.map((s) => s.lastMs).filter((ms) => ms !== null);
  const lastRead = read.length ? Math.max(...read) : null;
  const { outside } = factory;
  if (!outside)
    return sources.length ? { first: false, reading: false, lastMs: lastRead, problem: null, progress: null } : null;
  const { reading, problem } = outside;
  const lastMs = outside.lastMs ?? null;
  // After a restart the cards of the last time are there already.
  const first = reading && lastMs === null && !factory.cards.some((c) => c.mirror);
  const jira = sources.find((s) => s.id === "jira" && s.state === "reading");
  const progress = first && jira?.total ? { read: jira.read, total: jira.total } : null;
  return { first, reading, lastMs: lastMs ?? lastRead, problem, progress };
}

export const lead = (factory: Pick<FactorySnapshot, "members">) => factory.members.find((m) => m.role === "lead");

export const leadAway = (factory: Pick<FactorySnapshot, "members">) => lead(factory)?.state === "notAnswering";

/** People on a task now; the Lead watches over everything and is not counted. */
export const atWork = (factory: Pick<FactorySnapshot, "members">) =>
  factory.members.filter((m) => m.state === "working" && m.role !== "lead").length;

/** As long as a title gets. */
const LONGEST = 80;

/** `text` as a title: whole, or cut after a word. */
export function titleFrom(text: string): string {
  if (text.length <= LONGEST) return text;
  const at = text.slice(0, LONGEST + 1).lastIndexOf(" ");
  // Half of a character is none.
  return at > 0 ? text.slice(0, at).trimEnd() : text.slice(0, LONGEST).replace(/[\uD800-\uDBFF]$/, "");
}

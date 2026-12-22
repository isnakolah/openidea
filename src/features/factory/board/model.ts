/** What the board shows and how the keyboard walks it, without any drawing. */
import type { FactorySnapshot, TaskCard, TaskPriority, TaskSize, TaskState } from "@/platform/ipc";

export const LANES: readonly TaskState[] = ["planned", "building", "testing", "review", "needsYou", "done"];

/** Finished work lands by pull request. */
export const landsByPullRequest = (factory: Pick<FactorySnapshot, "delegation">) =>
  factory.delegation.landing?.type === "pullRequest";

export interface BoardFilter {
  text: string;
  sizes: readonly TaskSize[];
  priorities: readonly TaskPriority[];
  /** Only cards one of these people is on. */
  people: readonly string[];
  /** Only cards that wait for something: held, sent back, failed or asking. */
  attention: boolean;
}

export const NO_FILTER: BoardFilter = { text: "", sizes: [], priorities: [], people: [], attention: false };

export const isFiltered = (f: BoardFilter) =>
  f.text.trim() !== "" || f.sizes.length > 0 || f.priorities.length > 0 || f.people.length > 0 || f.attention;

/** Choices of the filter menu; the search text is not one of them. */
export const filterCount = (f: BoardFilter) =>
  f.sizes.length + f.priorities.length + f.people.length + (f.attention ? 1 : 0);

/** Waiting on a card it depends on is ordinary order, not something to look at. */
export const isHeld = (card: TaskCard) => card.hold !== null && card.hold.reason !== "dependency";

export const wantsAttention = (card: TaskCard) =>
  card.state === "needsYou" || (card.state !== "done" && (card.checksFailed > 0 || card.returns > 0 || isHeld(card)));

const name = (person: string) => person.toLowerCase().replace(/-/g, " ");

export function matches(card: TaskCard, f: BoardFilter): boolean {
  if (f.sizes.length && !f.sizes.includes(card.size)) return false;
  if (f.priorities.length && !f.priorities.includes(card.priority)) return false;
  if (f.people.length && !card.people.some((p) => f.people.includes(p))) return false;
  if (f.attention && !wantsAttention(card)) return false;
  const text = `#${card.id} ${card.title} ${card.line} ${card.people.map(name).join(" ")}`.toLowerCase();
  // Every word, in any order: "builder drag" finds Builder 3's table plan drag.
  return f.text
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export interface Lane {
  state: TaskState;
  /** All cards of the column. */
  total: number;
  /** The cards the filter lets through, in order. */
  cards: TaskCard[];
  limit: number | null;
  held: string | null;
}

/** Newest version first in Done, the agreed order everywhere else. */
export function lanesOf(
  factory: Pick<FactorySnapshot, "cards" | "columns">,
  filter: BoardFilter,
  pullRequests = false,
): Lane[] {
  const filtered = isFiltered(filter);
  // In review only where work lands by pull request, or a card still waits in one.
  const review = pullRequests || factory.cards.some((c) => c.state === "review");
  return LANES.filter((state) => state !== "review" || review).map((state) => {
    const all = factory.cards.filter((c) => c.state === state);
    const shown = filtered ? all.filter((c) => matches(c, filter)) : all;
    const column = factory.columns.find((c) => c.state === state);
    return {
      state,
      total: all.length,
      cards: shown.sort(
        state === "done"
          ? (a, b) => (b.version ?? 0) - (a.version ?? 0) || b.sinceMs - a.sinceMs
          : // The team's own work before the Jira tickets it only shows.
            (a, b) => Number(!!a.mirror) - Number(!!b.mirror) || a.order - b.order || a.id - b.id,
      ),
      limit: column?.limit ?? null,
      held: column?.held ?? null,
    };
  });
}

/** How many finished cards stand in Done before the rest is asked for: of only a few, the newest. */
export const doneShown = (versions: number) => (versions > 3 ? 3 : 1);

/** How many planned cards stand on the first board before the rest is asked for. */
export const FIRST_SHOWN = 5;

export interface Unfolded {
  /** Every version, not only the last few. */
  versions: boolean;
  /** What was delivered before the factory. */
  earlier: boolean;
  /** Every planned card. */
  planned: boolean;
}

/** The cards on screen; the rest of a column waits behind a button that says how many there are. */
export const shownLanes = (lanes: readonly Lane[], open: Unfolded): Lane[] =>
  lanes.map((l) => {
    if (l.state === "planned" && !open.planned) return { ...l, cards: l.cards.slice(0, FIRST_SHOWN) };
    if (l.state !== "done") return l;
    const versions = l.cards.filter((c) => !isEarlier(c));
    return {
      ...l,
      cards: [
        ...(open.versions ? versions : versions.slice(0, doneShown(versions.length))),
        ...(open.earlier ? l.cards.filter(isEarlier) : []),
      ],
    };
  });

/** The card the board starts on: the one selected before, else the first question, else the first card. */
export function startCard(lanes: readonly Lane[], selected: number | null): number | null {
  const all = lanes.flatMap((l) => l.cards);
  if (selected !== null && all.some((c) => c.id === selected)) return selected;
  return lanes.find((l) => l.state === "needsYou")?.cards[0]?.id ?? all[0]?.id ?? null;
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
 * The card typing `text` reaches: by number ("42", "#42") or by the start of a word in the title.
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
  const hit = (c: TaskCard) =>
    number
      ? String(c.id).startsWith(query)
      : c.title.toLowerCase().startsWith(query) || c.title.toLowerCase().includes(` ${query}`);
  return order.find(hit)?.id ?? null;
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

/** Nothing has been built yet: the first minutes of a factory. */
export const isFirstBoard = (factory: Pick<FactorySnapshot, "cards" | "versions" | "external">) =>
  factory.external === "none" &&
  factory.versions.length === 0 &&
  factory.cards.some((c) => c.state === "planned") &&
  factory.cards.every((c) => c.state === "planned" || isEarlier(c));

/** Delivered before the factory started: taken over from the project's history, so it has no version. */
export const isEarlier = (card: Pick<TaskCard, "state" | "version">) => card.state === "done" && card.version === null;

/** Decisions that wait for the person, oldest first. */
export const waitingDecisions = (factory: Pick<FactorySnapshot, "decisions">) =>
  factory.decisions.filter((d) => d.state === "waiting").sort((a, b) => a.askedMs - b.askedMs);

export const lead = (factory: Pick<FactorySnapshot, "members">) => factory.members.find((m) => m.role === "lead");

export const leadAway = (factory: Pick<FactorySnapshot, "members">) => lead(factory)?.state === "notAnswering";

/** People on a task now; the Lead watches over everything and is not counted. */
export const atWork = (factory: Pick<FactorySnapshot, "members">) =>
  factory.members.filter((m) => m.state === "working" && m.role !== "lead").length;

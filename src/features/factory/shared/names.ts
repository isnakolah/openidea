/**
 * What a task is called wherever a person reads: by its Jira key, by the pull request it reviews, or
 * by its number. The record and the agents keep `#53`; names are put in when it is drawn.
 */
import { tx, useTx } from "@/platform/i18n";
import type { FactorySnapshot, OwnWork, TaskCard } from "@/platform/ipc";
import { useFactory } from "../store";
import { ticketOf } from "./ticketSummary";

type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review" | "own">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;

interface Index {
  setAside: Known["setAside"];
  byId: ReadonlyMap<number, TaskCard>;
  /** The lowest number for each Jira key: that card has the key alone. */
  first: ReadonlyMap<string, number>;
}

/** A board asks for every card's name at once: its cards are gone through a single time. */
const indexes = new WeakMap<Known["cards"], Index>();

function indexOf(factory: Known): Index {
  const kept = indexes.get(factory.cards);
  if (kept?.setAside === factory.setAside) return kept;
  const byId = new Map<number, TaskCard>();
  const first = new Map<string, number>();
  for (const card of [...factory.cards, ...factory.setAside]) {
    byId.set(card.id, card);
    const key = !card.review && ticketOf(card)?.toUpperCase();
    if (key) first.set(key, Math.min(card.id, first.get(key) ?? card.id));
  }
  const index = { setAside: factory.setAside, byId, first };
  indexes.set(factory.cards, index);
  return index;
}

const ofStore = () => useFactory.getState().factory;

function ownName({ kind, branch, pullRequest }: OwnWork): string | null {
  const request = pullRequest === null ? null : tx`PR ${pullRequest}`;
  return kind === "pullRequest" ? (request ?? branch) : (branch ?? request);
}

/**
 * "PR 8768", "CRT-733" or "#53"; "CRT-733 #57" for a second card with the same key. Work of the
 * person's own that is no ticket goes by its branch or pull request.
 */
export function nameOf(card: Named, factory: Known | null | undefined = ofStore()): string {
  if (card.review) return tx`PR ${card.review.pullRequest}`;
  const key = ticketOf(card);
  if (!key) return (card.own && ownName(card.own)) || `#${card.id}`;
  const first = factory ? indexOf(factory).first.get(key.toUpperCase()) : undefined;
  return first !== undefined && first < card.id ? `${key} #${card.id}` : key;
}

/** For code that has only the number. A task that is not known stays "#53". */
export function taskName(id: number, factory: Known | null | undefined = ofStore()): string {
  const card = factory ? indexOf(factory).byId.get(id) : undefined;
  return card ? nameOf(card, factory) : `#${id}`;
}

/** `taskName`, read again when the card or the language changes. */
export function useTaskName(id: number): string {
  useTx();
  return useFactory((s) => taskName(id, s.factory));
}

/** "CRT-733 Refuse orders after closing". */
export const taskTitle = (card: Named & Pick<TaskCard, "title">, factory?: Known | null): string =>
  `${nameOf(card, factory)} ${card.title}`;

/** Code and headings, which stay as they are, or the number of a task. */
const NUMBERS = /(?:```|~~~)[\s\S]*?(?:```|~~~|(?![\s\S]))|`[^`\n]+`|^ {0,3}#{1,6}[ \t].*$|#(\d+)(?![\w/])/gm;
/** What before a number makes it part of something else: a word, an address, another tracker's number. */
const NOT_OURS = /(?:[\w/#&-]|\b(?:PR|pull request|merge request|issue|GitHub|GitLab) )$/i;

/**
 * "#53" of a known task in a plain sentence becomes its name. For tooltips, labels and notices, after
 * `worded` or `inOneVoice`: those know the factory's sentences by their numbers.
 */
export function withNames(text: string, factory: Known | null | undefined = ofStore()): string {
  if (!factory || !text.includes("#")) return text;
  return text.replace(NUMBERS, (found: string, id: string | undefined, at: number) => {
    if (id === undefined) return found;
    const before = text.slice(0, at);
    if (NOT_OURS.test(before)) return found;
    const name = taskName(Number(id), factory);
    // "CRT-733 #57" was put in before.
    return name.endsWith(` ${found}`) && before.endsWith(name.slice(0, -found.length)) ? found : name;
  });
}

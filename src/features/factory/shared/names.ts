/**
 * What a task is called wherever a person reads: by its Jira key, by the pull request it reviews, or
 * by its number. The record and the agents keep `#53`; names are put in when it is drawn.
 */
import { tx, useTx } from "@/platform/i18n";
import type { FactorySnapshot, OwnWork, TaskCard } from "@/platform/ipc";
import { withoutName } from "@/platform/titles";
import { useFactory } from "../store";
import { ticketOf } from "./ticketSummary";

export { withoutName };

type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review" | "own">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;

interface Index {
  setAside: Known["setAside"];
  byId: ReadonlyMap<number, TaskCard>;
}

/** A board asks for many names at once: its cards are gone through a single time. */
const indexes = new WeakMap<Known["cards"], Index>();

function indexOf(factory: Known): Index {
  const kept = indexes.get(factory.cards);
  if (kept?.setAside === factory.setAside) return kept;
  const byId = new Map([...factory.cards, ...factory.setAside].map((card) => [card.id, card]));
  const index = { setAside: factory.setAside, byId };
  indexes.set(factory.cards, index);
  return index;
}

const ofStore = () => useFactory.getState().factory;

function ownName({ kind, branch, pullRequest }: OwnWork): string | null {
  const request = pullRequest === null ? null : tx`PR ${pullRequest}`;
  return kind === "pullRequest" ? (request ?? branch) : (branch ?? request);
}

/**
 * "PR 8768", "CRT-733" or "#53". A Jira issue goes by its key and nothing else, also when several cards are for it:
 * their titles tell them apart. Work of the person's own that is no ticket goes by its branch or pull request.
 * The card says it all: no other card changes its name.
 */
export function nameOf(card: Named): string {
  if (card.review) return tx`PR ${card.review.pullRequest}`;
  return ticketOf(card) ?? ((card.own && ownName(card.own)) || `#${card.id}`);
}

/** For code that has only the number. A task that is not known stays "#53". */
export function taskName(id: number, factory: Known | null | undefined = ofStore()): string {
  const card = factory ? indexOf(factory).byId.get(id) : undefined;
  return card ? nameOf(card) : `#${id}`;
}

/** `taskName`, read again when the card or the language changes. */
export function useTaskName(id: number): string {
  useTx();
  return useFactory((s) => taskName(id, s.factory));
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The title where the name stands beside it; the name is not said a second time. */
export const titleBeside = (card: Named & Pick<TaskCard, "title">): string =>
  withoutName(nameOf(card), card.title) || card.title;

/** "CRT-733 Refuse orders after closing". */
export const taskTitle = (card: Named & Pick<TaskCard, "title">): string =>
  `${nameOf(card)} ${withoutName(nameOf(card), card.title)}`.trim();

/** A sentence about a task, led by its name unless the sentence has it. */
export const aboutTask = (name: string, sentence: string): string =>
  new RegExp(`(?:^|[^\\w-])${escaped(name)}(?![\\w-])`, "i").test(sentence) ? sentence : `${name} ${sentence}`;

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
  const put = new Set<string>();
  const named = text.replace(NUMBERS, (found: string, id: string | undefined, at: number) => {
    if (id === undefined || NOT_OURS.test(text.slice(0, at))) return found;
    const name = taskName(Number(id), factory);
    if (name !== found) put.add(name);
    return name;
  });
  // "CRT-733 #57" and "#57 (CRT-733)" said the key already.
  return [...put].reduce((said, name) => {
    const it = escaped(name);
    return said.replace(new RegExp(`((?:^|[^\\w-])${it}:?) (?:\\(${it}\\)|${it}(?![\\w-]))`, "g"), "$1");
  }, named);
}

/** Whether a text names the task itself, by its number or by its ticket; "#5" is not in "#52". */
export const namesTask = (text: string, task: number): boolean =>
  [`#${task}`, taskName(task)].some((name) => new RegExp(`(?:^|[^\\w-])${escaped(name)}(?![\\w-])`, "i").test(text));

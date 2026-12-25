/**
 * A decision of the Lead or the Factory in few words, with its reason. The record keeps these in the host's English
 * sentences; here they are taken apart by what they are about.
 */
import { t, tx as txNow } from "@/platform/i18n";
import type { LeadChange, TicketWork } from "@/platform/ipc";
import type { HistoryLine } from "../task/historyLines";
import { worded } from "./hostWords";
import { memberWord } from "./mentions";
import { askedFor } from "./onWord";

export interface Decided {
  by: "lead" | "factory" | "you";
  /** The record's sentence. */
  what: string;
  /** `null` for what the Factory only told. */
  change: LeadChange | null;
  /** The message that told it. */
  message: string | null;
  /** The line of the history that tells the same: the move of a ticket, with its marks. */
  step: HistoryLine | null;
  /** When the person took it back. */
  undoneMs: number | null;
  /** Only the Lead can take it back, and was asked to. */
  asked: boolean;
}

export const ASIDE = /^Set #\d+ aside$/;
export const BACK = /^Took #\d+ back$/;
export const MERGED = /^Pull request (\S+) was merged outside the factory$/;

// ------------------------------------------------------------------------------------- in words

/** Who made a change, by its words: for where the message that told it is not at hand. */
export const makerOf = ({ what }: Pick<LeadChange, "what">): Decided["by"] =>
  /^Linked [A-Z][A-Z0-9_]*-\d+ to /.test(what) ? "factory" : /^Put .+ back on /.test(what) ? "you" : "lead";

/** What a decision is about. */
export type Thing = { label: string; tip?: string } & (
  | { of: "branch" | "commits" | "conversation" }
  | { of: "pullRequest"; id: string }
  | { of: "ticket"; key: string }
  | { of: "task"; id: number }
  | { of: "model" }
);

/** Stands for the thing in a sentence of any language. */
export const THING = "\u0003";

export interface Said {
  /** With `THING` where the thing is named. */
  text: string;
  thing?: Thing;
  /** In a few words. */
  reason: string | null;
  /** What has no room in the line. */
  more: string[];
}

/** The host's reasons for a link, in the few words a line has room for. */
const SHORT: Readonly<Record<string, string>> = {
  "its name has the key": "name has the key",
  "its branch names it": "branch names it",
  "its title names it": "title names it",
  "its workflow is for it": "started for it",
  "its worktree is named after it": "worktree named after it",
  "the message names it": "message names it",
  "their messages name it": "messages name it",
  "named in its title": "named in the title",
  "named in its Jira card": "named in the card",
};

const WORDS = 4;
const LONGEST = 28;
/** Chinese has no spaces to count by, and a character is as wide as two letters. */
const LONGEST_HAN = 12;
const isShort = (text: string) =>
  /\p{Script=Han}/u.test(text)
    ? text.length <= LONGEST_HAN
    : text.length <= LONGEST && text.split(/\s+/).length <= WORDS;

/** "Ida Holm · feature/…" beside a link, "CRT-733 · Late orders…" beside a ticket: about the thing, not a reason. */
const ABOUT = " · ";
const called = (name: string) => memberWord(name.replace(/-(?=\d+$)/, " "));
const plain = (text: string) => text.replace(/\s+/g, " ").trim();

function thingOf(name: string, why: string): Thing | null {
  const [, conversation] = /^the conversation “(.+)”$/.exec(name) ?? [];
  const [, branch] = /^the branch `(.+)`$/.exec(name) ?? [];
  const [, commit] = /^the commit “(.+)”$/.exec(name) ?? [];
  const [, request] = /^pull request (\d+)$/.exec(name) ?? [];
  const [, commits] = /^(\d+) commits$/.exec(name) ?? [];
  const [who] = why.includes(ABOUT) ? why.split(ABOUT) : [];
  const tip = (title: string) => ({ tip: who ? `${title}\n${who}` : title });
  if (conversation) return { of: "conversation", label: conversation, ...tip(conversation) };
  if (branch) return { of: "branch", label: branch, ...tip(branch) };
  if (commit) return { of: "commits", label: commit, ...tip(commit) };
  if (commits)
    return { of: "commits", label: t("factory.ticketWork.commits", { count: Number(commits) }), ...tip(why) };
  if (request) return { of: "pullRequest", id: request, label: request, ...tip(why) };
  return null;
}

/** The act and what it is about; `why`: its reason in the record's words, `null` for one that says nothing. */
type Act = Pick<Said, "text" | "thing"> & { why?: string | null; more?: string };

const ACTS: readonly (readonly [
  RegExp,
  (found: readonly string[], change: LeadChange | null, tx: typeof txNow, own: boolean) => Act | null,
])[] = [
  [
    /^Linked [A-Z][A-Z0-9_]*-\d+ to (.+) \(([^()]+)\)$/,
    ([, name, why], change, tx) => {
      const thing = thingOf(name!, change?.why ?? "");
      if (!thing) return null;
      const text =
        thing.of === "branch"
          ? tx`Linked to branch ${THING}`
          : thing.of === "pullRequest"
            ? tx`Linked to pull request ${THING}`
            : thing.of === "conversation"
              ? tx`Linked to conversation ${THING}`
              : tx`Linked to ${THING}`;
      return { text, thing, why };
    },
  ],
  [
    /^Put (.+) back on [A-Z][A-Z0-9_]*-\d+$/,
    ([, name], change, tx) => {
      const thing = thingOf(name!, change?.why ?? "");
      if (!thing) return null;
      const text =
        thing.of === "pullRequest" ? tx`Linked again to pull request ${THING}` : tx`Linked again to ${THING}`;
      return { text, thing, why: null };
    },
  ],
  [
    /^Linked ([A-Z][A-Z0-9_]*-\d+)(?: \((.+)\))?$/,
    ([, key, because], change, tx) => {
      const [first, ...title] = (change?.why ?? "").split(ABOUT);
      const known = first === key && title.length > 0;
      const more = known ? undefined : change?.why;
      return {
        text: tx`Linked to ${THING}`,
        thing: { of: "ticket", key: key!, label: key!, ...(known && { tip: title.join(ABOUT) }) },
        ...(because ? { why: because, more } : { why: more ?? null }),
      };
    },
  ],
  [ASIDE, (_, change) => ({ text: worded("Set aside"), why: change?.why === "Set aside." ? null : change?.why })],
  [BACK, () => ({ text: worded("Taken back") })],
  [/^#\d+ marked done by you, through the Lead$/, (_found, _change, tx) => ({ text: tx("Marked done") })],
  [
    /^#\d+ moved from (.+) to (.+)$/,
    ([, from, to], _, tx) => {
      const [before, after] = [called(from!), called(to!)];
      return { text: tx`Handed from ${before} to ${after}` };
    },
  ],
  [
    /^Placed (\S+) in (.+)$/,
    ([, task, name], change, tx, own) => ({
      text: own ? tx`Placed in ${name}` : tx`Placed ${task} in ${name}`,
      why: change?.why || null,
    }),
  ],
  [
    /^(.+) goes on with #\d+$/,
    ([, name], _, tx) => {
      const who = called(name!);
      return { text: tx`Handed to ${who}` };
    },
  ],
  [
    /^(.+) uses (\S+)$/,
    ([, name, uses], change, tx) => {
      const who = called(name!);
      const before = change?.before;
      const thing: Thing = {
        of: "model",
        label: change?.after ?? uses!,
        ...(before && { tip: tx`Before: ${before}` }),
      };
      const model = THING;
      return { text: tx`${who} uses ${model}`, thing };
    },
  ],
  [/^Changed #\d+: (.+)$/, ([, fields]) => ({ text: worded(`Changed ${fields}.`).replace(/[.。]$/, "") })],
  [
    /^Added #(\d+) (.+)$/,
    ([, id, label], change, tx, own) => {
      const why = /^(?:It came up in #\d+|Part of the plan)\.$/.test(change?.why ?? "") ? null : change?.why;
      if (own) return { text: tx("Added this task"), why };
      return { text: tx`Added ${THING}`, thing: { of: "task", id: Number(id), label: label! }, why };
    },
  ],
  [/^Added a check to #\d+: (.+)$/, ([, text], _, tx) => ({ text: tx`Added a check: ${text}` })],
  [
    MERGED,
    ([, id], _, tx) => ({
      text: tx("Closed as done"),
      why: tx`pull request ${id} was merged`,
    }),
  ],
];

/** The one place that words a decision. What the Lead put in its own words stays in them. */
export function decisionWords(
  { what, change, message }: Pick<Decided, "what" | "change" | "message">,
  tx: typeof txNow = txNow,
): Said {
  const sentence = plain(what);
  let act: Act | null = null;
  for (const [pattern, says] of ACTS) {
    const found = pattern.exec(sentence);
    act = found && says(found, change, tx, message === null);
    if (act) break;
  }
  const { text, thing, why = change?.why, more } = act ?? { text: worded(sentence) };
  const asked = change && askedFor(change);
  const limit = change?.wouldAsk && worded(change.wouldAsk);
  const kept = [
    asked ? tx`You asked: “${asked.words}”` : "",
    more ? worded(more) : "",
    limit ? tx`Reaches you: ${limit}` : "",
  ];
  const because = why ? plain(why) : "";
  const known = SHORT[because];
  const reason = known ? tx(known) : because && worded(because).replace(/[.。]$/, "");
  // Merged outside: the only thing there is to say of it.
  const fits = !!known || isShort(reason) || MERGED.test(sentence);
  if (reason && !fits) kept.push(worded(because));
  return {
    text,
    ...(thing && { thing }),
    reason: reason && fits ? reason : asked ? tx("you asked") : null,
    more: kept.filter(Boolean),
  };
}

/** The sentence as plain text, for a label and for the box that writes about it. */
export const decisionText = ({ text, thing }: Pick<Said, "text" | "thing">): string =>
  text.replace(THING, () => thing?.label ?? "").replace(/\*\*|`/g, "");

// ------------------------------------------------------------------------------------- there and back

/** What the change linked; its id outlives the link. */
const taken = new Map<string, string>();

export function rememberWork(change: string, work: readonly TicketWork[]): void {
  const of = work.find((w) => w.change === change);
  if (of) taken.set(change, of.id);
}

/**
 * The work that can be linked again, which is all the engine takes back a second time. A conversation is named by a
 * number the record of its link does not have: only the window that took it off knows that.
 */
export function workToPutBack({ what, change }: Decided, work: readonly TicketWork[]): string | null {
  if (!change?.undone || !/^(?:Linked [A-Z][A-Z0-9_]*-\d+ to|Put) /.test(what)) return null;
  const branch = /the branch `(.+?)`/.exec(what)?.[1];
  const request = /pull request (\d+)/.exec(what)?.[1];
  const id =
    taken.get(change.id) ??
    (branch
      ? `branch:${branch}`
      : request
        ? `pullRequest:${request}`
        : /(?:the commit “|\d+ commits)/.test(what)
          ? "commits"
          : null);
  return id && !work.some((w) => w.id === id) ? id : null;
}

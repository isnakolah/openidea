/**
 * The factory's own sentences in the person's language. The backend writes them in English, into a record that also
 * the agents read; here they are found again by their template (`hostSentences.ts`) and said with the catalog's words.
 * What an agent or a person wrote matches no template and stays as it is, and so does a text of which only a part matches.
 */
import { formatMessage, t, tx, useI18n, type Catalog, type MessageParams } from "@/platform/i18n";
import { SENTENCES, WORDS, type Rule } from "./hostSentences";
import { memberWord } from "./mentions";

type Group = keyof typeof WORDS;
/** What a place takes, and its words in the person's language; `null`: it is something else, so the rule does not fit. */
interface Place {
  takes: string;
  say?: (value: string) => string | null;
}

const NUMBERS = [
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
const LINE = "[^\\n]+?";
const WORD = "[\\p{L}\\p{M}\\d'’.-]*";

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const wordOf = (group: Group, value: string) => fill(reader().words[group], value);
const joined = (parts: readonly string[]) => parts.join(t("factory.listComma"));
const itemsOf = (list: string) => list.split(/, | and /);
/** Every part said, or nothing. */
function each(parts: readonly string[], one: (part: string) => string | null, join = joined): string | null {
  const out: string[] = [];
  for (const part of parts) {
    const word = one(part);
    if (word === null) return null;
    out.push(word);
  }
  return join(out);
}

const number: Place = {
  takes: `\\d+|${NUMBERS.map((w) => `[${w[0]!.toUpperCase()}${w[0]}]${w.slice(1)}`).join("|")}`,
  say: (n) => String(/\d/.test(n) ? n : NUMBERS.indexOf(n.toLowerCase())),
};
const amount: Place = {
  takes: "\\$?\\d[\\d.,]*(?: GB| cores)?|\\d{4}-\\d{2}-\\d{2}|no limit|none",
  say: (value) => wordOf("value", value) ?? value,
};
const person: Place = {
  takes: `[Tt]he (?:team|Lead|Builder|Tester|Reviewer|Designer|Architect)|(?!(?:The|An?|This|That|These|It|Its|There|Nothing|Everything|Every|No|My|Your|Our) )[\\p{Lu}\\p{Lo}]${WORD}(?: [\\p{Lu}\\p{Lo}\\d]${WORD}){0,3}`,
  say: (who) => {
    if (who === "You") return tx("you");
    return memberWord(/^the team$/i.test(who) ? tx(who) : who.replace(/^the /i, ""));
  },
};
const free: Place = { takes: LINE };
/** Words of anybody, which may be the factory's own again. */
const words: Place = { takes: "[\\s\\S]+?", say: (text) => say(text) ?? text };
const branch: Place = {
  takes: "\\S+|[Ii]ts branch|[Tt]he default branch",
  say: (name) => wordOf("place", lowerFirst(name)) ?? name,
};
const one = (group: Group): Place => ({
  takes: LINE,
  say: (value) => wordOf(group, value) ?? wordOf(group, lowerFirst(value)),
});
const commas = (list: string) => list.split(", ");
const clauses = (parts: readonly string[]) => parts.join(t("factory.comma"));
const several = (group: Group): Place => ({
  takes: LINE,
  say: (list) => each(itemsOf(list), (part) => wordOf(group, part)),
});
const severalClauses = (group: Group): Place => ({
  takes: LINE,
  say: (list) => each(commas(list), (part) => wordOf(group, part), clauses),
});

/** The places of the templates, by name. One that is not here takes any words of one line. */
const PLACES: Record<string, Place> = {
  n: number,
  m: number,
  count: number,
  id: { takes: "\\d+" },
  added: { takes: "\\d+" },
  removed: { takes: "\\d+" },
  key: { takes: "[A-Z][A-Z0-9_]*-\\d+" },
  date: { takes: "\\d{4}-\\d{2}-\\d{2}" },
  commit: { takes: "[0-9a-f]+" },
  name: { takes: "[\\w-]+" },
  url: { takes: "\\S+" },
  path: { takes: "[^`\\s]+" },
  model: { takes: "[a-z][\\w.\\[\\]-]*(?:, \\w+)?" },
  status: { takes: "\\p{Lu}[^.:·\\n]{0,30}?" },
  check: { takes: "[^.:,\\n]{1,40}?" },
  a: amount,
  b: amount,
  c: amount,
  from: amount,
  to: amount,
  who: person,
  whom: person,
  tasks: { takes: "#\\d+(?:, #\\d+)*(?: and #\\d+)?", say: (list) => joined(itemsOf(list)) },
  files: { takes: LINE, say: (list) => joined(itemsOf(list)) },
  titles: { takes: LINE, say: (list) => joined(list.split(" and ")) },
  others: { takes: LINE, say: (list) => each(commas(list), say) },
  why: words,
  note: words,
  /** Only the factory's own words. */
  known: { takes: "[\\s\\S]+?", say: (text) => say(text) },
  text: { takes: LINE, say: (text) => wordOf("level", text) ?? text },
  branch,
  target: { takes: LINE, say: (name) => wordOf("place", name) ?? name },
  counts: severalClauses("count"),
  difference: severalClauses("difference"),
  fields: several("field"),
  findings: several("finding"),
  limit: one("limit"),
  action: one("action"),
  reason: one("reason"),
  step: one("step"),
  section: one("section"),
  vote: one("vote"),
  row: one("row"),
};

interface Template {
  pattern: RegExp;
  places: string[];
  /** The translation, with the same places. */
  said: string;
  literal: number;
}

interface Reader {
  texts: Catalog;
  messages: Catalog;
  locale: string;
  sentences: Template[];
  words: Record<Group, Template[]>;
  known: Map<string, string>;
}

const MOST_KNOWN = 5000;
let current: Reader | null = null;

/** The rules the language has words for; the ones with the most words of their own come first. */
function templates(rules: readonly Rule[], texts: Catalog, messages: Catalog): Template[] {
  return rules
    .flatMap((rule): Template[] => {
      const [key, pattern] = typeof rule === "string" ? [rule, rule] : rule;
      const said = (key.startsWith("factory.") ? messages : texts)[key];
      if (said === undefined) return [];
      const places: string[] = [];
      const source = pattern
        .split(/(\{\w+\}|<[^<>]*\|[^<>]*>)/)
        .map((part) => {
          if (part.startsWith("<")) return `(?:${part.slice(1, -1)})`;
          const name = /^\{(\w+)\}$/.exec(part)?.[1];
          if (!name) return part.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
          places.push(name);
          return `(${(PLACES[name] ?? free).takes})`;
        })
        .join("");
      const literal = pattern.replace(/\{\w+\}/g, "").length;
      return [{ pattern: new RegExp(`^${source}$`, "u"), places, said, literal }];
    })
    .sort((a, b) => b.literal - a.literal);
}

function reader(): Reader {
  const { locale, texts, messages } = useI18n.getState();
  if (current?.texts === texts && current.messages === messages) return current;
  const groups = Object.entries(WORDS).map(([group, rules]) => [group, templates(rules, texts, messages)]);
  current = {
    texts,
    messages,
    locale,
    sentences: templates(SENTENCES, texts, messages),
    words: Object.fromEntries(groups) as Record<Group, Template[]>,
    known: new Map(),
  };
  return current;
}

const HAN = "\\p{Script=Han}";
/** Marks around a value, for the space between Chinese and Latin letters. */
const [OPEN, CLOSE] = ["\u0001", "\u0002"];
const SPACES: [RegExp, string][] = [
  [new RegExp(`(${HAN})${OPEN}(?=[\\p{Script=Latin}\\d])`, "gu"), "$1 "],
  [new RegExp(`([\\p{Script=Latin}\\d])${CLOSE}(?=${HAN})`, "gu"), "$1 "],
  [new RegExp(`(${HAN}) ${OPEN}(?=${HAN})`, "gu"), "$1"],
  [new RegExp(`(${HAN})${CLOSE} (?=${HAN})`, "gu"), "$1"],
  [new RegExp(`[${OPEN}${CLOSE}]`, "g"), ""],
];

/** The text by the first rule that fits it. */
function fill(rules: readonly Template[], text: string): string | null {
  next: for (const { pattern, places, said } of rules) {
    const m = pattern.exec(text);
    if (!m) continue;
    const params: MessageParams = {};
    for (const [i, name] of places.entries()) {
      const value = m[i + 1]!;
      const say = PLACES[name]?.say;
      const word = say ? say(value) : value;
      if (word === null) continue next;
      params[name] = OPEN + word + CLOSE;
    }
    const out = formatMessage(said, params, reader().locale);
    return SPACES.reduce((all, [from, to]) => all.replace(from, to), out);
  }
  return null;
}

/** A sentence, whether or not it ends with its full stop here. */
function sentence(text: string): string | null {
  const { sentences } = reader();
  const as = fill(sentences, text);
  if (as !== null) return as;
  if (!text.endsWith(".")) return fill(sentences, `${text}.`)?.replace(/[.。]$/, "") ?? null;
  const open = fill(sentences, text.slice(0, -1));
  return open && open + (new RegExp(HAN, "u").test(open) ? "。" : ".");
}

/** Answers that somebody's own remark may follow. */
const ANSWERS = [
  "Approved for this attempt.",
  "Approved until handoff.",
  "Approved for this task.",
  "Declined.",
  "Allowed, for this task only.",
  "I have asked the person. Until then, go on without it.",
];

const follows = (before: string, next: string) => before + (/[。？！：]$/.test(before) ? "" : " ") + next;

/** Several sentences, when each of them is the factory's. */
function sentences(text: string): string | null {
  const answer = ANSWERS.find((a) => text.startsWith(`${a} `));
  const first = answer && sentence(answer);
  if (first) return follows(first, worded(text.slice(answer.length + 1)));
  const parts = text.split(/([.?!…])\s+/);
  const all: string[] = [];
  for (let i = 0; i < parts.length; i += 2) all.push(parts[i]! + (parts[i + 1] ?? ""));
  if (all.length < 2 || all.length > 12) return null;
  const from = (at: number): string | null => {
    for (let to = at === 0 ? all.length - 1 : all.length; to > at; to--) {
      const head = sentence(all.slice(at, to).join(" "));
      if (head === null) continue;
      if (to === all.length) return head;
      const rest = from(to);
      if (rest !== null) return follows(head, rest);
    }
    return null;
  };
  return from(0);
}

/** "PR 8768 · 1 approval · build running", "Set aside · why": the first or all the others are the factory's. */
function parts(text: string): string | null {
  const [head, ...rest] = text.split(" · ");
  if (!rest.length) return null;
  const { line } = reader().words;
  const first = say(head!);
  const others = rest.map((part) => fill(line, part) ?? say(part));
  if (first === null && others.includes(null)) return null;
  return [first ?? head, ...others.map((other, i) => other ?? rest[i])].join(" · ");
}

/** Paragraphs of the factory with lists of what others wrote. */
function paragraphs(text: string): string | null {
  const lines = text.split("\n");
  if (lines.length < 2) return null;
  let met = false;
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*(?:$|[-*•] )/.test(line)) {
      out.push(line);
      continue;
    }
    const said = say(line);
    if (said === null) return null;
    met = true;
    out.push(said);
  }
  return met ? out.join("\n") : null;
}

function say(text: string): string | null {
  return (
    sentence(text) ??
    paragraphs(text) ??
    sentences(text) ??
    parts(text) ??
    each(commas(text), (part) => wordOf("limits", part), clauses)
  );
}

/** A text of the board in the person's language, if the factory itself said it; else as it is. */
export function worded(text: string): string {
  if (useI18n.getState().locale === "en" || !/[A-Za-z]/.test(text)) return text;
  const { known } = reader();
  const before = known.get(text);
  if (before !== undefined) return before;
  const said = say(text) ?? text;
  if (known.size >= MOST_KNOWN) known.clear();
  known.set(text, said);
  return said;
}

/** Sentences that follow each other, each as `worded` says it. */
export const wordedAll = (...texts: readonly (string | null | undefined)[]): string =>
  texts.flatMap((text) => (text ? [worded(text)] : [])).reduce((all, text) => (all ? follows(all, text) : text), "");

/** A line of what a change replaced: "Priority: High". */
export function wordedRow(line: string): string {
  if (useI18n.getState().locale === "en") return line;
  return wordOf("change", line) ?? worded(line);
}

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
const SENTENCE = "(?:(?!\\. )[^\\n])+?";
/** A path, which may have spaces in it, but not the full stop after it. */
const FOLDER = "(?:(?!\\. )[^\\n])*?[^\\n.]";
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
  takes: `[Tt]he (?:team|Lead|Builder|Tester|Reviewer|Designer|Architect|Committer)|(?!(?:The|An?|This|That|These|It|Its|There|Nothing|Everything|Every|No|My|Your|Our) )[\\p{Lu}\\p{Lo}]${WORD}(?: [\\p{Lu}\\p{Lo}\\d]${WORD}){0,3}`,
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
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** By its number. */
const month: Place = {
  takes: MONTHS.map((m) => `${m}[a-z]*`).join("|"),
  say: (name) => String(MONTHS.indexOf(name.slice(0, 3)) + 1),
};
/** The commas inside quotation marks belong to a title. */
const unquoted = (list: string) => list.split(/, (?![^“”]*”)/);
const clauses = (parts: readonly string[]) => parts.join(t("factory.comma"));
const several = (group: Group): Place => ({
  takes: LINE,
  say: (list) => each(itemsOf(list), (part) => wordOf(group, part)),
});
const severalClauses = (group: Group): Place => ({
  takes: LINE,
  say: (list) => each(commas(list), (part) => wordOf(group, part), clauses),
});

/** A file's name: a word with a dot or a slash in it, so that no plain words are taken for one. */
const FILE = "[^\\s`,]*[./][^\\s`,]*[^\\s`,.]|(?:Make|Docker|Gem|Rake|Jenkins)file";
const SIZE = "\\d[\\d.]* [KM]B";

/** The places of the templates, by name. One that is not here takes any words of one line. */
const PLACES: Record<string, Place> = {
  n: number,
  m: number,
  count: number,
  id: { takes: "\\d+" },
  added: { takes: "\\d+" },
  removed: { takes: "\\d+" },
  key: { takes: "[A-Z][A-Z0-9_]*-\\d+" },
  /** One the project describes itself keeps its own name. */
  kindName: { takes: "[^”\\n]+", say: (title) => wordOf("kind", title) ?? title },
  kindBefore: { takes: "[^”\\n]+", say: (title) => wordOf("kind", title) ?? title },
  date: { takes: "\\d{4}-\\d{2}-\\d{2}" },
  commit: { takes: "[0-9a-f]+" },
  /** A repository's may have dots in it. */
  name: { takes: "[\\w-]+(?:\\.[\\w-]+)*" },
  url: { takes: "\\S+" },
  path: { takes: "[^`\\s]+" },
  model: { takes: "[a-z][\\w.\\[\\]-]*(?:, \\w+)?" },
  status: { takes: "\\p{Lu}[^.:·\\n]{0,30}?" },
  check: { takes: "[^.:,\\n]{1,40}?" },
  /** "150k". */
  tokens: { takes: "\\d+(?:\\.\\d+)?[kM]?" },
  a: amount,
  b: amount,
  c: amount,
  from: amount,
  to: amount,
  who: person,
  whom: person,
  tasks: { takes: "#\\d+(?:, #\\d+)*(?: and #\\d+)?", say: (list) => joined(itemsOf(list)) },
  files: { takes: LINE, say: (list) => joined(itemsOf(list)) },
  /** Names, up to the end of the sentence: another one may follow. */
  names: { takes: SENTENCE, say: (list) => joined(itemsOf(list)) },
  tools: { takes: SENTENCE, say: (list) => joined(itemsOf(list)) },
  project: { takes: SENTENCE, say: (name) => wordOf("place", name) ?? name },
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
  task: { takes: "[A-Z][A-Z0-9_]*-\\d+|#\\d+" },
  file: { takes: FILE },
  /** One file, two, or how many. */
  changed: {
    takes: `(?:${FILE})(?: and (?:${FILE}))?|\\d+ files?`,
    say: (list) => wordOf("files", list) ?? joined(itemsOf(list)),
  },
  held: { takes: LINE, say: (list) => each(itemsOf(list), (part) => wordOf("held", part)) },
  secret: one("secret"),
  /** How a command ended. */
  how: one("how"),
  /** What Git, a hook or an agent printed. The host has masked it already; it is shown as it came, never looked into. */
  output: { takes: "[\\s\\S]+?" },
  /** Why a start stays as it is: also what left the project is said here. */
  undone: { takes: LINE, say: (what) => wordOf("undone", what) ?? say(what) ?? what },
  folder: { takes: FOLDER },
  place: { takes: FOLDER },
  /** What Git is in the middle of. */
  operation: { takes: "[\\w-]+", say: (name) => wordOf("operation", name) ?? name },
  /** Why a module does not run in a worktree; what a build printed may follow. */
  unfit: { takes: "[\\s\\S]+?", say: (why) => wordOf("unfit", why) ?? say(why) ?? why },
  /** Where one of two joined cards comes from. The first may be two joined cards itself. */
  first: { takes: "[^\\n]+", say: (origin) => say(origin) ?? origin },
  second: { takes: LINE, say: (origin) => say(origin) ?? origin },
  /** Why a copy could not be saved: the factory's reason, or what Git said. */
  unsaved: { takes: "(?:(?!\\. )[\\s\\S])+?", say: (why) => wordOf("unsaved", why) ?? why },
  size: { takes: SIZE },
  limitSize: { takes: SIZE },
  /** What a folder or a file is called in `.gitignore`; "it." is none. */
  pattern: { takes: "\\S*[./*]\\S*[^\\s.]|\\S*[/*]" },
  /** A rule, which may have several lines. */
  said: { takes: "[\\s\\S]+?" },
  /** The name of a test, not a sentence about one. */
  test: { takes: "\\S*[\\w)][._:/#]\\S+|\\w+_\\w+" },
  /** Something on a page, by its role and name: button “Save”. */
  control: { takes: "[\\w-]+ “[^”\\n]*”" },
  roles: {
    takes: "(?:Builder|Tester|Designer|Architect|Reviewer|Specialist|Committer|Lead)s",
    say: (role) => memberWord(role.slice(0, -1)),
  },
  agent: { takes: "\\p{Lu}\\w+(?: \\p{Lu}\\w+)?" },
  month,
  until: month,
  span: { takes: LINE, say: (days) => wordOf("span", days) ?? days },
  day: { takes: LINE, say: (day) => wordOf("span", day) ?? day },
  time: one("duration"),
  often: one("often"),
  effort: one("effort"),
  /** What a look back proposes, and what that changed: only the factory's own words. */
  proposal: { takes: "[\\s\\S]+?", say: (title) => wordOf("proposal", title) },
  effect: { takes: SENTENCE, say: (what) => wordOf("effect", what) },
  proposed: { takes: "[\\s\\S]+?", say: (list) => list.split("\n").map(proposedLine).join("\n") },
  /** The names in it may have commas and "and" of their own. */
  work: {
    takes: LINE,
    say: (list) =>
      each(
        list.split(/(?:, | and )(?=the (?:conversation|commit) “|the branch `|pull request \d|\d+ commits)/),
        (part) => wordOf("work", part),
      ),
  },
  tracker: { takes: "\\p{Lu}[\\w.]*(?: \\p{Lu}[\\w.]*)?" },
};

/** "- Build with high effort: 3 of 4 …": the title may have a colon of its own, the reason has none. */
function proposedLine(line: string): string {
  const at = line.lastIndexOf(": ");
  if (!line.startsWith("- ") || at < 0) return line;
  const title = wordOf("proposal", line.slice(2, at));
  return title === null ? line : `- ${t("factory.host.row", { row: title, text: worded(line.slice(at + 2)) })}`;
}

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
  "Shorter, please.",
  "Plainer words, please.",
  "More detail, please.",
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

/** "Builder 1 is busy on #4, Builder 2 is not answering." */
function reasons(text: string): string | null {
  const all = commas(text);
  return all.length > 1 ? each(all, say, clauses) : null;
}

/** Why commits failed, which may be what a hook printed, and on the last line what is left of them. */
function withRest(text: string): string | null {
  const at = text.lastIndexOf("\n");
  const rest = at > 0 ? wordOf("rest", text.slice(at + 1)) : null;
  return rest && `${worded(text.slice(0, at))}\n${rest}`;
}

const BEGUN = " There is work on it already: ";
/** What is to be reached, in anybody's words, and after it what the factory found on the ticket. */
function withBegun(text: string): string | null {
  const at = text.lastIndexOf(BEGUN);
  const begun = at > 0 ? sentence(text.slice(at + 1)) : null;
  return begun && follows(worded(text.slice(0, at)), begun);
}

function say(text: string): string | null {
  return (
    withRest(text) ??
    withBegun(text) ??
    sentence(text) ??
    paragraphs(text) ??
    sentences(text) ??
    parts(text) ??
    each(commas(text), (part) => wordOf("limits", part), clauses) ??
    each(commas(text), (part) => wordOf("own", part), clauses) ??
    each(unquoted(text), (part) => wordOf("origin", part), clauses) ??
    reasons(text) ??
    wordOf("proof", text) ??
    wordOf("refusal", text)
  );
}

/** Records and hosts of versions before call the processor "CPU". */
const CPU = /(^|\b(?:Raise|limits:.*?) )CPU(?= (?:passed \d|reached its limit|is at \d|needs at least|from ))/;

/** Built is called by its name only; the record says "shelf" as well. */
const SHELF = / is on the Built shelf\. (?=#\d+ built it\.?$|Rename this folder\.?$)/;

/** A text of the board in the person's language, if the factory itself said it; else as it is. */
export function worded(text: string): string {
  if (useI18n.getState().locale === "en")
    return text.replace(CPU, (_, start) => `${start}${start ? "p" : "P"}rocessor`).replace(SHELF, " is in Built. ");
  if (!/[A-Za-z]/.test(text)) return text;
  const { known } = reader();
  const before = known.get(text);
  if (before !== undefined) return before;
  const said = say(text) ?? text;
  if (known.size >= MOST_KNOWN) known.clear();
  known.set(text, said);
  return said;
}

/** A few words of one kind, which `worded` leaves because as a whole text they may be somebody's own: "In the text". */
export function wordedAs(kind: "found" | "skillNote" | "proposal", text: string): string {
  const said = worded(text);
  return said !== text || useI18n.getState().locale === "en" ? said : (wordOf(kind, text) ?? text);
}

/** What an access lets somebody do: "Edit", "run". One the factory does not know stays as it is written. */
export function wordedAction(action: string): string {
  if (useI18n.getState().locale === "en") return action;
  const said = wordOf("action", lowerFirst(action));
  if (said === null) return action;
  return action === lowerFirst(action) ? said : said.charAt(0).toUpperCase() + said.slice(1);
}

/** Sentences that follow each other, each as `worded` says it. */
export const wordedAll = (...texts: readonly (string | null | undefined)[]): string =>
  texts.flatMap((text) => (text ? [worded(text)] : [])).reduce((all, text) => (all ? follows(all, text) : text), "");

/** A line of what a change replaced: "Priority: High". */
export function wordedRow(line: string): string {
  if (useI18n.getState().locale === "en") return line;
  return wordOf("change", line) ?? worded(line);
}

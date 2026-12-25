/** What a rule is called, who decided it and when, and what changing it means. */
import { t, tx, useI18n } from "@/platform/i18n";
import type { FactoryAction, HealthMeasure, HealthRule, RuleGroup } from "@/platform/ipc";
import { clock, daysAgo, now } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { weekday } from "../healthNumbers";
import { ruleNameOf, ruleTitle } from "../healthWords";

export const MOST_CHARACTERS = 1200;

export const GROUPS: readonly (readonly [RuleGroup, string])[] = [
  ["work", "How the team works"],
  ["report", "How it reports to you"],
  ["hands", "What it must not touch"],
];

export const groupOf = ({ group, about }: HealthRule): RuleGroup =>
  group ?? (about?.type === "asked" ? "hands" : "work");

/** The exact words agents read. */
export const textOf = (rule: HealthRule): string => rule.text ?? ruleTitle(rule);

const FIRST = 6;
const LONGEST = 48;

/** The first words of `text` and what follows them; code is not cut in two. */
function begun(text: string): [string, string] {
  const line = text.replace(/\s+/g, " ").trim();
  const words = line.split(" ");
  let count = Math.min(FIRST, words.length);
  const first = () => words.slice(0, count).join(" ");
  while (count < words.length && first().split("`").length % 2 === 0) count++;
  while (count > 1 && first().length > LONGEST && !first().includes("`")) count--;
  let name = first();
  // A language without spaces has one long word.
  if (name.length > LONGEST && !name.includes("`")) name = name.slice(0, LONGEST);
  if (name.length >= line.length) return [line.replaceAll("`", ""), ""];
  return [`${name.replaceAll("`", "").replace(/[\s.,;:!?]+$/, "")}…`, line.slice(name.length).trim()];
}

/** What a rule goes by and what its line goes on with. One of an earlier version has no name of its own. */
export function namesOf(rule: HealthRule): { name: string; line: string } {
  const text = worded(textOf(rule));
  if (rule.name) return { name: worded(rule.name), line: text };
  if (rule.about) return { name: ruleNameOf(rule.about), line: text };
  const [name, line] = begun(text);
  return { name, line };
}

const MINUTE = 60_000;

/** "18 December", with the year when it is another one. */
function date(ms: number): string {
  const { locale } = useI18n.getState();
  const sameYear = new Date(ms).getFullYear() === new Date(now()).getFullYear();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
    day: "numeric",
    month: "long",
    ...(!sameYear && { year: "numeric" }),
  }).format(ms);
}

const dayName = (ms: number) => (daysAgo(ms) < 7 ? weekday(ms, "long") : date(ms));

/** At the end of a row: "today, 09:12", "yesterday, 16:20", "Monday", "18 December". */
export function dated(ms: number): string {
  const ago = daysAgo(ms);
  if (ago <= 0) return tx`today, ${clock(ms)}`;
  return ago === 1 ? tx`yesterday, ${clock(ms)}` : dayName(ms);
}

/** In a sentence: "just now", "today at 09:12", "yesterday at 16:20", "on Monday". */
export function saidWhen(ms: number): string {
  const ago = daysAgo(ms);
  if (now() - ms < MINUTE) return tx("just now");
  if (ago <= 0) return tx`today at ${clock(ms)}`;
  return ago === 1 ? tx`yesterday at ${clock(ms)}` : t("factory.rules.on", { day: dayName(ms) });
}

/** When its words became what they are; `null` when nobody wrote that down. */
export const changedAt = ({ rewordedMs, atMs }: HealthRule): number | null => {
  const ms = rewordedMs ?? atMs;
  return ms > 0 ? ms : null;
};

function decided(rule: HealthRule): string {
  const ms = changedAt(rule);
  if (ms === null) return "";
  const when = saidWhen(ms);
  if (rule.rewordedMs) return tx`You changed the wording ${when}.`;
  if (rule.by === "Lead") return tx`The Lead decided it ${when}.`;
  if (rule.by !== "You") return tx`The team wrote it down ${when}.`;
  return rule.suggestedBy ? tx`You approved it ${when}; the Lead suggested it.` : tx`You decided it ${when}.`;
}

function ran({ ranUnder, rewordedMs }: HealthRule): string {
  if (ranUnder == null) return "";
  if (ranUnder > 0) return t("factory.rules.ran", { count: ranUnder });
  return rewordedMs ? tx("No task has run under the new wording yet.") : tx("No task has run under it yet.");
}

const counted = ({ ms, of }: HealthMeasure) => ms !== null || of > 0;
/** There is something on both sides to compare. */
export const comparable = ({ before, since }: HealthRule) => counted(before) && counted(since);

/** Who decided it and when, and how many tasks ran under it where no numbers say that. */
export function historyOf(rule: HealthRule): string {
  const parts = [decided(rule), comparable(rule) ? "" : ran(rule)].filter(Boolean);
  // A full stop of Chinese or Japanese holds its own space.
  return parts.join(parts[0]?.endsWith("。") ? "" : " ");
}

/** The change is a setting of the factory: its words only say so to the agents. */
export const isSetting = ({ source, about }: HealthRule): boolean =>
  source === "change" &&
  (about?.type === "asked" ||
    about?.type === "waiting" ||
    about?.type === "leftOut" ||
    (about?.type === "sentBack" && about.skill !== null));

/** Each kind of rule is taken out the way it came in. */
export function removing({ id, source }: HealthRule): FactoryAction {
  if (source === "change") return { type: "undoChange", change: id };
  if (source === "proposal") return { type: "answerProposal", proposal: id, approve: false };
  return { type: "forgetLesson", lesson: id };
}

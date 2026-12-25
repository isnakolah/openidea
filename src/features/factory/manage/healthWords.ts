/** What Health says about each kind of pattern, repair and rule: the host sends what they are and their values. */
import { t, tx, useI18n } from "@/platform/i18n";
import type {
  HealthAbout,
  HealthFixKind,
  HealthRepair,
  HealthRepairKind,
  HealthRule,
  HealthSuggestion,
} from "@/platform/ipc";
import { capital, day, duration, now, when } from "../shared/format";
import { wordedAction } from "../shared/hostWords";
import { dayStart, often, waited, weekday, type HealthTone } from "./healthNumbers";
import { MANY, ROLES } from "./team";

export const LOOKS: Record<HealthAbout["type"], { icon: string; tone: HealthTone }> = {
  sameFailure: { icon: "undo", tone: "danger" },
  sentBack: { icon: "undo", tone: "danger" },
  stopped: { icon: "restart", tone: "danger" },
  tool: { icon: "restart", tone: "danger" },
  waiting: { icon: "hourglass", tone: "info" },
  asked: { icon: "lock", tone: "warning" },
  refused: { icon: "lock", tone: "warning" },
  leftOut: { icon: "undo", tone: "info" },
};

export const YES: Record<HealthFixKind, string> = {
  check: "Add the Check",
  rule: "Add the Rule",
  member: "Add One",
  access: "Allow It",
  skill: "Turn It Off",
  ignore: "Add to .gitignore",
};

/** What removing a rule means for the work that comes. */
export function removedOf({ about }: HealthRule): string {
  if (about?.type === "asked") return tx("You are asked again from now on.");
  if (about?.type === "waiting") return tx("The team is as it was before.");
  if (about?.type === "sentBack" && about.skill !== null) return tx("The skill is turned on again.");
  if (about?.type === "leftOut") return tx("It is not added to .gitignore any more.");
  return tx("It no longer applies to new tasks.");
}

const FEW = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** A small number in a sentence: a word in English, a figure elsewhere. */
const few = (n: number) => (useI18n.getState().locale === "en" ? FEW[n] : undefined) ?? String(n);

/** Paths in a sentence, each as code. */
const places = (paths: readonly string[]) => paths.map((p) => `\`${p}\``).join(", ");
const sentence = (text: string) => (/[.!?…。！？]$/.test(text) ? text : `${text}.`);
/** Two sentences; a full stop of Chinese or Japanese holds its own space. */
const both = (first: string, second: string) => `${first}${first.endsWith("。") ? "" : " "}${second}`;
const isEdit = (action: string) => action.toLowerCase() === "edit";
/** Without the capital it began a sentence with; a name keeps its own. */
const doing = (text: string) =>
  wordedAction(/^[A-Z][a-z]*(\s|$)/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);

export function titleOf(about: HealthAbout): string {
  switch (about.type) {
    case "sameFailure":
      return tx("Sent back for the same reason");
    case "sentBack":
      return tx("Tasks come back more than once");
    case "stopped":
      return tx("Agents stop in the middle of their work");
    case "waiting": {
      if (about.role === "architect") return tx("Work waits for an Architect");
      const role = tx(ROLES[about.role]);
      return about.role === "tester" ? tx`Finished work waits for a ${role}` : tx`Work waits for a ${role}`;
    }
    case "asked":
      return tx("Asks you for the same permission");
    case "refused":
      return tx("Asks again for what was declined");
    case "tool":
      return tx("The same tool keeps failing");
    case "leftOut":
      return tx("Left out of every commit");
  }
}

/** "To edit files under `flows/`." */
function wanted(action: string, target: string): string {
  if (isEdit(action) && target.endsWith("/**")) return tx`To edit files under \`${target.slice(0, -2)}\`.`;
  return isEdit(action) ? tx`To edit \`${target}\`.` : tx`To ${doing(action)} \`${target}\`.`;
}

function whyWaiting({ role, count, days, most }: Extract<HealthAbout, { type: "waiting" }>, tasks: number): string {
  const [one, many] = [tx(ROLES[role]), tx(MANY[role])];
  if (role !== "tester" || most < 2)
    return count === 1
      ? tx`There is one ${one}, and ${few(tasks)} tasks waited until it was free.`
      : tx`There are ${few(count)} ${many}, and ${few(tasks)} tasks waited until one was free.`;
  if (count === 1)
    return days === 1
      ? tx`There is one ${one}, and on one day ${few(most)} tasks reached testing at once.`
      : tx`There is one ${one}, and on ${few(days)} days ${few(most)} tasks reached testing at once.`;
  return days === 1
    ? tx`There are ${few(count)} ${many}, and on one day ${few(most)} tasks reached testing at once.`
    : tx`There are ${few(count)} ${many}, and on ${few(days)} days ${few(most)} tasks reached testing at once.`;
}

export function causeOf({ about, tasks }: Pick<HealthSuggestion, "about" | "tasks">): string {
  switch (about.type) {
    case "sameFailure":
      return sentence(about.said);
    case "sentBack":
      return tx("Each of them came back at least twice. Repairing one thing left another.");
    case "stopped": {
      const [silent, stuck] = [often(about.silent), often(about.stuck)];
      if (!about.stuck) return tx`An agent fell silent and was started again ${silent}.`;
      if (!about.silent) return tx`An agent got stuck ${stuck}.`;
      return tx`An agent fell silent and was started again ${silent}, and got stuck ${stuck}.`;
    }
    case "waiting":
      return whyWaiting(about, tasks.length);
    case "asked":
      return both(wanted(about.action, about.target), tx("You allowed it every time."));
    case "refused":
      return both(wanted(about.action, about.target), tx("It was declined every time, and each new agent asks again."));
    case "tool":
      return both(tx("Checks could not be run, although nothing was wrong with the work."), sentence(about.what));
    case "leftOut":
      return about.pattern.endsWith("/")
        ? tx`Files land in \`${about.pattern}\` again and again. The Committer leaves them out each time, and they show as changes in every worktree.`
        : tx`Files like \`${about.pattern}\` come up again and again. The Committer leaves them out each time, and they show as changes in every worktree.`;
  }
}

function oneMore(count: number, role: string): string {
  if (count === 1) return tx`Add a second ${role}.`;
  if (count === 2) return tx`Add a third ${role}.`;
  if (count === 3) return tx`Add a fourth ${role}.`;
  return count === 4 ? tx`Add a fifth ${role}.` : tx`Add a sixth ${role}.`;
}

/** The one change a yes makes. */
export function proposalOf(about: HealthAbout): string {
  switch (about.type) {
    case "sameFailure": {
      const { check, paths, known } = about;
      const at = places(paths);
      if (!known)
        return paths.length
          ? tx`Add a check to every new task in ${at}: “${check}”.`
          : tx`Add a check to every new task: “${check}”.`;
      return paths.length
        ? tx`Tell whoever starts a task in ${at} to make sure of this before handing over: “${check}”.`
        : tx`Tell whoever starts a task to make sure of this before handing over: “${check}”.`;
    }
    case "sentBack":
      return about.skill === null
        ? tx("Tell whoever builds to run every check before handing over, also after a repair.")
        : tx`Turn off the skill \`${about.skill}\`: all of them worked with it, and none of the ${about.passed} that passed at once did.`;
    case "stopped":
      return about.last === null
        ? tx("Tell every agent to run long builds and tests in parts.")
        : tx`Tell whoever starts a task what the others got stuck on, and that #${about.last} shows a way.`;
    case "waiting":
      return oneMore(about.count, tx(ROLES[about.role]));
    case "asked": {
      const [who, { action, target }] = [tx(MANY[about.role]), about];
      return isEdit(action)
        ? tx`Let ${who} edit \`${target}\` without asking.`
        : tx`Let ${who} ${doing(action)} \`${target}\` without asking.`;
    }
    case "refused":
      return tx("Tell every agent when it starts, so that it takes another way at once.");
    case "tool":
      return tx("Tell whoever starts a task to look at this first.");
    case "leftOut":
      return tx`Add \`${about.pattern}\` to \`.gitignore\`, as its own commit with the next task.`;
  }
}

/** What a yes puts in place, word for word where agents read it: the second line of a row and the marked block. */
export function wordsOf({ about, told }: Pick<HealthSuggestion, "about" | "told">): string {
  if (told !== null) return sentence(told);
  switch (about.type) {
    case "sameFailure":
      return sentence(about.check);
    case "waiting": {
      const [more, many] = [capital(few(about.count + 1)), tx(MANY[about.role])];
      return about.count === 1
        ? tx`${more} ${many} can work at once. Now there is one.`
        : tx`${more} ${many} can work at once. Now there are ${few(about.count)}.`;
    }
    case "asked": {
      const { action, target } = about;
      const who = tx(MANY[about.role]);
      if (!isEdit(action)) return tx`${who} may ${doing(action)} \`${target}\` without asking.`;
      return target.endsWith("/**")
        ? tx`${who} may edit files under \`${target}\` without asking. Every other folder outside the task still needs your answer.`
        : tx`${who} may edit \`${target}\` without asking. Everything else outside the task still needs your answer.`;
    }
    case "sentBack":
      return about.skill === null ? proposalOf(about) : tx`The skill \`${about.skill}\` is not used any more.`;
    default:
      return proposalOf(about);
  }
}

/** What kind of change that is. */
export function changeOf({ about, fix }: Pick<HealthSuggestion, "about" | "fix">): string {
  const paths = about.type === "sameFailure" ? about.paths.join(", ") : "";
  switch (fix) {
    case "check":
      return paths ? tx`Adds a check to every new task in ${paths}` : tx("Adds a check to every new task");
    case "rule":
      return paths ? tx`Adds a rule for tasks in ${paths}` : tx("Adds a rule for every task");
    case "member":
      return tx("Changes the team");
    case "access":
      return tx("Changes a permission");
    case "skill":
      return tx("Turns a skill off");
    case "ignore":
      return tx("Adds one line to .gitignore");
  }
}

/** What is said once a suggestion was agreed to. */
export function agreedTo({ about, fix }: Pick<HealthSuggestion, "about" | "fix">): string {
  if (fix === "check")
    return about.type === "sameFailure" && about.paths.length > 0
      ? tx("New tasks there get this check.")
      : tx("The check is in every new task.");
  if (about.type === "waiting") return tx`${capital(few(about.count + 1))} ${tx(MANY[about.role])} from now on.`;
  if (about.type === "asked") {
    const { action, target } = about;
    const who = tx(MANY[about.role]);
    if (!isEdit(action)) return tx`${who} ${doing(action)} ${target} without asking.`;
    return target.endsWith("/**")
      ? tx`${who} edit files under ${target.slice(0, -2)} without asking.`
      : tx`${who} edit ${target} without asking.`;
  }
  if (about.type === "sentBack" && about.skill !== null) return tx`The skill ${about.skill} is turned off.`;
  if (about.type === "leftOut") return tx`${about.pattern} goes into .gitignore with the next task.`;
  return tx("Every agent reads it from the next task.");
}

/** What the evidence is a part of: "4 of 9 tasks". */
export function noteOf({ about, counted: { hits, of }, evidence }: HealthSuggestion): string {
  if (about.type === "waiting")
    return inMinutes(evidence) ? tx("minutes waited, by day") : tx("how long they waited, by day");
  if (about.type === "asked") return tx`${of} asked, ${hits} allowed`;
  if (about.type === "refused") return tx`${of} asked, none allowed`;
  if (about.type === "leftOut")
    return `${t("factory.health.tasks", { count: hits })}, ${t("factory.health.commits", { count: of })}`;
  return tx`${hits} of ${of} tasks`;
}

const inMinutes = (evidence: HealthSuggestion["evidence"]) =>
  waited(Math.max(...evidence.map((e) => e.ms ?? 0), 0)).minutes;

/** What a rule is called: the change it made, or the words of whoever wrote it. */
export const ruleTitle = ({ about, title }: HealthRule) => (about ? proposalOf(about).replaceAll("`", "") : title);

/** What a suggestion that was agreed to goes by as a rule. The host names those that change a setting. */
export function ruleNameOf(about: HealthAbout): string {
  switch (about.type) {
    case "sameFailure": {
      const paths = about.paths.join(", ");
      if (about.known) return paths ? tx`Make sure of this first in ${paths}` : tx("Make sure of this first");
      return paths ? tx`A check for new tasks in ${paths}` : tx("A check for every new task");
    }
    case "sentBack":
      return about.skill === null ? tx("Every check before handing over") : tx`Without the skill ${about.skill}`;
    case "stopped":
      return about.last === null ? tx("Long builds and tests in parts") : tx("What others got stuck on");
    case "waiting":
      return `${capital(few(about.count + 1))} ${tx(MANY[about.role])}`;
    case "asked":
      return tx`${tx(MANY[about.role])} may ${doing(about.action)} ${about.target}`;
    case "refused":
      return tx("What was declined before");
    case "tool":
      return tx("A tool that keeps failing");
    case "leftOut":
      return tx`${about.pattern} in .gitignore`;
  }
}

/** What is counted before a rule and since. */
export function metricOf({ about }: HealthRule): string {
  switch (about?.type) {
    case undefined:
      return tx("Tasks sent back");
    case "sameFailure":
      return tx("Sent back for this reason");
    case "sentBack":
      return tx("Tasks sent back more than once");
    case "stopped":
      return tx("Tasks an agent stopped in");
    case "waiting":
      return about.role === "architect"
        ? tx("How long a task waits for an Architect")
        : tx`How long a task waits for a ${tx(ROLES[about.role])}`;
    case "asked":
    case "refused": {
      const target = about.target.replace(/\*\*$/, "");
      if (about.type === "refused") return tx`Tasks that asked to ${doing(about.action)} ${target}`;
      return isEdit(about.action) ? tx`Asked you to edit ${target}` : tx`Asked you to ${doing(about.action)} ${target}`;
    }
    case "tool":
      return tx("Tasks it failed in");
    case "leftOut":
      return tx`Tasks ${about.pattern} was left out of`;
  }
}

const inWeek = (ms: number) => ms >= dayStart(now(), -6);

function thisWeek(times: number): string {
  if (times < 3) return times === 1 ? tx("once this week") : tx("twice this week");
  return tx`${times} times this week`;
}

function inTwoWeeks(times: number): string {
  if (times < 3) return times === 1 ? tx("once in two weeks") : tx("twice in two weeks");
  return tx`${times} times in two weeks`;
}

function onDay(times: number, ms: number): string {
  if (dayStart(ms) === dayStart(now())) {
    if (times < 3) return times === 1 ? tx("once today") : tx("twice today");
    return tx`${times} times today`;
  }
  const date = inWeek(ms) ? weekday(ms, "long") : day(ms);
  if (times < 3) return times === 1 ? tx`once on ${date}` : tx`twice on ${date}`;
  return tx`${times} times on ${date}`;
}

/** "4 times this week", "38 min on average". Patterns are looked for in two weeks, whatever the numbers are for. */
export function frequency({
  about,
  averageMs,
  sinceMs,
  times,
}: Pick<HealthSuggestion, "about" | "averageMs" | "sinceMs" | "times">): string {
  const average = averageMs === null ? null : duration(averageMs);
  // Looked for in a whole month.
  if (about.type === "leftOut") return often(about.times);
  if (about.type === "waiting" && average !== null) return tx`${average} on average`;
  return inWeek(sinceMs) ? thisWeek(times) : inTwoWeeks(times);
}

/** "3 times on Monday", "twice this week", and how often alone when it was longer ago. */
export function repeated(atMs: readonly number[]): string {
  const [first, last] = [atMs[0] ?? 0, atMs.at(-1) ?? 0];
  if (dayStart(first) === dayStart(last)) return onDay(atMs.length, last);
  return inWeek(first) ? thisWeek(atMs.length) : often(atMs.length);
}

/** The last times it happened: "yesterday 12:38 and today 10:02". */
const moments = (atMs: readonly number[]) =>
  new Intl.ListFormat(useI18n.getState().locale, { type: "conjunction" }).format(atMs.slice(-3).map(when));

const REPAIRS: Record<Exclude<HealthRepairKind, "learned">, { title: string; text: string }> = {
  silent: { title: "An agent stopped answering", text: "It was restarted from its last saved step." },
  crashed: {
    title: "The factory went down",
    text: "It stopped without warning. Everyone at work was restarted from the last saved step.",
  },
  environment: {
    title: "A check could not be run",
    text: "Something outside the product stopped it. A Tester tried again and nothing went back to the Builder.",
  },
  notStarted: { title: "An agent could not be started", text: "The factory tried again until it did." },
  notMerged: { title: "A merge did not go through", text: "The factory tried again until it did." },
  recreated: { title: "A workspace was gone", text: "The factory made it anew from the task's branch." },
};

/** Why it happened where a lesson says so, what was done about it, the record's own words for it and what they are. */
export function repairWords(r: HealthRepair): {
  title: string;
  text: string;
  cause: string;
  tech: string;
  note: string;
} {
  const { kind, detail, lesson, role, atMs } = r;
  if (kind === "learned" || lesson) {
    const { given = 0, cameBack = 0, text = "" } = lesson ?? {};
    const [first = "", second = "", ...rest] = sentencesOf(text);
    const told = given === 1 ? tx("told in one task") : tx`told in ${given} tasks`;
    return {
      title: first.replace(/\.$/, ""),
      text: rest.length > 0 ? rest.join(" ") : second,
      cause: rest.length > 0 ? second : "",
      tech: detail || tx("every task"),
      note:
        given === 0
          ? tx("not told to anybody yet")
          : cameBack === 0
            ? tx`${told}, none came back`
            : tx`${told}, ${cameBack} came back all the same`,
    };
  }
  const { title, text } = REPAIRS[kind];
  const times = moments(atMs);
  const notes = {
    silent: tx`no sign of life for half an hour, ${times}`,
    crashed: tx`the step that was cut off, ${times}`,
    recreated: tx("the task's branch"),
  };
  return {
    title: kind === "silent" && role && role !== "architect" ? tx`A ${tx(ROLES[role])} stopped answering` : tx(title),
    text: tx(text),
    cause: "",
    tech: detail,
    note: kind === "silent" || kind === "crashed" || kind === "recreated" ? notes[kind] : tx("what it said"),
  };
}

/** "It broke. It was the clock. It is fixed." in three; a stop inside a name or a number ends nothing. */
const sentencesOf = (text: string): string[] => text.match(/\S.*?(?:[.!?]+(?=\s|$)|$)/gs) ?? [];

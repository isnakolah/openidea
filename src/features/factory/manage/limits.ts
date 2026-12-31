/** The limits as an owner types them, and what a meter says. */
import { tx, useI18n } from "@/platform/i18n";
import type {
  CleanupReceipt,
  FactoryHost,
  FactorySnapshot,
  Limits,
  Meter,
  PlanWindow,
  TaskCard,
  TaskDetail,
  Usage,
  UsagePart,
  WaitingStart,
} from "@/platform/ipc";
import { clock, dollars } from "../shared/format";
import { titleBeside } from "../shared/names";
import { repositoryId } from "../shared/repository";
import type { RepositoryId } from "../shared/repositoryTypes";

export interface LimitsDraft {
  spendUsd: string;
  cpuCores: string;
  memoryGb: string;
  diskGb: string;
  builders: string;
  testers: string;
  /** Of new tokens, in thousands. */
  quickTokens: string;
  /** `2027-01-08`, or empty for no review date. */
  review: string;
}

export type Field = keyof LimitsDraft;

const text = (n: number | null) => (n === null ? "" : String(n));
const pad = (n: number) => String(n).padStart(2, "0");

export const dateOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** What a quick task may take where the limits do not say. */
const QUICK_TOKENS = 150_000;
const LEAST_THOUSANDS = 10;

export const quickTokensOf = ({ quickTokens }: Limits): number => quickTokens ?? QUICK_TOKENS;

export const draftOf = (l: Limits): LimitsDraft => ({
  spendUsd: text(l.spendUsd),
  cpuCores: text(l.cpuCores),
  memoryGb: text(l.memoryGb),
  diskGb: text(l.diskGb),
  builders: String(l.builders),
  testers: String(l.testers),
  quickTokens: String(quickTokensOf(l) / 1000),
  review: l.reviewMs === null ? "" : dateOf(l.reviewMs),
});

export interface ReadLimits {
  /** `null` while a field is wrong. */
  limits: Limits | null;
  errors: Partial<Record<Field, string>>;
}

/** No limit is above this, also where nobody knows what the machine has. */
const MOST = 1_000_000;

/** Why the machine makes a limit senseless; `null` when it has that much. */
function beyond(field: Field, n: number, { name, machine }: FactoryHost): string | null {
  // Rounded down, so that the number it names is one that can be typed.
  const over = (has: number | null | undefined) => has != null && n > has && String(Math.floor(has * 10) / 10);
  if (field === "cpuCores") {
    const most = over(machine?.cores);
    if (most) return tx`${name} has ${most} cores. Type ${most} or less`;
  } else if (field === "memoryGb") {
    const most = over(machine?.memoryGb);
    if (most) return tx`${name} has ${most} GB of memory. Type ${most} or less`;
  } else if (field === "diskGb") {
    const most = over(machine?.diskGb);
    if (most) return tx`The disk of ${name} has ${most} GB. Type ${most} or less`;
  }
  const most = MOST;
  return n > most ? tx`Type ${most} or less, or leave it empty for no limit` : null;
}

/**
 * Reads the form. An empty field is no limit; the number of people is always needed. A limit that
 * was above what the machine has before stays until it is changed.
 */
export function readLimits(draft: LimitsDraft, before: Limits, nowMs: number, host: FactoryHost): ReadLimits {
  const errors: ReadLimits["errors"] = {};
  const amount = (field: "spendUsd" | "cpuCores" | "memoryGb" | "diskGb", whole = false): number | null => {
    const typed = draft[field].trim().replace(",", ".");
    if (!typed) return null;
    const n = /^\d+(\.\d+)?$/.test(typed) ? Number(typed) : NaN;
    if (!Number.isFinite(n)) errors[field] = tx("Type a number, or leave it empty for no limit");
    else if (n <= 0) errors[field] = tx("Type more than 0. To stop the work, pause the factory");
    else if (whole && !Number.isInteger(n)) errors[field] = tx("Type a whole number");
    else {
      const why = n === before[field] ? null : beyond(field, n, host);
      if (why) errors[field] = why;
    }
    return n;
  };
  const people = (field: "builders" | "testers"): number => {
    const typed = draft[field].trim();
    const n = /^\d+$/.test(typed) ? Number(typed) : NaN;
    if (!(n >= 1 && n <= 20)) errors[field] = tx("Type a number from 1 to 20");
    return n;
  };
  /** One that was not touched stays as it is, also where nothing is written yet. */
  const quick = (): Pick<Limits, "quickTokens"> => {
    const typed = draft.quickTokens.trim();
    if (typed === draftOf(before).quickTokens)
      return before.quickTokens === undefined ? {} : { quickTokens: before.quickTokens };
    const n = /^\d+$/.test(typed) ? Number(typed) : NaN;
    if (typed && Number.isNaN(n)) errors.quickTokens = tx("Type a whole number");
    else if (!(n >= LEAST_THOUSANDS))
      errors.quickTokens = tx`Type ${LEAST_THOUSANDS} or more: a quick task always has a limit`;
    else if (n > MOST) errors.quickTokens = tx`Type ${MOST} or less`;
    return { quickTokens: n * 1000 };
  };
  let reviewMs: number | null = null;
  if (draft.review) {
    // The day alone was typed: an unchanged day keeps its hour.
    const same = before.reviewMs !== null && dateOf(before.reviewMs) === draft.review;
    reviewMs = same ? before.reviewMs : new Date(`${draft.review}T09:00`).getTime();
    if (Number.isNaN(reviewMs)) errors.review = tx("Type a date");
    else if (!same && reviewMs! <= nowMs) errors.review = tx("Choose a day after today");
  }
  const limits: Limits = {
    spendUsd: amount("spendUsd"),
    cpuCores: amount("cpuCores", true),
    memoryGb: amount("memoryGb"),
    diskGb: amount("diskGb"),
    builders: people("builders"),
    testers: people("testers"),
    ...quick(),
    reviewMs,
  };
  return { limits: Object.keys(errors).length ? null : limits, errors };
}

/** What the new limits do at once: a limit under today's use holds new starts, it stops nobody. */
export function consequences(limits: Limits, usage: Usage | null): string[] {
  if (!usage) return [];
  const under = (limit: number | null, meter: Meter, name: string) =>
    limit !== null && limit <= meter.used
      ? [tx`${tx(name)}: this is at or under what is used now. Nothing new starts until use drops.`]
      : [];
  return [
    ...under(limits.spendUsd, usage.spendUsd, "Spend"),
    ...under(limits.cpuCores, usage.cpuCores, "Processor"),
    ...under(limits.memoryGb, usage.memoryGb, "Memory"),
    ...under(limits.diskGb, usage.diskGb, "Disk"),
  ];
}

export interface MeterRow {
  id: "cpuCores" | "memoryGb" | "diskGb" | "spendUsd";
  name: string;
  meter: Meter;
  /** "11 of 16 GB". */
  use: string;
  /** "13 GB reserved · peak 13.4 GB". */
  more: string;
  /** Who holds the limit. */
  held: string;
}

const round = (n: number) => String(Math.round(n * 10) / 10);

export function meterRows(usage: Usage, host: FactorySnapshot["host"]): MeterRow[] {
  const enforced = (m: Meter) =>
    m.enforced ? tx`New starts on ${host.name} wait at it` : tx("Measured, not enforced");
  const units = (
    id: MeterRow["id"],
    name: string,
    unit: (n: string) => string,
    of: (a: string, b: string) => string,
  ): MeterRow => {
    const m = usage[id];
    const use = m.limit === null ? unit(round(m.used)) : of(round(m.used), round(m.limit));
    return {
      id,
      name,
      meter: m,
      use: m.estimate ? tx`${use}, not measured lately` : use,
      more: tx`${unit(round(m.reserved))} reserved · peak today ${unit(round(m.peak))}`,
      held: m.limit === null ? tx("No limit set") : enforced(m),
    };
  };
  const spend = usage.spendUsd;
  const used = spend.limit === null ? dollars(spend.used) : tx`${dollars(spend.used)} of ${dollars(spend.limit)}`;
  return [
    units(
      "cpuCores",
      "Processor",
      (n) => tx`${n} cores`,
      (a, b) => tx`${a} of ${b} cores`,
    ),
    units(
      "memoryGb",
      "Memory",
      (n) => tx`${n} GB`,
      (a, b) => tx`${a} of ${b} GB`,
    ),
    units(
      "diskGb",
      "Disk",
      (n) => tx`${n} GB`,
      (a, b) => tx`${a} of ${b} GB`,
    ),
    {
      id: "spendUsd",
      name: "Spend",
      meter: spend,
      // A cost nobody reported is never counted as nothing.
      use: spend.estimate ? tx`At least ${used}` : used,
      more: tx`${dollars(spend.reserved)} with what running tasks may still use`,
      held: spend.limit === null ? tx("No limit set") : enforced(spend),
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// The ring and the popup

/** The status bar's ring: the popup opens over it, and its dialogs give the focus back to it. */
export const limitsRing: { current: HTMLButtonElement | null } = { current: null };

export type Tone = "ok" | "near" | "full";

export const shareOf = (used: number, limit: number | null) =>
  limit === null || limit <= 0 ? 0 : Math.max(0, (used / limit) * 100);

/** From four fifths on a limit is near. */
export const toneOf = (percent: number): Tone => (percent >= 100 ? "full" : percent >= 80 ? "near" : "ok");

interface Place {
  id: "builders" | "testers";
  name: string;
  /** Who is at work now. */
  used: number;
  most: number;
}

/** Not a ticket the board only shows, nor the person's own work or review: nobody on the team takes those. */
export const isForTeam = (card: TaskCard) => !card.mirror && !card.own && !card.review;

/** Stopped until somebody does something about it. */
const isStopped = ({ hold, people }: TaskCard) =>
  hold?.reason === "setAside" ||
  hold?.reason === "blocked" ||
  hold?.reason === "failedRestarts" ||
  hold?.reason === "missingRunner" ||
  // The Committer keeps it back until the person has answered.
  (hold?.reason === "decision" && people.includes("Committer"));

/**
 * The tasks somebody builds or tests now, as the factory counts them: what waits for the person or for a repair
 * takes no place, nor does a card the team leaves to the person.
 */
export function placesTaken({ cards, members }: Pick<FactorySnapshot, "cards" | "members">): {
  builder: number[];
  tester: number[];
} {
  const testers = members.filter((m) => m.role === "tester");
  const others = members.filter((m) => m.role !== "tester" && m.role !== "committer");
  // A card names who has it, also while they finish another one first; while the Committer sorts, only the member does.
  const at = (state: TaskCard["state"], team: typeof members) =>
    cards
      .filter((c) => c.state === state && isForTeam(c) && !isStopped(c))
      .filter((c) => team.some((m) => m.task === c.id || c.people.includes(m.name)))
      .map((c) => c.id)
      .sort((a, b) => a - b);
  return { builder: at("building", others), tester: at("testing", testers) };
}

/** Of those, the tasks in one repository: first what is built, then what is tested. */
export function atWorkIn(factory: Pick<FactorySnapshot, "cards" | "members">, repository: RepositoryId): number[] {
  const { builder, tester } = placesTaken(factory);
  const here = new Set(factory.cards.filter((c) => repositoryId(c) === repository).map((c) => c.id));
  return [...builder, ...tester].filter((id) => here.has(id));
}

/** The places of this machine, counted as the factories give them out: others open on it take some of the same limit. */
export function placesOf({ cards, members, limits, machine }: FactorySnapshot): Place[] {
  const { builder, tester } = placesTaken({ cards, members });
  return [
    {
      id: "builders",
      name: "Builders",
      used: builder.length + (machine?.buildersElsewhere ?? 0),
      most: limits.builders,
    },
    { id: "testers", name: "Testers", used: tester.length + (machine?.testersElsewhere ?? 0), most: limits.testers },
  ];
}

interface Tight {
  id: MeterRow["id"] | "plan" | Place["id"];
  percent: number;
  tone: Tone;
  /** Of a reached limit: "memory is at its limit". */
  full: string;
}

/** Every limit with how far it is used. A place in the team says nothing until none is free. */
function limitsNow(factory: FactorySnapshot, nowMs: number): Tight[] {
  const { usage } = factory;
  const all: Omit<Tight, "tone">[] = [];
  const add = (id: MeterRow["id"], full: string) => {
    if (usage[id].limit !== null) all.push({ id, percent: shareOf(usage[id].used, usage[id].limit), full });
  };
  add("memoryGb", tx("memory is at its limit"));
  add("cpuCores", tx("the processor is at its limit"));
  add("diskGb", tx("the disk is at its limit"));
  add("spendUsd", tx("the spend is at its limit"));
  const plan = Math.max(...plansNow(usage, nowMs).map((w) => w.usedPercent));
  if (Number.isFinite(plan)) all.push({ id: "plan", percent: plan, full: tx("the plan is used up") });
  for (const { id, used, most } of placesOf(factory)) {
    if (used < most) continue;
    const full =
      id === "builders" ? tx`${used} of ${most} Builders are at work` : tx`${used} of ${most} Testers are at work`;
    all.push({ id, percent: 100, full });
  }
  return all.map((limit) => ({ ...limit, tone: toneOf(limit.percent) }));
}

/** The limit that is used the most; `null` when there is none. */
export const tightest = (factory: FactorySnapshot, nowMs: number): Tight | null =>
  limitsNow(factory, nowMs).reduce<Tight | null>((a, b) => (a && a.percent >= b.percent ? a : b), null);

/** What the ring's tooltip says: the limits that are reached, else the tightest, and what waits. */
export function ringText(factory: FactorySnapshot, nowMs: number): string {
  const top = tightest(factory, nowMs);
  const full = limitsNow(factory, nowMs).filter((l) => l.tone === "full");
  const reached = full.map((l) => l.full).reduce((all, one) => (all ? tx`${all}, ${one}` : one), "");
  const said = reached ? tx`Limits: ${reached}` : top ? tightText(top) : tx("Limits: none is set");
  const n = waitingNow(factory.usage).length;
  if (n === 0) return said;
  return n === 1 ? tx`${said}, 1 start waits` : tx`${said}, ${n} starts wait`;
}

function tightText({ id, percent }: Tight): string {
  // Rounding must not claim a limit is reached.
  const at = Math.min(99, Math.round(percent));
  switch (id) {
    case "cpuCores":
      return tx`Limits: the processor is the fullest, at ${at}%`;
    case "memoryGb":
      return tx`Limits: memory is the fullest, at ${at}%`;
    case "diskGb":
      return tx`Limits: the disk is the fullest, at ${at}%`;
    case "spendUsd":
      return tx`Limits: the spend is the fullest, at ${at}%`;
    default:
      return tx`Limits: the plan is the fullest, at ${at}%`;
  }
}

const HOUR = 3_600_000;
const WINDOWS: Record<string, { name: string; alone: string; ms: number }> = {
  five_hour: { name: "5 hours", alone: "Plan, 5 hours", ms: 5 * HOUR },
  seven_day: { name: "Week", alone: "Plan, week", ms: 7 * 24 * HOUR },
  seven_day_opus: { name: "Week, Opus", alone: "Plan, week, Opus", ms: 7 * 24 * HOUR },
  seven_day_sonnet: { name: "Week, Sonnet", alone: "Plan, week, Sonnet", ms: 7 * 24 * HOUR },
};

/** A window that has ended says nothing about the present. */
const plansNow = (usage: Usage, nowMs: number): PlanWindow[] =>
  (usage.plans ?? []).filter((w) => w.resetsMs === null || w.resetsMs > nowMs);

interface PlanRow {
  id: string;
  provider: string;
  name: string;
  /** The name where no heading says that it is the plan's: "Plan, 5 hours". */
  alone: string;
  percent: number;
  /** Where an even use of the window would stand now. */
  pace: number | null;
  /** "16:10", "Mon 09:00". */
  resets: string | null;
  tone: Tone;
}

export function planRows(usage: Usage, nowMs: number): PlanRow[] {
  return plansNow(usage, nowMs).map((w) => {
    const known = WINDOWS[w.window];
    const name = known ? tx(known.name) : w.window.replaceAll("_", " ");
    const percent = Math.min(100, Math.max(0, w.usedPercent));
    const left = w.resetsMs === null ? null : w.resetsMs - nowMs;
    return {
      id: `${w.provider}:${w.window}`,
      provider: w.provider.charAt(0).toUpperCase() + w.provider.slice(1),
      name,
      alone: known ? tx(known.alone) : tx`Plan, ${name}`,
      percent,
      pace: known && left !== null ? Math.min(100, Math.max(0, (1 - left / known.ms) * 100)) : null,
      resets: w.resetsMs === null ? null : resetTime(w.resetsMs, nowMs),
      tone: percent >= 90 ? "full" : percent >= 75 ? "near" : "ok",
    };
  });
}

function resetTime(ms: number, nowMs: number): string {
  if (dateOf(ms) === dateOf(nowMs)) return clock(ms);
  return `${weekday(ms)} ${clock(ms)}`;
}

/** "Mon", in the language of the window. */
export const weekday = (ms: number): string =>
  new Intl.DateTimeFormat(useI18n.getState().locale, { weekday: "short" }).format(ms);

interface SpendNow {
  today: number;
  /** The last seven days, today last; a day without a record is 0. */
  days: { day: string; usd: number }[];
  /** Tasks whose cost nobody reported. */
  missing: number;
}

export function spendNow(usage: Usage, nowMs: number): SpendNow {
  const byDay = new Map(usage.days.map((d) => [d.day, d.usd]));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(nowMs);
    d.setDate(d.getDate() - (6 - i));
    const day = dateOf(d.getTime());
    return { day, usd: byDay.get(day) ?? 0 };
  });
  return {
    today: days[6]!.usd,
    days,
    missing: usage.byTask.filter((t) => t.usd === null).length,
  };
}

/** The IDE, the worktrees with the largest first, and the main checkout; the rest as one. */
export function partsShown(parts: readonly UsagePart[], most = 8): { shown: UsagePart[]; rest: UsagePart[] } {
  const of = (place: UsagePart["place"]) => parts.filter((p) => p.place === place);
  const trees = of("worktree").sort((a, b) => b.memoryGb - a.memoryGb || (b.diskGb ?? 0) - (a.diskGb ?? 0));
  return { shown: [...of("ide"), ...trees.slice(0, most), ...of("main")], rest: trees.slice(most) };
}

/** The starts a limit keeps waiting. One that only waits for the first look at the machine is not among them. */
export const waitingNow = (usage: Usage): WaitingStart[] =>
  (usage.queue ?? []).filter((s) => (s.state ?? "held") !== "looking");

/**
 * What waits, in its order: "Orders API in orders first, #53 Staff view of the day and the tests of #45". Tasks
 * are written by their number: `LinkedText` or `withNames` puts in what they are called.
 */
export function queueText(queue: readonly WaitingStart[], cards: FactorySnapshot["cards"]): string {
  const names = queue.map((s, i) => {
    if (s.yours && s.config) {
      if (!s.place) return s.config;
      return i === 0 && queue.length > 1 ? tx`${s.config} in ${s.place} first` : tx`${s.config} in ${s.place}`;
    }
    const task = s.task === null ? null : `#${s.task}`;
    switch (s.kind) {
      case "task": {
        const card = cards.find((c) => c.id === s.task);
        return card ? `${task} ${titleBeside(card)}` : (task ?? tx("a task"));
      }
      case "session":
        return task ? tx`the next session of ${task}` : tx("a session");
      case "check":
        return task ? tx`the tests of ${task}` : tx("a test run");
      case "build":
        return task ? tx`a build of ${task}` : tx("a build");
      case "server":
        return task ? tx`a dev server of ${task}` : tx("a dev server");
      case "landing":
        return task ? tx`the landing of ${task}` : tx("a landing");
    }
  });
  return new Intl.ListFormat(useI18n.getState().locale, { type: "conjunction" }).format(names);
}

/** Why the first in line waits: the limit that is reached, else the factory's own words. */
export function reasonOf(first: WaitingStart, usage: Usage): string {
  // Use that could not be measured says nothing about its limit.
  const full = (id: MeterRow["id"]) => first.state !== "unmeasured" && shareOf(usage[id].used, usage[id].limit) >= 100;
  if (first.reason === "memory" && full("memoryGb")) return tx("Memory is at its limit.");
  if (first.reason === "disk" && full("diskGb")) return tx("The disk is at its limit.");
  if (first.reason === "spend" && full("spendUsd")) return tx("The spend is at its limit.");
  if (first.reason === "capacity" && full("cpuCores")) return tx("The processor is at its limit.");
  return first.text;
}

/** Receipts newest first, each with the task it was written for. */
export const receipts = (details: ReadonlyMap<number, TaskDetail>): { task: number; receipt: CleanupReceipt }[] =>
  [...details.values()]
    .flatMap((d) => (d.cleanup ? [{ task: d.card.id, receipt: d.cleanup }] : []))
    .sort((a, b) => b.receipt.atMs - a.receipt.atMs);

/** The rows of the limits table: what the IDE takes and what the project takes of each limit, and what waits at it. */
import { t, tx, useI18n } from "@/platform/i18n";
import type { FactorySnapshot, HoldReason, TaskCard, Usage, UsagePart } from "@/platform/ipc";
import { dollars, money, now } from "../shared/format";
import { taskName } from "../shared/names";
import {
  isForTeam,
  placesOf,
  planRows,
  quickTokensOf,
  shareOf,
  spendNow,
  toneOf,
  waitingNow,
  type Field,
  type MeterRow,
  type Tone,
} from "./limits";
import type { SectionCount } from "./sections";

type MeterId = MeterRow["id"];
type Resource = Exclude<MeterId, "spendUsd">;

export type LimitField = Exclude<Field, "review">;

/** Shares of the limit in percent. */
interface LimitBar {
  ide: number;
  project: number;
  /** Kept for work that has started, beyond what it uses. */
  held: number;
  /** The most of today, or where an even pace of the plan would be. */
  mark: number | null;
}

export interface LimitRow {
  id: string;
  /** The limit it is, where the person sets it. */
  field: LimitField | null;
  /** The first of its kind: a line sets it off from the rows above. */
  first: boolean;
  name: string;
  /** What waits at the limit. */
  note: string | null;
  sub: string | null;
  tone: Tone;
  /** The numbers as they are written; empty where there is none. */
  used: string;
  ide: string;
  project: string;
  reserved: string;
  peak: string;
  limit: string;
  /** The last cell names no limit: it is quieter. */
  quiet: boolean;
  bar: LimitBar | null;
  /** All of it in words, for a page too narrow for every column too. */
  tip: string;
}

export const tenth = (n: number) => Math.round(n * 10) / 10;

const agentsOf = (part: UsagePart, of: Resource): number =>
  (of === "cpuCores" ? part.agentsCpu : of === "memoryGb" ? part.agentsMemoryGb : null) ?? 0;

/** The host says what the agents take of their places: they count for the IDE then. */
export const countsAgents = (usage: Usage): boolean =>
  (usage.parts ?? []).some((p) => p.agentsCpu != null || p.agentsMemoryGb != null);

/** What a place takes without its agents; `null` while it is not measured. */
export function withoutAgents(part: UsagePart, of: Resource): number | null {
  const all = part[of];
  return all === null ? null : Math.max(0, all - agentsOf(part, of));
}

/**
 * What the IDE takes, its agents included, and what is left for the project; `null` while the IDE is not
 * measured. The parts are rounded one by one, so the project is the rest of the whole and never their sum.
 */
export function splitOf(usage: Usage, of: Resource): { ide: number; project: number } | null {
  const parts = usage.parts ?? [];
  const own = parts.find((p) => p.place === "ide")?.[of];
  if (own == null) return null;
  const used = tenth(usage[of].used);
  const agents = parts.reduce((n, p) => (p.place === "ide" ? n : n + agentsOf(p, of)), 0);
  const ide = Math.min(used, tenth(own + agents));
  return { ide, project: tenth(used - ide) };
}

const METERS: readonly { id: MeterId; name: string; reached: string }[] = [
  { id: "cpuCores", name: "Processor", reached: "The processor is at its limit" },
  { id: "memoryGb", name: "Memory", reached: "Memory is at its limit" },
  { id: "diskGb", name: "Disk", reached: "The disk is at its limit" },
  { id: "spendUsd", name: "Spend", reached: "The spend is at its limit" },
];

const HELD_BY: Partial<Record<HoldReason, MeterId>> = {
  capacity: "cpuCores",
  memory: "memoryGb",
  disk: "diskGb",
  spend: "spendUsd",
};

/** The starts one limit keeps waiting. */
const waitingAt = (usage: Usage, id: MeterId): number =>
  waitingNow(usage).filter((s) => s.state !== "unmeasured" && HELD_BY[s.reason] === id).length;

const isReached = (usage: Usage, id: MeterId) => shareOf(usage[id].used, usage[id].limit) >= 100;

function amount(id: MeterId, n: number): string {
  if (id === "spendUsd") return money(n);
  const shown = tenth(n);
  if (id !== "cpuCores") return tx`${shown} GB`;
  return shown === 1 ? tx("1 core") : tx`${shown} cores`;
}

/** "17 December": the first day with a cost in the record. */
function firstDay(usage: Usage): string | null {
  const first = usage.days.reduce<string | null>(
    (day, d) => (d.usd > 0 && (day === null || d.day < day) ? d.day : day),
    null,
  );
  if (first === null) return null;
  const { locale } = useI18n.getState();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { day: "numeric", month: "long" }).format(
    new Date(`${first}T12:00`),
  );
}

function meterRow({ usage, title }: FactorySnapshot, { id, name }: (typeof METERS)[number]): LimitRow {
  const meter = usage[id];
  const { used, limit } = meter;
  const spend = id === "spendUsd";
  const split = spend ? null : splitOf(usage, id);
  const held = Math.max(0, meter.reserved - used);
  const say = (n: number) => amount(id, n);
  const reserved = (spend ? held >= 0.01 : tenth(held) > 0) ? say(held) : "";
  const peak = spend ? "" : say(meter.peak);
  const written = limit === null ? "" : spend ? dollars(limit) : say(limit);

  const share = (n: number) => Math.min(100, shareOf(n, limit));
  const ide = split ? share(split.ide) : 0;
  const project = share(used) - ide;
  const waits = waitingAt(usage, id);
  const since = spend ? firstDay(usage) : null;
  const note =
    waits > 0
      ? t("factory.limits.wait", { count: waits })
      : isReached(usage, id) && meter.enforced
        ? tx("new starts wait")
        : null;

  let tip =
    spend && meter.estimate ? tx`${tx(name)}: at least ${say(used)} in use` : tx`${tx(name)}: ${say(used)} in use`;
  if (split) tip = tx`${tip} (the IDE ${say(split.ide)}, ${title} ${say(split.project)})`;
  if (reserved) tip = tx`${tip}, ${reserved} reserved`;
  if (peak) tip = tx`${tip}, peak today ${peak}`;
  tip = written ? tx`${tip}, limit ${written}` : tx`${tip}, no limit`;
  if (!spend && meter.estimate) tip += `\n${tx("It was not measured lately.")}`;
  if (written && !meter.enforced) tip += `\n${tx("Measured, not enforced")}`;

  return {
    id,
    field: id,
    first: spend,
    name: tx(name),
    note,
    sub: since && tx`since ${since}`,
    tone: toneOf(shareOf(used, limit)),
    used: say(used),
    ide: split ? String(split.ide) : "",
    project: split ? String(split.project) : "",
    reserved,
    peak,
    limit: written || tx("No limit"),
    quiet: !written,
    bar:
      limit === null
        ? null
        : {
            ide,
            project,
            held: Math.min(share(held), 100 - ide - project),
            mark: !spend && meter.peak < limit ? share(meter.peak) : null,
          },
    tip,
  };
}

/** The task that starts when a place in the team is free. */
function nextFor({ cards, members }: FactorySnapshot, place: "builders" | "testers"): TaskCard | undefined {
  if (place === "testers") {
    const tested = new Set(members.flatMap((m) => (m.role === "tester" && m.task !== null ? [m.task] : [])));
    return cards
      .filter((c) => c.state === "testing" && isForTeam(c) && !tested.has(c.id))
      .sort((a, b) => a.sinceMs - b.sinceMs)[0];
  }
  const open = new Set(cards.filter((c) => c.state !== "done").map((c) => c.id));
  return cards
    .filter(
      (c) =>
        c.state === "planned" &&
        isForTeam(c) &&
        (c.hold === null || c.hold.reason === "capacity") &&
        !c.after.some((id) => open.has(id)),
    )
    .sort((a, b) => Number(b.next) - Number(a.next) || a.order - b.order)[0];
}

function placeRows(factory: FactorySnapshot): LimitRow[] {
  return placesOf(factory).map(({ id, name, used, most }) => {
    const reached = used >= most;
    const next = reached ? nextFor(factory, id) : undefined;
    const at =
      id === "builders" ? tx`${used} of ${most} Builders are at work` : tx`${used} of ${most} Testers are at work`;
    return {
      id,
      field: id,
      first: id === "builders",
      name: tx(name),
      note: next ? tx`${taskName(next.id, factory)} waits for one` : reached ? tx("the next one waits") : null,
      sub: null,
      tone: reached ? "full" : "ok",
      used: String(used),
      ide: "",
      project: "",
      reserved: "",
      peak: "",
      limit: String(most),
      quiet: false,
      bar: { ide: 0, project: Math.min(100, shareOf(used, most)), held: 0, mark: null },
      tip: `${at}\n${tx("How many may work at once. The next task waits for a free place.")}`,
    };
  });
}

/** What one quick task may take: nothing is used of it here, each task has its own. */
function quickRow({ limits }: FactorySnapshot): LimitRow {
  const limit = tx`${tenth(quickTokensOf(limits) / 1000)}k tokens`;
  return {
    id: "quickTokens",
    field: "quickTokens",
    first: false,
    name: tx("Quick task"),
    note: null,
    sub: null,
    tone: "ok",
    used: "",
    ide: "",
    project: "",
    reserved: "",
    peak: "",
    limit,
    quiet: false,
    bar: null,
    tip: `${tx("Quick task")}: ${limit}\n${tx("A quick task that needs more asks you.")}`,
  };
}

function planLimits(usage: Usage, nowMs: number): LimitRow[] {
  const rows = planRows(usage, nowMs);
  const several = new Set(rows.map((r) => r.provider)).size > 1;
  return rows.map(({ id, alone, provider, percent, pace, resets, tone }, i) => {
    const used = Math.round(percent);
    const said = pace === null ? tx`${used}% used` : tx`${used}% used. An even pace would be at ${Math.round(pace)}%`;
    return {
      id,
      field: null,
      first: i === 0,
      name: alone,
      note: null,
      sub: several ? provider : null,
      tone,
      used: `${used}%`,
      ide: "",
      project: "",
      reserved: "",
      peak: "",
      limit: resets === null ? "" : tx`resets ${resets}`,
      quiet: true,
      bar: { ide: 0, project: percent, held: 0, mark: pace },
      tip: `${said}\n${tx("Measured, not enforced: the agents report it, and nothing waits for it.")}`,
    };
  });
}

export function limitRows(factory: FactorySnapshot, nowMs: number): LimitRow[] {
  const meters = METERS.map((meter) => meterRow(factory, meter));
  return [
    ...meters.slice(0, 3),
    ...placeRows(factory),
    quickRow(factory),
    ...planLimits(factory.usage, nowMs),
    ...meters.slice(3),
  ];
}

/** Amber in the list of sections while a limit is reached. */
export const limitsCount = ({ usage }: FactorySnapshot): SectionCount | null =>
  METERS.some(({ id }) => isReached(usage, id)) ? { n: 1, tone: "warning" } : null;

/** "Memory is at its limit, 2 starts wait", else how full the fullest one is and what today cost. */
export function limitsTip({ usage }: FactorySnapshot): string {
  const full = METERS.find(({ id }) => isReached(usage, id));
  if (full) {
    const count = waitingNow(usage).length;
    return count > 0 ? tx`${tx(full.reached)}, ${t("factory.limits.wait", { count })}` : tx(full.reached);
  }
  const today = money(spendNow(usage, now()).today);
  const [top] = METERS.filter(({ id }) => id !== "spendUsd" && usage[id].limit !== null)
    .map(({ id, name }) => ({ name, percent: shareOf(usage[id].used, usage[id].limit) }))
    .sort((a, b) => b.percent - a.percent);
  // Rounding must not claim a limit is reached.
  return top
    ? tx`${tx(top.name)} at ${Math.min(99, Math.round(top.percent))}%, ${today} spent today`
    : tx`${today} spent today`;
}

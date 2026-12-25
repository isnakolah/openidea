/** What the ordering app uses on 22 December, 15:06: with room, and with memory at its limit. */
import type { CleanupReceipt, FactorySnapshot, UsagePart, UsageRecord, WaitingStart } from "@/platform/ipc";
import { at } from "./people";
import { meter } from "./table";

const part = (over: Partial<UsagePart> & Pick<UsagePart, "place" | "name">): UsagePart => ({
  task: null,
  member: null,
  role: null,
  cpuCores: 0,
  memoryGb: 0,
  diskGb: 0.6,
  ...over,
});

const parts = (full: boolean): UsagePart[] => [
  part({ place: "ide", name: "OpenIDEA", cpuCores: 0.3, memoryGb: 0.7, diskGb: 0.5 }),
  part({ place: "main", name: "orders", memoryGb: full ? 0.3 : 0 }),
  part({
    place: "worktree",
    name: "CRT-733",
    task: 52,
    member: "Builder-3",
    role: "builder",
    cpuCores: full ? 1.4 : 0.8,
    memoryGb: full ? 1.6 : 1.1,
    diskGb: 1.2,
  }),
  part({
    place: "worktree",
    name: "task-49",
    task: 49,
    member: "Builder-1",
    role: "builder",
    cpuCores: full ? 1.2 : 0.5,
    memoryGb: full ? 1.1 : 0.7,
    diskGb: 0.9,
  }),
  part({
    place: "worktree",
    name: "pr-8790",
    member: "Reviewer-1",
    role: "reviewer",
    cpuCores: 0.2,
    memoryGb: full ? 0.3 : 0.4,
  }),
];

const waiting = (over: Pick<WaitingStart, "kind" | "task" | "member">): WaitingStart => ({
  what: null,
  reason: "memory",
  text: "Memory is full: 4 of 4 GB is in use.",
  sinceMs: at("15:02"),
  state: "held",
  ...over,
});

const SPENT = [9.4, 14.1, 6.2, 18.6, 21.3, 12.8, 25.5];

/** The limits of a sample and what it uses of them. */
export function inUse(base: FactorySnapshot, full = false): Pick<FactorySnapshot, "limits" | "usage"> {
  const unknown = (task: number, title: string) => ({ task, title, usd: null, estimate: false, done: true });
  return {
    limits: { ...base.limits, spendUsd: null, cpuCores: 4, memoryGb: 4, diskGb: 40 },
    usage: {
      ...base.usage,
      cpuCores: full ? meter(3.1, 4, { reserved: 3.6, peak: 3.6 }) : meter(1.8, 4, { reserved: 2.8, peak: 3.4 }),
      memoryGb: full ? meter(4, 4, { reserved: 4 }) : meter(2.9, 4, { reserved: 3.5, peak: 3.3 }),
      diskGb: meter(3.8, 40, { reserved: 3.8 }),
      spendUsd: meter(107.9, null, { estimate: true }),
      byTask: [unknown(38, "Home page"), unknown(35, "Opening hours editor"), unknown(33, "Shop page")],
      days: SPENT.map((usd, i) => ({
        day: `2026-12-${16 + i}`,
        usd,
        peakCpu: 3.4,
        peakMemoryGb: 3.3,
        peakDiskGb: 3.8,
      })),
      parts: parts(full),
      queue: full
        ? [waiting({ kind: "task", task: 53, member: null }), waiting({ kind: "check", task: 45, member: "Tester-1" })]
        : [],
      plans: [
        { provider: "claude", window: "five_hour", usedPercent: 38, resetsMs: at("16:10") },
        { provider: "claude", window: "seven_day", usedPercent: 61, resetsMs: at("09:00", 6) },
      ],
      readMs: at("15:06"),
    },
  };
}

const GB = 1e9;

/** What its agents take of a part, which counts as the IDE's: `[cores, GB]`. */
const AGENTS: Record<string, readonly [cpu: number, memory: number]> = {
  "CRT-733": [0.1, 0.1],
  "task-49": [0.1, 0.1],
  "pr-8790": [0, 0.1],
};

/** The parts of a host that tells the agents from what they build. The sums are the same. */
function partsWithAgents(full: boolean): UsagePart[] {
  return parts(full).map((p) => {
    if (p.place === "ide") return { ...p, cpuCores: 0.1, memoryGb: 0.4 };
    const agents = AGENTS[p.name];
    if (!agents) return { ...p, agentsCpu: 0, agentsMemoryGb: 0 };
    const [agentsCpu, agentsMemoryGb] = agents;
    return {
      ...p,
      cpuCores: p.cpuCores + agentsCpu,
      memoryGb: p.memoryGb + agentsMemoryGb,
      agentsCpu,
      agentsMemoryGb,
    };
  });
}

/** The person's own start, which goes first when there is room. */
const yours = (): WaitingStart => ({
  ...waiting({ kind: "server", task: null, member: null }),
  sinceMs: at("15:05"),
  id: "start-orders-api",
  yours: true,
  config: "Orders API",
  place: "orders",
});

const COSTS = [
  [46, "Mobile checkout", 12.4],
  [41, "Book a table", 9.8],
  [40, "Menu page", 6.1],
  [38, "Home page", 7.35],
  [36, "Sign in with a phone number", 8.2],
  [35, "Opening hours editor", null],
  [33, "Shop page", 5.6],
] as const;

/** The most of each day at once: cores and GB of memory. */
const PEAKS = [
  [2.6, 2.1],
  [3.2, 2.8],
  [1.4, 1.6],
  [3.4, 3.1],
  [3.9, 3.8],
  [3.1, 2.9],
  [3.4, 3.3],
] as const;

const line = (atMs: number, kind: UsageRecord["kind"], text: string, over: Partial<UsageRecord> = {}): UsageRecord => ({
  atMs,
  kind,
  text,
  task: null,
  bytes: null,
  ...over,
});
const started = (task: number, time: string, days = 0) =>
  line(at(time, days), "start", `#${task} started. Nothing like it has finished yet, so its cost can't be estimated`, {
    task,
  });
const cleaned = (task: number, time: string, days: number, gigabytes: number) =>
  line(at(time, days), "cleanup", `Cleaned up Worktree task-${task}`, { bytes: gigabytes * GB });

const record = (): UsageRecord[] => [
  line(at("16:10", -3), "peak", "Processor passed 80 % of its limit: 3.9 of 4"),
  started(52, "09:05", -1),
  cleaned(40, "11:15", -1, 2.4),
  started(46, "12:10", -1),
  started(43, "14:02", -1),
  cleaned(41, "17:40", -1, 1.1),
  line(at("10:05"), "limitChanged", "You changed the limits: memory from 3 GB to 4 GB"),
  cleaned(46, "10:14", 0, 1.2),
  started(49, "10:20"),
  started(50, "11:40"),
  started(45, "11:52"),
  started(44, "13:20"),
  line(at("13:58"), "limitReached", "Memory reached its limit: 4 of 4. Nothing new starts"),
  started(48, "14:31"),
];

/** The same as the Factory view shows it: every number of the table, the costs, the days and the record. */
export function inFactory(base: FactorySnapshot, full = false): Pick<FactorySnapshot, "limits" | "usage"> {
  const { limits, usage } = inUse(base, full);
  return {
    limits,
    usage: {
      ...usage,
      record: record(),
      byTask: COSTS.map(([task, title, usd]) => ({ task, title, usd, estimate: false, done: true })),
      days: usage.days.map((day, i) => ({ ...day, peakCpu: PEAKS[i]![0], peakMemoryGb: PEAKS[i]![1] })),
      parts: partsWithAgents(full),
      queue: full ? [yours(), ...usage.queue!] : [],
    },
  };
}

export const ordersCleanup = (): CleanupReceipt => ({
  atMs: at("15:06"),
  freedBytes: 2.3 * GB,
  reclaimed: [
    { what: "Worktree task-41", why: "#41 is done and version 6 holds all of its files", bytes: 0.8 * GB },
    { what: "Build caches", why: "Nothing used them for a day", bytes: 1.5 * GB },
  ],
  kept: [{ what: "Versions, proof and conversations", why: "They are never cleaned up", bytes: null }],
  leftAlone: [{ what: "Worktree task-49", why: "Builder 1 is at work in it", bytes: null }],
});

/** The same where files that were never committed are kept, some of them for more than a month. */
export const cleanupWithSaved = (): CleanupReceipt => {
  const cleanup = ordersCleanup();
  return {
    ...cleanup,
    leftAlone: [
      ...cleanup.leftAlone,
      {
        what: "Saved uncommitted files",
        why: "They may be your work, so only you remove them: /srv/openidea/projects/orders-for-the-restaurant-by-the-harbour/factory/recovered",
        bytes: 0.7 * GB,
      },
    ],
    oldSavedBytes: 0.5 * GB,
  };
};

/** `usage` once `receipt` was carried out, with its line in the record. */
export function afterCleanup(usage: FactorySnapshot["usage"], receipt: CleanupReceipt, atMs: number) {
  const { reclaimed, freedBytes } = receipt;
  const [first, ...others] = reclaimed;
  const what = first ? `Cleaned up ${first.what}${others.length ? ` and ${others.length} more` : ""}` : "";
  const used = Math.max(0, Math.round((usage.diskGb.used - freedBytes / GB) * 10) / 10);
  return {
    ...usage,
    diskGb: { ...usage.diskGb, used, reserved: used },
    record: [...usage.record, line(atMs, "cleanup", what || "Cleaned up: nothing could go", { bytes: freedBytes })],
  };
}

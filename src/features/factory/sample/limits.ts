/** What the ordering app uses on 22 December, 15:06: with room, and with memory at its limit. */
import type { CleanupReceipt, FactorySnapshot, UsagePart, WaitingStart } from "@/platform/ipc";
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

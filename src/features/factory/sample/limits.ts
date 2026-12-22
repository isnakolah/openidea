/** The limits of Table for Two on 22 December, 10:10: with room, and with memory at its limit. */
import type { FactorySnapshot, TaskHold, UsagePart, WaitingStart } from "@/platform/ipc";
import { at } from "./people";
import { columns, meter, tableForTwo } from "./table";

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
  part({ place: "main", name: "table-for-two", member: "Lead", role: "lead", memoryGb: full ? 0.3 : 0 }),
  part({
    place: "worktree",
    name: "tft-44",
    task: 44,
    member: "Builder-2",
    role: "builder",
    cpuCores: full ? 1.4 : 0.8,
    memoryGb: full ? 1.6 : 1.1,
    diskGb: 1.2,
  }),
  part({
    place: "worktree",
    name: "tft-42-check",
    task: 42,
    member: "Tester-1",
    role: "tester",
    cpuCores: full ? 1.2 : 0.5,
    memoryGb: full ? 1.1 : 0.7,
    diskGb: 0.9,
  }),
  part({ place: "worktree", name: "try-new-menu", cpuCores: 0.2, memoryGb: full ? 0.3 : 0.4 }),
];

const hold: TaskHold = { reason: "memory", text: "Memory is full: 4 of 4 GB is in use.", sinceMs: at("10:06") };

const start = (over: Partial<WaitingStart> & Pick<WaitingStart, "kind" | "task">): WaitingStart => ({
  member: null,
  what: null,
  ...hold,
  ...over,
});

const SPENT = [9.4, 14.1, 6.2, 18.6, 21.3, 12.8, 25.5];

export function withLimits(full = false): FactorySnapshot {
  const base = tableForTwo();
  const unknown = (task: number, title: string) => ({ task, title, usd: null, estimate: false, done: true });
  return {
    ...base,
    columns: columns(
      { building: 3, testing: 2, needsYou: 3 },
      full ? { building: "The next one waits for memory: 4 of 4 GB is in use." } : {},
    ),
    cards: full ? base.cards.map((c) => (c.id === 45 || c.id === 47 ? { ...c, hold } : c)) : base.cards,
    limits: { ...base.limits, spendUsd: null, cpuCores: 4, memoryGb: 4, diskGb: 40 },
    usage: {
      ...base.usage,
      cpuCores: full ? meter(3.1, 4, { reserved: 3.6, peak: 3.6 }) : meter(1.8, 4, { reserved: 2.8, peak: 3.4 }),
      memoryGb: full ? meter(4, 4, { reserved: 4 }) : meter(2.9, 4, { reserved: 3.5, peak: 3.3 }),
      diskGb: meter(3.8, 40, { reserved: 3.8 }),
      spendUsd: meter(107.9, null, { estimate: true }),
      byTask: [unknown(38, "Home page"), unknown(37, "Site header and footer"), unknown(35, "Project set up")],
      days: SPENT.map((usd, i) => ({
        day: `2026-12-${16 + i}`,
        usd,
        peakCpu: 3.4,
        peakMemoryGb: 3.3,
        peakDiskGb: 3.8,
      })),
      parts: parts(full),
      queue: full
        ? [start({ kind: "check", task: 45, member: "Tester-2" }), start({ kind: "task", task: 47 })]
        : [],
      plans: [
        { provider: "claude", window: "five_hour", usedPercent: 38, resetsMs: at("12:34") },
        { provider: "claude", window: "seven_day", usedPercent: 61, resetsMs: at("08:15", 4) },
      ],
      readMs: at("10:10"),
    },
  };
}

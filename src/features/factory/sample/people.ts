/** The sample team and its day, 22 December 2026. */
import type { Member, Role } from "@/platform/ipc";

/** "10:41" on the sample day, or `days` later (negative: earlier). */
export function at(time: string, days = 0): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Date(2026, 11, 22 + days, hours, minutes).getTime();
}

const RESPONSIBILITY: Record<Role, string> = {
  lead: "Plans the work, gives it out, settles requests inside what you delegated and keeps you informed.",
  builder: "Building one task at a time and handing over a candidate. Cannot pass its own checks.",
  committer: "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.",
  tester: "Checking the exact candidate, with recorded proof. Never edits the product.",
  designer: "Drawing screens and keeping the design book.",
  architect: "Reading hard problems and proposing one approach.",
  reviewer: "Reading a change before it is tested, when asked.",
  specialist: "One subject, when it is called.",
};

export function member(role: Role, number: number | null, over: Partial<Member> = {}): Member {
  const word = role.charAt(0).toUpperCase() + role.slice(1);
  return {
    name: number === null ? word : `${word}-${number}`,
    label: number === null ? word : `${word} ${number}`,
    short: `${word.charAt(0)}${number ?? ""}`,
    role,
    state: "idle",
    model: "Sonnet 5.6",
    effort: "medium",
    usualModel: null,
    modelReason: null,
    task: null,
    activity: null,
    sinceMs: null,
    session: null,
    worktree: null,
    branch: null,
    queued: 0,
    responsibility: RESPONSIBILITY[role],
    tools: [],
    addedByLead: false,
    replacedBy: null,
    ...over,
  };
}

/** At work on `task`. */
export const busy = (task: number, activity: string, since: string): Partial<Member> => ({
  state: "working",
  task,
  activity,
  sinceMs: at(since),
});

export const lead = member("lead", null, {
  model: "Fable 5.2",
  effort: "high",
  state: "working",
  activity: "watching all tasks",
});
export const builder1 = member("builder", 1, busy(46, "Phone layout polish", "10:01"));
export const builder2 = member("builder", 2, busy(44, "Payment recovery copy", "09:32"));
export const builder3 = member("builder", 3, { ...busy(43, "Table plan drag", "08:58"), effort: "high" });
export const tester1 = member("tester", 1, { ...busy(42, "Finish mobile checkout", "09:59"), model: "Haiku 5.5" });
export const tester2 = member("tester", 2, {
  ...busy(45, "Menu photos load fast", "09:57"),
  model: "Haiku 5.5",
  effort: "low",
});
export const designer = member("designer", null);
export const architect = member("architect", null, { model: "Opus 5.6", effort: "high" });
export const reviewer = member("reviewer", null, { effort: "high" });

/** The team of Table for Two at 10:10. */
export const team: Member[] = [lead, builder1, builder2, builder3, tester1, tester2, designer, architect, reviewer];

/** As the host has them while the factory is paused; the Lead still answers. */
export const pausedTeam = (members: readonly Member[]): Member[] =>
  members.map((m) => (m.role === "lead" || m.state === "gone" ? m : { ...m, state: "paused" }));

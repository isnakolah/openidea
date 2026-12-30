/** Saving limits, and what a person can do about a start of theirs that waits at one. */
import { executeAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import { call, commands, type FactorySnapshot, type Limits, type RoleSetup, type WaitingStart } from "@/platform/ipc";
import { notifications, placeOfRoot } from "@/workbench/contributions";
import { onlyHere, refreshFactory, refused, useFactory } from "../store";
import { change } from "./change";
import { quickTokensOf } from "./limits";

const PLACES = { builder: "builders", tester: "testers" } as const;

const NAMES: Record<keyof Limits, string> = {
  cpuCores: "Processor",
  memoryGb: "Memory",
  diskGb: "Disk",
  builders: "Builders",
  testers: "Testers",
  quickTokens: "Quick task",
  spendUsd: "Spend",
  reviewMs: "Review date",
};
const FIELDS = Object.keys(NAMES) as (keyof Limits)[];

/** A limit for a quick task that is not written is the usual one. */
const valueOf = (limits: Limits, field: keyof Limits) =>
  field === "quickTokens" ? quickTokensOf(limits) : limits[field];

const changedIn = (from: Limits, to: Limits) => FIELDS.filter((f) => valueOf(from, f) !== valueOf(to, f));

/** `limits` with `fields` as `from` has them. */
const withFields = (limits: Limits, from: Limits, fields: readonly (keyof Limits)[]): Limits =>
  Object.assign({ ...limits }, ...fields.map((f) => ({ [f]: from[f] })));

/** The count a role gets with `to`, when `to` changes it; else the one it has. */
function countOf({ role, count }: RoleSetup, from: Limits, to: Limits): number {
  if (role !== "builder" && role !== "tester") return count;
  const place = PLACES[role];
  return from[place] === to[place] ? count : to[place];
}

const inStep = (team: readonly RoleSetup[], from: Limits, to: Limits): RoleSetup[] =>
  team.map((role) => ({ ...role, count: countOf(role, from, to) }));

const sameCounts = (a: readonly RoleSetup[], b: readonly RoleSetup[]) => a.every((r, i) => r.count === b[i]?.count);

/**
 * Saves `to`. How many Builders and Testers may work is written in the limits and in the team, and the factory
 * goes by the higher of the two: one that is changed is changed in both. `false`: nothing is changed.
 */
export async function changeLimits(factory: Pick<FactorySnapshot, "limits" | "team">, to: Limits): Promise<boolean> {
  const { limits: from, team } = factory;
  if (!(await change({ type: "setLimits", limits: to }))) return false;
  const counted = inStep(team, from, to);
  if (sameCounts(team, counted) || (await change({ type: "setTeam", team: counted }))) return true;
  // Somebody else may have changed another limit meanwhile.
  const now = useFactory.getState().factory?.limits ?? from;
  await change({ type: "setLimits", limits: withFields(now, from, changedIn(from, to)) });
  return false;
}

/** The team by the same rule: a number of Builders or Testers that is changed is changed in the limits too. */
export async function changeTeam(factory: Pick<FactorySnapshot, "limits" | "team">, to: RoleSetup[]): Promise<boolean> {
  const { limits: from, team } = factory;
  const limits = { ...from };
  to.forEach(({ role, count }, i) => {
    if ((role === "builder" || role === "tester") && count !== team[i]?.count) limits[PLACES[role]] = count;
  });
  if (!(await change({ type: "setTeam", team: to }))) return false;
  const same = limits.builders === from.builders && limits.testers === from.testers;
  if (same || (await change({ type: "setLimits", limits }))) return true;
  await change({ type: "setTeam", team: [...team] });
  return false;
}

/** `changeLimits` with a notice that puts back what it changed. */
export async function changeLimitsAndTell(factory: FactorySnapshot, to: Limits): Promise<boolean> {
  const { limits: before, team } = factory;
  if (!(await changeLimits(factory, to))) return false;
  notifications().notify({
    level: "info",
    title: "The limits are changed.",
    key: "factory.limits.changed",
    actions: [{ label: "Undo", undo: true, run: onlyHere(() => void putBack(before, team, to)) }],
  });
  return true;
}

/** Takes back what `to` changed. What was changed again since, in the limits or in the team, stays and is named. */
async function putBack(before: Limits, team: readonly RoleSetup[], to: Limits): Promise<void> {
  await refreshFactory();
  const { factory } = useFactory.getState();
  if (!factory) return;
  const { limits: now } = factory;
  const changed = changedIn(before, to);
  const stays = new Set(
    changed.filter((f) => valueOf(now, f) !== valueOf(to, f) && valueOf(now, f) !== valueOf(before, f)),
  );
  const back = changed.filter((f) => !stays.has(f));
  if (back.length > 0 && !(await change({ type: "setLimits", limits: withFields(now, before, back) }))) return;
  const members = useFactory.getState().factory?.team ?? factory.team;
  const counted = members.map((role) => {
    const had = team.find((r) => r.role === role.role);
    const given = had && countOf(had, before, to);
    if (!had || given === had.count || role.count === had.count) return role;
    if (role.count === given) return { ...role, count: had.count };
    if (role.role === "builder" || role.role === "tester") stays.add(PLACES[role.role]);
    return role;
  });
  if (!sameCounts(members, counted) && !(await change({ type: "setTeam", team: counted }))) return;
  if (stays.size === 0) return;
  const names = changed.flatMap((f) => (stays.has(f) ? [tx(NAMES[f])] : [])).join(t("factory.comma"));
  notifications().notify({
    level: "info",
    title: tx`Not put back, because it was changed again: ${names}`,
    key: "factory.limits.changed",
  });
}

/** The person's own start goes past the limit, this once. The action says so and reads the factory again. */
export const startNow = (id: string, name: string): Promise<unknown> =>
  executeAction("factory.starts.now", { id, name });

/** Gives up the person's own start, which has no process yet. */
export async function doNotStart(start: WaitingStart, name: string): Promise<void> {
  const task = /^#(\d+)$/.exec(start.place ?? "")?.[1];
  const wanted = task === undefined ? null : Number(task);
  try {
    const waiting = (await call(commands.runPlaceList())).filter(
      (run) => !run.running && run.name === start.config && run.owner?.kind === "you",
    );
    // Two places can start the same configuration; a worktree that is not known here has no task to go by.
    const placed = waiting.map((run) => ({ run, place: placeOfRoot(run.root) }));
    const { run } =
      placed.find(({ place }) => place && place.task === wanted) ??
      (placed.length === 1 && !placed[0]!.place ? placed[0]! : { run: null });
    if (!run) {
      refused("It does not wait any more", tx`${name} started or was stopped meanwhile.`);
      return void refreshFactory();
    }
    await call(commands.runStop(run.id));
  } catch (e) {
    refused("The start could not be given up", e);
    return;
  }
  notifications().notify({ level: "info", title: tx`${name} will not start.`, key: `run.notStarted:${name}` });
  await refreshFactory();
}

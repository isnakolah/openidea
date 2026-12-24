/** Saving limits, and what a person can do about a start of theirs that waits at one. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, type FactorySnapshot, type Limits, type RoleSetup, type WaitingStart } from "@/platform/ipc";
import { notifications, placeOfRoot } from "@/workbench/contributions";
import { refreshFactory, refused, useFactory } from "../store";
import { change } from "./change";

const PLACES = { builder: "builders", tester: "testers" } as const;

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
  await change({ type: "setLimits", limits: from });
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

/** `changeLimits` with a notice that puts everything back. */
export async function changeLimitsAndTell(factory: FactorySnapshot, to: Limits): Promise<boolean> {
  const { limits: before, team } = factory;
  if (!(await changeLimits(factory, to))) return false;
  notifications().notify({
    level: "info",
    title: "The limits are changed. Nothing that runs is stopped.",
    key: "factory.limits.changed",
    actions: [{ label: "Undo", undo: true, run: () => void putBack(before, team, to) }],
  });
  return true;
}

/** Takes back what `to` changed; what somebody changed in the team since stays. */
async function putBack(before: Limits, team: readonly RoleSetup[], to: Limits): Promise<void> {
  if (!(await change({ type: "setLimits", limits: before }))) return;
  const now = useFactory.getState().factory?.team;
  if (!now) return;
  const counted = now.map((role) => {
    const had = team.find((r) => r.role === role.role);
    const given = had && countOf(had, before, to);
    return given !== had?.count && role.count === given ? { ...role, count: had!.count } : role;
  });
  if (!sameCounts(now, counted)) await change({ type: "setTeam", team: counted });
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

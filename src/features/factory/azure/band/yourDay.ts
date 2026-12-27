/**
 * Your day: what the signed-in person needs today, from what the store already reads and from where
 * their merged changes run. Approvals that wait, alerts where their changes run, their changes that
 * fail, PIM roles that end today, and where their changes got to today. Pure: times come in.
 */
import { tx } from "@/platform/i18n";
import type { AdoApproval, AzFiredAlert, AzRole } from "@/platform/ipc";
import { clock, duration } from "../../shared/format";
import type { Delivery } from "../delivery";
import { worst, type AzState } from "../parts/Mark";
import { leftUntil, timeOf } from "../pages/numbers";
import type { AzureRoute } from "../store";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** A role that ends within this is in "Runs out today". */
const ENDING_MS = 4 * HOUR;
/** The most rows a group shows; the rest are counted. */
export const DAY_ROWS = 6;

/** A merged change of the person's, with where it runs. */
export interface DayChange {
  task: number;
  /** As the board names it: `ORD-812`. */
  name: string;
  pr: number;
  delivery: Delivery;
}

export interface DayInput {
  now: number;
  firing: readonly AzFiredAlert[];
  approvals: readonly AdoApproval[];
  /** Active PIM roles. */
  roles: readonly AzRole[];
  changes: readonly DayChange[];
  label: (env: string) => string;
}

export interface DayItem {
  key: string;
  state: AzState;
  title: string;
  detail: string;
  /** Where it opens in the Azure view. */
  route: AzureRoute | null;
  /** The run it opens in Pipelines, instead. */
  run: number | null;
}

export interface DayGroup {
  id: "waiting" | "ending" | "today";
  title: string;
  items: DayItem[];
}

const RANK: readonly AzState[] = ["failing", "waits", "watch", "deploying", "healthy", "notYet"];
const byState = (a: DayItem, b: DayItem) => RANK.indexOf(a.state) - RANK.indexOf(b.state);

/** The start of the local day of `now`. */
const dayStart = (now: number) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export function yourDay(input: DayInput): DayGroup[] {
  const { now, changes, label } = input;
  const waiting: DayItem[] = [];
  const ending: DayItem[] = [];
  const today: DayItem[] = [];

  // Approvals, with the change they hold where it is known.
  for (const a of input.approvals) {
    const change = changes.find((c) => c.delivery.runs.some((r) => r.run.id === a.runId));
    const asked = timeOf(a.createdOn);
    const waited = asked === null ? null : duration(Math.max(0, now - asked));
    const what = a.pipelineName ?? tx("A pipeline");
    const stage = a.stageName ?? "";
    waiting.push({
      key: `approval ${a.id}`,
      state: "waits",
      title: stage ? tx`Approve ${what} at ${stage}` : tx`Approve ${what}`,
      detail: [change?.name, a.runId !== null ? `#${a.runId}` : null, waited && tx`waits ${waited}`]
        .filter(Boolean)
        .join(" · "),
      route: a.runId === null ? { tab: "pipelines" } : null,
      run: a.runId,
    });
  }

  // Changes that fail, and alerts where a change runs.
  const live = new Map<string, string[]>();
  for (const c of changes)
    for (const env of c.delivery.envs) {
      if (env.state === "notYet") continue;
      live.set(env.name, [...(live.get(env.name) ?? []), c.name]);
      if (env.state === "failing")
        waiting.push({
          key: `failing ${c.task} ${env.name}`,
          state: "failing",
          title: tx`${c.name} fails in ${label(env.name)}`,
          detail: env.issues[0] ?? (env.run ? `${env.run.definitionName} #${env.run.id}` : ""),
          route: env.run ? null : { tab: "pipelines" },
          run: env.run?.id ?? null,
        });
    }
  let elsewhere = 0;
  for (const a of input.firing) {
    const names = a.environment ? live.get(a.environment) : undefined;
    if (!names) {
      elsewhere++;
      continue;
    }
    const started = timeOf(a.startedAt);
    const since = started === null ? "" : clock(started);
    const env = label(a.environment!);
    const who = names.slice(0, 2).join(", ");
    waiting.push({
      key: `alert ${a.id}`,
      state: "failing",
      title: tx`${a.name} fires in ${env}`,
      detail: since ? tx`Since ${since} · where ${who} runs` : tx`Where ${who} runs`,
      route: { tab: "alerts" },
      run: null,
    });
  }
  if (elsewhere > 0)
    waiting.push({
      key: "alerts elsewhere",
      state: "watch",
      title: elsewhere === 1 ? tx("1 more alert fires") : tx`${elsewhere} more alerts fire`,
      detail: tx("Not where your changes run"),
      route: { tab: "alerts" },
      run: null,
    });

  // Roles that end today.
  for (const r of input.roles) {
    const left = leftUntil(r.endAt, now);
    if (left === null || left <= 0 || left > ENDING_MS) continue;
    const end = clock(timeOf(r.endAt)!);
    const remaining = duration(left);
    const role = r.roleName;
    const scope = r.scopeName || r.scope;
    ending.push({
      key: `role ${r.id}`,
      state: left <= 30 * MINUTE ? "waits" : "watch",
      title: tx`Your ${role} role on ${scope}`,
      detail: tx`Ends ${end}, ${remaining} left`,
      route: { tab: "access" },
      run: null,
    });
  }

  // Where the changes got to today.
  const start = dayStart(now);
  for (const c of changes)
    for (const env of c.delivery.envs) {
      const at = timeOf(env.at);
      if (at === null || at < start || env.state === "notYet") continue;
      const where = label(env.name);
      const time = clock(at);
      const pr = c.pr;
      today.push({
        key: `today ${c.task} ${env.name}`,
        state: env.state,
        title:
          env.state === "waits"
            ? tx`${c.name} waits for approval to ${where}`
            : env.state === "deploying"
              ? tx`${c.name} deploys to ${where}`
              : tx`${c.name} reached ${where}`,
        detail: tx`Pull request ${pr} · ${time}`,
        route: null,
        run: env.run?.id ?? null,
      });
    }

  const groups: DayGroup[] = [
    { id: "waiting", title: tx("Waiting for you"), items: waiting.sort(byState) },
    { id: "ending", title: tx("Runs out today"), items: ending.sort(byState) },
    { id: "today", title: tx("Your changes today"), items: today.sort(byState) },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** The worst of the day: what the section's mark says. */
export const dayState = (groups: readonly DayGroup[]): AzState =>
  worst(groups.flatMap((g) => g.items.map((i) => i.state)));

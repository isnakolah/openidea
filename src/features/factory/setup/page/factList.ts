/** What was found out about the project, in nine short facts. */
import { t, tx } from "@/platform/i18n";
import type { Delegation, Limits, Setup, SetupFacts, SetupLook, TriedCommand } from "@/platform/ipc";
import { dollars } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import type { FactId } from "../store";
import { capital, firstOf, listed, nameOfPath, seconds } from "./names";

export interface Fact {
  id: FactId;
  name: string;
  /** `null`: not read yet. */
  value: string | null;
  /** A command, drawn as code. */
  code?: boolean;
  meta?: string;
  mark?: "ok" | "busy" | "wrong";
  /** The whole fact in words. */
  say: string;
}

/** The facts as they stand together: how it is built, what the team may do, what it goes by. */
const GROUPS: readonly (readonly FactId[])[] = [
  ["build", "tests", "run"],
  ["finish", "only", "limits"],
  ["follow", "tickets", "left"],
];

/** The menus say what can be chosen; the other facts open where they come from. */
export const isMenu = (id: FactId): id is "finish" | "limits" => id === "finish" || id === "limits";

type Said = Pick<Fact, "value" | "code" | "meta" | "mark">;

/** The host reads in this order, a ninth of the line for each. */
const FILES_READ = 2;
const TICKETS_READ = 4;
const BRANCHES_READ = 1;

/** Whether the first `steps` of the reading are over, so that finding nothing means there is nothing. */
function isRead({ reading, stopped, share }: Setup, steps: number): boolean {
  if (reading) return share != null && share * 9 > steps + 0.999;
  return !stopped;
}

function failing({ failing: names, passed, total }: TriedCommand): string {
  const count = passed !== null && total !== null ? total - passed : names.length;
  if (!count) return tx("fails");
  return total === null ? t("factory.setup.fail", { count }) : t("factory.setup.failOf", { count, total });
}

function commandSaid(which: "build" | "tests", tried: TriedCommand | undefined, read: boolean): Said {
  if (!tried?.command) return { value: read ? tx("None found") : null };
  const said = { value: tried.command, code: true };
  switch (tried.state) {
    case "trying":
      return { ...said, meta: tx("trying it"), mark: "busy" };
    case "passed": {
      const count = which === "tests" ? tried.passed : null;
      const took = tried.ms === null ? tx("it works") : seconds(tried.ms);
      return { ...said, meta: count === null ? took : t("factory.setup.pass", { count }), mark: "ok" };
    }
    case "failed":
      return { ...said, meta: failing(tried), mark: "wrong" };
    case "canNotRun": {
      const tool = which === "build" ? tried.missing?.name : undefined;
      return { ...said, meta: tool ? tx`${tool} is missing` : tx("can't run yet"), mark: "wrong" };
    }
    default:
      return { ...said, meta: tx("not tried yet") };
  }
}

export type Finish = "pullRequest" | "merge" | "ask";

export function finishOf({ landing, autoLand }: Delegation): Finish {
  if (landing?.type === "pullRequest") return "pullRequest";
  return autoLand ? "merge" : "ask";
}

/** Where finished work goes. */
export const targetOf = ({ landing, branch }: Delegation): string =>
  (landing?.type === "pullRequest" && landing.target) || branch;

export function withFinish(delegation: Delegation, finish: Finish): Delegation {
  if (finish === "pullRequest")
    return {
      ...delegation,
      autoLand: true,
      landing: delegation.landing?.type === "pullRequest" ? delegation.landing : { type: "pullRequest", target: null },
    };
  return { ...delegation, autoLand: finish === "merge", landing: { type: "merge" } };
}

function finishSaid(delegation: Delegation): string {
  const finish = finishOf(delegation);
  if (finish === "pullRequest") return tx`Pull request to ${targetOf(delegation)}`;
  return finish === "merge" ? tx`Merged into ${delegation.branch}` : tx("You decide each time");
}

type AtOnce = Pick<Limits, "builders" | "testers" | "spendUsd">;

export const PRESETS: readonly AtOnce[] = [
  { builders: 1, testers: 1, spendUsd: 15 },
  { builders: 3, testers: 2, spendUsd: 40 },
  { builders: 5, testers: 3, spendUsd: 80 },
];

export const isAtOnce = (limits: AtOnce, preset: AtOnce): boolean =>
  limits.builders === preset.builders && limits.testers === preset.testers && limits.spendUsd === preset.spendUsd;

export const limitsSaid = ({ builders, testers, spendUsd }: AtOnce): string =>
  listed([
    t("factory.setup.builders", { count: builders }),
    t("factory.setup.testers", { count: testers }),
    spendUsd === null ? tx("no spend limit") : dollars(spendUsd),
  ]);

/** What the host asks about in any project. */
const ALWAYS = ["Publish or deploy", "Delete for good"];

function onlySaid({ protected: paths, alwaysAsk }: Delegation): string {
  if (paths.length) return capital(firstOf([...new Set(paths.map(nameOfPath))]));
  if (ALWAYS.every((what) => alwaysAsk.includes(what))) return tx("Publishing, deleting");
  return alwaysAsk.length ? firstOf(alwaysAsk.map(worded)) : tx("Nothing is set");
}

function followSaid(follows: SetupFacts["follows"], read: boolean): string | null {
  const skills = follows.filter((f) => f.skill).length;
  const files = [...new Set(follows.filter((f) => !f.skill).map((f) => f.path.split("/").at(-1)!))];
  if (!follows.length) return read ? tx("Nothing yet") : null;
  return listed([
    ...(files.length ? [firstOf(files)] : []),
    ...(skills ? [t("factory.setup.skills", { count: skills })] : []),
  ]);
}

const TRACKERS: Readonly<Record<string, string>> = { jira: "Jira", azure: "Azure DevOps", github: "GitHub" };

function ticketsSaid(setup: Setup, look: SetupLook | null): Said {
  const counts = setup.facts?.tickets ?? [];
  const live = setup.reading ? setup.sources.find((s) => s.state === "reading" && TRACKERS[s.id]) : undefined;
  if (live)
    return {
      value: TRACKERS[live.id]!,
      meta: live.total === null ? tx("reading it") : tx`${live.read} of ${live.total}`,
      mark: "busy",
    };
  const main = counts.find((c) => c.read > 0);
  if (main) return { value: tx`${main.tracker}, ${main.mine} of ${main.total ?? main.read} for you` };
  if (counts.length) return { value: listed(counts.map((c) => c.tracker)) };
  if (!isRead(setup, TICKETS_READ)) return { value: null };
  // A tracker the project names and nobody is signed in to.
  const shut = setup.sources.find((s) => s.state === "notSignedIn" && look?.trackers.includes(TRACKERS[s.id] ?? ""));
  if (shut) return { value: TRACKERS[shut.id]!, meta: tx("not signed in"), mark: "wrong" };
  return { value: tx("No tracker is connected") };
}

function leftSaid(setup: Setup): string | null {
  const count = (setup.facts?.left ?? []).filter((f) => !f.here).length;
  if (count) return t("factory.setup.folders", { count });
  return isRead(setup, BRANCHES_READ) ? tx("This folder") : null;
}

function said(id: FactId, setup: Setup, look: SetupLook | null): Said {
  const { facts, delegation, limits, host } = setup;
  const files = isRead(setup, FILES_READ);
  switch (id) {
    case "build":
    case "tests":
      return commandSaid(id, facts?.[id], files);
    case "run":
      return { value: facts?.runs.length ? firstOf(facts.runs) : files ? tx("None found") : null };
    case "finish":
      return { value: finishSaid(delegation) };
    case "only":
      return { value: delegation.protected.length || files ? onlySaid(delegation) : null };
    case "limits":
      return { value: limitsSaid(limits), meta: host.kind === "server" ? tx`on the server ${host.name}` : undefined };
    case "follow":
      return { value: followSaid(facts?.follows ?? [], files) };
    case "tickets":
      return ticketsSaid(setup, look);
    case "left":
      return { value: leftSaid(setup) };
  }
}

const NAMES: Readonly<Record<FactId, string>> = {
  build: "Build",
  tests: "Tests",
  run: "Run",
  finish: "Finished work",
  only: "Only you",
  limits: "Limits",
  follow: "Follows",
  tickets: "Tickets",
  left: "Left alone",
};

export function factGroups(setup: Setup, look: SetupLook | null): Fact[][] {
  return GROUPS.map((ids) =>
    ids.map((id) => {
      const name = tx(NAMES[id]);
      const { value, meta, ...rest } = said(id, setup, look);
      const say =
        value === null
          ? tx`${name}: not read yet`
          : meta
            ? t("factory.setup.factWith", { name, value, meta })
            : t("factory.setup.fact", { name, value });
      return { id, name, value, meta, say, ...rest };
    }),
  );
}

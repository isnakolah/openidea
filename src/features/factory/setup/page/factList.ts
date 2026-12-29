/** What was found out about the project, in short facts. */
import { t, tx } from "@/platform/i18n";
import type { Delegation, LeftFolder, Limits, Setup, SetupFacts, SetupLook, TriedCommand } from "@/platform/ipc";
import { dollars } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { isLeftOut, LEFT_OUT, TRACKERS } from "../../shared/trackers";
import { workflowSaid, type WorkflowFacts } from "../../shared/workflow";
import type { FactId } from "../store";
import { capital, firstOf, listed, nameOfPath, seconds } from "./names";

export interface Fact {
  id: FactId;
  name: string;
  /** `null`: not read yet. */
  value: string | null;
  /** What the value has no room to name, counted; never cut. */
  rest?: string;
  /** Where there is no room for both, the rest is cut and the value stays whole. */
  restGives?: boolean;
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
  ["branch", "workflow", "only", "limits"],
  ["follow", "tickets", "left", "design"],
];

/** The menus say what can be chosen; the other facts open where they come from. */
export type MenuFact = "branch" | "limits" | "design";
const MENUS: ReadonlySet<FactId> = new Set<MenuFact>(["branch", "limits", "design"]);
export const isMenu = (id: FactId): id is MenuFact => MENUS.has(id);

type Said = Pick<Fact, "value" | "rest" | "restGives" | "code" | "meta" | "mark">;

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

type Finish = "pullRequest" | "merge" | "ask";

export function finishOf({ landing, autoLand }: Delegation): Finish {
  if (landing?.type === "pullRequest") return "pullRequest";
  return autoLand ? "merge" : "ask";
}

/** Jira is one of the project's sources, so that a task can have a ticket there. */
const hasJira = ({ sources, facts }: Setup): boolean =>
  sources.some((s) => s.id === "jira" && s.state !== "skipped" && s.state !== "notSignedIn") ||
  !!facts?.tickets.some((c) => c.tracker === TRACKERS.jira);

export const workflowOf = (setup: Setup, look: SetupLook | null): WorkflowFacts => ({
  delegation: setup.delegation,
  // Before the files are read nobody knows whether there are tests.
  tests: setup.facts?.tests.command ?? (setup.facts && isRead(setup, FILES_READ) ? null : undefined),
  jira: hasJira(setup),
  canOpenPullRequests: !!look?.canOpenPullRequests,
});

/** The branch the factory works from, and where the person is when that is another. */
function branchSaid({ facts, delegation: { branch } }: Setup, read: boolean): Said {
  const known = facts?.branch;
  if (!known) return { value: read ? branch : null };
  const { main, here, ahead } = known;
  if (here === branch) {
    if (here === main) return { value: branch };
    const meta = ahead ? t("factory.setup.mainIsBehind", { branch: main, count: ahead }) : tx("you work here");
    return { value: branch, meta };
  }
  return {
    value: branch,
    meta: ahead ? t("factory.setup.youAreAhead", { branch: here, count: ahead }) : tx`you are on ${here}`,
  };
}

/** What becomes of the person's branches, in one or two sentences. */
export function branchesSaid(delegation: Delegation): string {
  return finishOf(delegation) === "pullRequest"
    ? tx("Each task works on a branch of its own; yours stay as they are.")
    : tx`Each task works on a branch of its own. Finished work goes into ${delegation.branch}; your other branches stay as they are.`;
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

function onlySaid({ protected: paths, alwaysAsk }: Delegation): Said {
  if (paths.length) {
    const { value, rest } = firstOf([...new Set(paths.map(nameOfPath))]);
    return { value: capital(value), rest };
  }
  if (ALWAYS.every((what) => alwaysAsk.includes(what))) return { value: tx("Publishing, deleting") };
  return alwaysAsk.length ? firstOf(alwaysAsk.map(worded)) : { value: tx("Nothing is set") };
}

function followSaid(follows: SetupFacts["follows"], read: boolean): Said {
  const skills = follows.filter((f) => f.skill).length;
  const files = [...new Set(follows.filter((f) => !f.skill).map((f) => f.path.split("/").at(-1)!))];
  if (!follows.length) return { value: read ? tx("Nothing yet") : null };
  const some = skills ? [t("factory.setup.skills", { count: skills })] : [];
  if (!files.length) return { value: listed(some) };
  const { value, rest } = firstOf(files);
  const more = [...(rest ? [rest] : []), ...some];
  return { value, rest: more.length ? listed(more) : undefined };
}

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
  if (main) {
    const { tracker, mine, total } = main;
    // Without a total only the person's own were asked for, so there is nothing to compare with.
    return { value: total === null ? tx`${tracker}, ${mine} for you` : tx`${tracker}, ${mine} of ${total} for you` };
  }
  if (counts.length) return { value: listed(counts.map((c) => c.tracker)) };
  if (!isRead(setup, TICKETS_READ)) return { value: null };
  // A tracker the project names and nobody is signed in to.
  const shut = setup.sources.find((s) => s.state === "notSignedIn" && look?.trackers.includes(TRACKERS[s.id] ?? ""));
  if (shut) return { value: TRACKERS[shut.id]!, meta: tx("not signed in"), mark: "wrong" };
  const out = setup.sources.filter((s) => TRACKERS[s.id] && isLeftOut(s));
  if (out.length) return { value: listed(out.map((s) => TRACKERS[s.id]!)), meta: worded(LEFT_OUT) };
  return { value: tx("No tracker is connected") };
}

/** The folders of the person the team works beside, the project's own always among them. */
export function leftFolders({ facts }: Setup, project: string): LeftFolder[] {
  const left = facts?.left ?? [];
  return left.some((f) => f.here) ? left : [{ path: project, uncommitted: 0, here: true }, ...left];
}

function leftSaid(setup: Setup): string | null {
  if (!setup.facts?.left.length && !isRead(setup, BRANCHES_READ)) return null;
  const count = leftFolders(setup, "").length;
  return count === 1 ? tx("This folder") : tx`${count} folders of yours`;
}

/** Where the designs are kept, and what draws the screens that are built. */
function designSaid({ by, capture }: NonNullable<Setup["design"]>): string {
  if (by === "browser") return tx("In .openidea/design. Built is filled by the browser");
  if (by === "pictures" || !capture) return tx("In .openidea/design. Built is filled by the Tester’s pictures");
  return tx`In .openidea/design. Built is filled by ${capture}`;
}

function said(id: FactId, setup: Setup, look: SetupLook | null): Said {
  const { facts, delegation, limits, host } = setup;
  const files = isRead(setup, FILES_READ);
  switch (id) {
    case "build":
    case "tests":
      return commandSaid(id, facts?.[id], files);
    case "run":
      return facts?.runs.length ? firstOf(facts.runs) : { value: files ? tx("None found") : null };
    case "branch":
      return branchSaid(setup, isRead(setup, BRANCHES_READ));
    case "workflow":
      return { ...workflowSaid(workflowOf(setup, look)), restGives: true };
    case "only":
      return delegation.protected.length || files ? onlySaid(delegation) : { value: null };
    case "limits":
      return { value: limitsSaid(limits), meta: host.kind === "server" ? tx`on the server ${host.name}` : undefined };
    case "follow":
      return followSaid(facts?.follows ?? [], files);
    case "tickets":
      return ticketsSaid(setup, look);
    case "left":
      return { value: leftSaid(setup) };
    case "design":
      return { value: designSaid(setup.design ?? { by: "pictures", capture: null }) };
  }
}

const NAMES: Readonly<Record<FactId, string>> = {
  build: "Build",
  tests: "Tests",
  run: "Run",
  branch: "Branch",
  workflow: "Workflow",
  only: "Only you",
  limits: "Limits",
  follow: "Follows",
  tickets: "Tickets",
  left: "Left alone",
  design: "Design",
};

export function factGroups(setup: Setup, look: SetupLook | null): Fact[][] {
  return GROUPS.map((ids) =>
    ids.map((id) => {
      const name = tx(NAMES[id]);
      const { value, rest, meta, ...marks } = said(id, setup, look);
      const whole = value !== null && rest ? listed([value, rest]) : value;
      const say =
        whole === null
          ? tx`${name}: not read yet`
          : meta
            ? t("factory.setup.factWith", { name, value: whole, meta })
            : t("factory.setup.fact", { name, value: whole });
      return { id, name, value, rest, meta, say, ...marks };
    }),
  );
}

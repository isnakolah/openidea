/** How a task goes from asked to landed, as the setup head and the Team page show and change it. */
import { tx } from "@/platform/i18n";
import type { Delegation, LandingMode, TaskWay, WorkSteps } from "@/platform/ipc";

export type StepId = "ask" | "checks" | "build" | "commits" | "test" | "look" | "suite" | "lands";

export interface WorkflowStep {
  id: StepId;
  name: string;
  note: string;
  on: boolean;
  /** Has a tick box. */
  tick: boolean;
  /** Why its tick can't be changed, empty when there is nothing to say; `null` when it can. */
  fixed: string | null;
}

export interface WorkflowFacts {
  delegation: Delegation;
  /** The command of the whole suite; `null`: there is none, `undefined`: it is not known here. */
  tests: string | null | undefined;
  jira: boolean;
  canOpenPullRequests: boolean;
}

const QUICK: WorkSteps = { checks: false, commits: false, test: false };
const WITH_CHECKS: WorkSteps = { checks: true, commits: true, test: true };

/** Finished work goes out as a pull request, and each task needs a ticket. */
export const goesOut = ({ landing }: Delegation): boolean => landing?.type === "pullRequest";
/** A pull request takes all of them, whatever is stored, and so does a factory that is older than these steps. */
const workOf = (delegation: Delegation): WorkSteps =>
  goesOut(delegation) ? WITH_CHECKS : (delegation.steps ?? WITH_CHECKS);
/** Where nobody tests it, the person looks, whatever is stored. */
export const looks = (delegation: Delegation): boolean =>
  goesOut(delegation) || !delegation.autoLand || !workOf(delegation).test;
/** The branch finished work goes to. */
export const into = ({ landing, branch }: Delegation): string =>
  (landing?.type === "pullRequest" && landing.target) || branch;

export function isQuick(delegation: Delegation): boolean {
  const { checks, commits, test } = workOf(delegation);
  return !checks && !commits && !test;
}

/** Why no task is quick here. */
export const ticketNeeded = () => tx("Each task needs a ticket here, so none is quick.");

/** `null`: steps of their own. */
export function chosenOf(delegation: Delegation): TaskWay | null {
  if (isQuick(delegation)) return "quick";
  const { checks, commits, test } = workOf(delegation);
  return checks && commits && test ? "withChecks" : null;
}

export function stepsOf({ delegation, tests, jira }: WorkflowFacts): WorkflowStep[] {
  const { checks, commits, test } = workOf(delegation);
  const out = goesOut(delegation);
  const branch = into(delegation);
  const step = (id: StepId, name: string, note: string, more: Partial<WorkflowStep> = {}): WorkflowStep => ({
    id,
    name,
    note,
    on: true,
    tick: true,
    fixed: null,
    ...more,
  });
  const needed = out ? tx("A pull request needs every step.") : null;
  const suite =
    tests === undefined
      ? tx`Once, with it in ${branch}`
      : tests
        ? tx`${tests}, once, with it in ${branch}`
        : tx`A build, once, with it in ${branch}`;
  const look = out
    ? tx("You agree before a pull request is opened")
    : test
      ? null
      : tx("Nobody else looks at a quick task");
  return [
    step("ask", tx("You ask"), out && jira ? tx("A ticket in Jira") : tx("On the board"), { tick: false, fixed: "" }),
    step("checks", tx("Checks first"), tx("The Lead writes what must be true"), {
      on: checks,
      fixed: needed,
    }),
    step("build", tx("Build"), tx("A Builder, in a folder and branch of its own"), { fixed: "" }),
    step("commits", tx("Clean commits"), tx("A Committer"), { on: commits, fixed: needed }),
    step("test", tx("Test"), tx("A Tester, in another copy"), { on: test, fixed: needed }),
    step("look", tx("You look"), tx("It runs in front of you"), { on: looks(delegation), fixed: look }),
    step("suite", tx("Whole suite"), suite, { fixed: "" }),
    step("lands", tx("Lands"), out ? tx`Pull request to ${branch}` : tx`In ${branch}`, { tick: false, fixed: "" }),
  ];
}

/** The steps a task takes here, as the Team page tells them. */
export function stepsTaken(facts: WorkflowFacts): WorkflowStep[] {
  const { delegation, jira } = facts;
  const steps = stepsOf(facts).filter((step) => step.on);
  if (!goesOut(delegation)) return steps;
  return steps.map((step) =>
    step.id === "ask" && jira
      ? { ...step, note: tx("On the board, or a ticket in Jira") }
      : step.id === "lands"
        ? { ...step, name: tx("Pull request"), note: tx`To ${into(delegation)}, reviewed by people` }
        : step,
  );
}

/** The workflow in two short parts: what it is, and how it ends. */
export function workflowSaid({ delegation }: WorkflowFacts): { value: string; rest: string } {
  const branch = into(delegation);
  const way = chosenOf(delegation);
  const value = way === "quick" ? tx("Quick") : way ? tx("With checks") : tx("Your own steps");
  if (goesOut(delegation)) return { value, rest: tx`by pull request to ${branch}` };
  return { value, rest: looks(delegation) ? tx`you look, into ${branch}` : tx`into ${branch} by itself` };
}

/** How many agents a task gets. */
export function agentsOf(delegation: Delegation): number {
  const { checks, commits, test } = workOf(delegation);
  return 1 + [checks, commits, test].filter(Boolean).length;
}

/** Sets every tick and keeps where it lands. */
export const withWay = (delegation: Delegation, way: TaskWay): Delegation => ({
  ...delegation,
  steps: way === "quick" && !goesOut(delegation) ? QUICK : WITH_CHECKS,
  autoLand: goesOut(delegation) && delegation.autoLand,
});

/** Turns one step on or off, with the steps that are tied to it. A step without a tick stays as it is. */
export function withStep(delegation: Delegation, step: StepId, on: boolean): Delegation {
  const now = workOf(delegation);
  if (goesOut(delegation)) return { ...delegation, steps: now };
  switch (step) {
    case "checks":
      // A Tester goes through the checks.
      return on
        ? { ...delegation, steps: { ...now, checks: true } }
        : { ...delegation, steps: { ...now, checks: false, test: false }, autoLand: false };
    case "commits":
      return { ...delegation, steps: { ...now, commits: on } };
    case "test":
      return on
        ? { ...delegation, steps: { ...now, checks: true, test: true } }
        : { ...delegation, steps: { ...now, test: false }, autoLand: false };
    case "look":
      return on || now.test ? { ...delegation, autoLand: !on } : delegation;
    default:
      return delegation;
  }
}

/** Another place to land. A pull request puts every step on; coming back from it they stay on, and the person looks. */
export const withLanding = (delegation: Delegation, to: LandingMode): Delegation => ({
  ...delegation,
  landing: to,
  steps: to.type === "pullRequest" ? WITH_CHECKS : workOf(delegation),
  autoLand: to.type === "pullRequest" || (!goesOut(delegation) && delegation.autoLand),
});

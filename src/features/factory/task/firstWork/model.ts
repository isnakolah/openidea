/** The first work in a repository: what the page of a task asks once before the team may work there. */
import { t, tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, OverviewLine, TaskCard, TaskDetail, TriedCommand } from "@/platform/ipc";
import { listed, seconds } from "../../setup/page/names";
import { worded } from "../../shared/hostWords";
import { canBePlaced, repositoryOf } from "../../shared/repository";
import type { RepositorySummary, Terms, WithRepositories } from "../../shared/repositoryTypes";
import { stageOf } from "../standing";

type Known = Pick<FactorySnapshot, "decisions" | "projectId"> & WithRepositories;

export interface FirstWorkAsk {
  repository: RepositorySummary;
  /** The page it is shown on. */
  task: number;
  /** Every task that goes on after the answer. */
  waiting: readonly number[];
}

export const isFirstWork = (d: Partial<Pick<Decision, "kind">>): boolean => d.kind === "firstWork";

/** Whether `d` is the question that `task` waits with: one question is for every task of its repository. */
export const asksFor = (d: Decision, task: number): boolean =>
  isFirstWork(d) && (d.task === task || d.blocks.includes(task));

/** Not begun: its repository can still be chosen. */
export const canMove = (detail: TaskDetail): boolean =>
  detail.card.hold?.reason !== "setAside" &&
  canBePlaced(detail.card) &&
  stageOf(detail) === "planned" &&
  detail.rounds.length === 0 &&
  detail.candidates.length === 0 &&
  !detail.workspace.branch;

/** What the page of `detail` has to ask; `null` where the team works already, or nothing waits for it. */
export function firstWorkOf(detail: TaskDetail, factory: Known | null | undefined): FirstWorkAsk | null {
  const { card } = detail;
  if (!factory || card.state === "done" || card.hold?.reason === "setAside") return null;
  const repository = repositoryOf(card, factory);
  if (repository?.work !== "asked") return null;
  const asked = factory.decisions.find((d) => d.state === "waiting" && asksFor(d, card.id));
  return { repository, task: card.id, waiting: [...new Set([card.id, ...(asked?.blocks ?? [])])] };
}

/** Why finished work can't land there, as the newest look of the host found it. */
export const noLanding = ({ landing }: Pick<RepositorySummary, "landing">): string | null =>
  landing.type === "nowhere" ? landing.why : null;

export type CommandField = "build" | "tests";

export interface Note {
  mark: "ok" | "wrong" | "none";
  text: string;
  /** What has no room beside the command. */
  tip?: string;
}

function failing({ failing: names, passed, total }: TriedCommand): string {
  const count = passed !== null && total !== null ? total - passed : names.length;
  if (!count) return tx("fails");
  return total === null ? t("factory.setup.fail", { count }) : t("factory.setup.failOf", { count, total });
}

function passing(field: CommandField, { passed, ms }: TriedCommand): string {
  if (field === "tests" && passed !== null) return t("factory.setup.pass", { count: passed });
  return ms === null ? tx("it works") : seconds(ms);
}

/** How `command` went. One that nobody tried as it is written now is tried after the approval. */
export function commandNote(field: CommandField, command: string, tried: readonly TriedCommand[]): Note {
  const line = command.trim();
  if (!line) return { mark: "none", text: tx("None, so it is not run") };
  const was = tried.find((one) => one.command === line);
  switch (was?.state) {
    case "passed": {
      const how = passing(field, was);
      return { mark: "ok", text: tx`Tried in a copy: ${how}` };
    }
    case "failed": {
      const names = was.failing.map((f) => f.name);
      const tip = names.length ? names.join("\n") : was.note && worded(was.note);
      const how = failing(was);
      return { mark: "wrong", text: tx`Tried in a copy: ${how}`, ...(tip && { tip }) };
    }
    case "canNotRun": {
      const tool = was.missing?.name;
      const tip = was.missing?.said ?? (was.note && worded(was.note));
      return { mark: "wrong", text: tool ? tx`${tool} is missing` : tx("can't run yet"), ...(tip && { tip }) };
    }
    default:
      return { mark: "none", text: tx("Tried when you approve") };
  }
}

/**
 * How far the host is with the repository `card` waits for: the commands that were tried, and last what it does now.
 * `null` while nothing is known of it.
 */
export function preparingLines(card: TaskCard, factory: WithRepositories): OverviewLine[] | null {
  const repository = card.hold?.reason === "repository" ? repositoryOf(card, factory) : null;
  if (repository?.work !== "preparing" || !repository.step) return null;
  const { name, step, terms, tried } = repository;
  const lines = (["build", "tests"] as const).flatMap((field): OverviewLine[] => {
    const was = tried.find((one) => one.command !== null && one.command === terms[field]);
    if (was?.state !== "passed" && was?.state !== "failed") return [];
    // What failed before this approval is tried again.
    if (was.state === "failed" && step.type !== "trying") return [];
    const how = was.state === "passed" ? passing(field, was) : failing(was);
    return [{ mark: was.state, text: t("factory.host.row", { row: `\`${was.command}\``, text: how }) }];
  });
  const command = step.type === "trying" ? `\`${step.command}\`` : "";
  const now = () => {
    switch (step.type) {
      case "cloning":
        return tx`Cloning ${name}.`;
      // Also while the packages are installed for the commands.
      case "fetching":
        return tx`Getting ${name} ready.`;
      case "trying":
        return tx`Trying ${command}.`;
    }
  };
  return [...lines, { mark: "waits", text: now() }];
}

/** Where the work is done from, and what that folder is. `home`: the project the factory is in. */
export function copyOf(
  { root, cloned, name }: Pick<RepositorySummary, "root" | "cloned" | "name">,
  home: string | null | undefined,
): { path: string; note: string } {
  if (root)
    return {
      path: root,
      note: cloned ? tx("Cloned by the factory") : tx("Your folder. The work gets its own beside it"),
    };
  const beside = home?.replace(/[\\/]+$/, "").match(/^(.*[\\/])[^\\/]+$/)?.[1] ?? "";
  return { path: `${beside}${name}`, note: tx("Not on this machine. Cloned when you approve") };
}

export function teamWords({ builders, testers }: Pick<Terms, "builders" | "testers">): string {
  return [
    builders === 1 ? tx("1 Builder") : tx`${builders} Builders`,
    testers === 1 ? tx("1 Tester") : tx`${testers} Testers`,
  ].join(t("factory.comma"));
}

export const withinWords = (most: number): string =>
  most === 1 ? tx("within the one Builder of this machine") : tx`within the ${most} Builders of this machine`;

export function reviewWords(reviewers: readonly string[]): string | null {
  const [first] = reviewers;
  if (!first) return null;
  if (reviewers.length === 1) return tx`${first} reviews, as the repository asks`;
  const names = listed(reviewers);
  return tx`${names} review, as the repository asks`;
}

/** The terms to approve: those that were asked about, with the commands as they are written now. */
export const termsWith = (terms: Terms, build: string, tests: string): Terms => ({
  ...terms,
  build: build.trim() || null,
  tests: tests.trim() || null,
});

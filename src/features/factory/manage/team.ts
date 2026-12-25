/** The team as an owner sees and edits it: one row per role. */
import { t, tx } from "@/platform/i18n";
import type { FactoryModels, FactorySnapshot, Role, RoleSetup } from "@/platform/ipc";
import { availableOf, sameModel } from "../shared/models";
import type { RepositorySummary, WithRepositories } from "../shared/repositoryTypes";

export const ROLES: Record<Role, string> = {
  lead: "Lead",
  builder: "Builder",
  committer: "Committer",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  specialist: "Specialist",
};

export const MANY: Record<Role, string> = {
  lead: "Leads",
  builder: "Builders",
  committer: "Committers",
  tester: "Testers",
  designer: "Designers",
  architect: "Architects",
  reviewer: "Reviewers",
  specialist: "Specialists",
};

/** "Lead", "3 Builders". */
export const roleCount = ({ role, count }: Pick<RoleSetup, "role" | "count">) =>
  count === 1 ? tx(ROLES[role]) : `${count} ${tx(MANY[role])}`;

const EFFORT_WORDS: Record<string, () => string> = {
  low: () => tx("Low"),
  medium: () => tx("Medium"),
  high: () => tx("High"),
  xhigh: () => tx("Extra high"),
  max: () => t("factory.effort.max"),
};

export const EFFORTS = Object.keys(EFFORT_WORDS);

/** One this version does not know is shown as it is written. */
export const effortWord = (effort: string | null): string =>
  effort ? (EFFORT_WORDS[effort]?.() ?? effort) : tx("Automatic");

/** What a role is offered: the Committer runs on Claude, which chooses the effort of each hand-over itself. */
export const choicesFor = (
  team: readonly RoleSetup[],
  { role, provider }: Pick<RoleSetup, "role" | "provider">,
  offers: readonly FactoryModels[] | null = null,
) => modelsFor(team, role === "committer" ? "claude" : provider, offers);

/** "By the model" for the Committer, whose effort nobody sets. */
export const effortOf = ({ role, effort }: Pick<RoleSetup, "role" | "effort">): string =>
  role === "committer" ? tx("By the model") : effortWord(effort);

/** "claude-opus-5-6" → "Opus 5.6"; any other name as it is written. */
export function modelName(model: string): string {
  const parts = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(model);
  if (!parts) return model;
  const [, family = "", major = "", minor] = parts;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${minor ? `${major}.${minor}` : major}`;
}

/** What a menu offers while nobody knows which models the account has. */
const KNOWN: Record<string, readonly string[]> = {
  claude: ["claude-fable-5-2", "claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6", "claude-haiku-5-5"],
};

/**
 * The models of one provider in the team's own spelling. Where the account's are known: those, newest first, then
 * what the team names besides. Else those named in the team, then the known ones.
 */
export function modelsFor(
  team: readonly RoleSetup[],
  provider: string,
  offers: readonly FactoryModels[] | null = null,
): string[] {
  const named = modelsOf(team.filter((r) => r.provider === provider));
  const available = availableOf(offers, provider);
  if (available)
    return [
      ...available.map((id) => named.find((m) => sameModel(m, id)) ?? id),
      ...named.filter((m) => !available.some((id) => sameModel(m, id))),
    ];
  const taken = new Set(named.map(modelName));
  return [...named, ...(KNOWN[provider] ?? []).filter((m) => !taken.has(modelName(m)))];
}

/** Whether a role has just the one place it always has. A team set up with more Reviewers can change their number. */
export const fixedCount = ({ role, count }: Pick<RoleSetup, "role" | "count">): boolean =>
  role === "lead" || role === "committer" || (role === "reviewer" && count === 1);

/** The tasks the people of a role are on now, by number. */
export function tasksOf({ cards, members }: Pick<FactorySnapshot, "cards" | "members">, role: Role): number[] {
  const people = members.filter((m) => m.role === role && m.state !== "gone");
  const names = new Set(people.map((m) => m.name));
  // The Committer holds no task: only the card says whose hand-over it sorts.
  const on = cards.filter((c) => c.state !== "done" && c.people.some((name) => names.has(name))).map((c) => c.id);
  const own = people.flatMap((m) => (m.task === null ? [] : [m.task]));
  return [...new Set([...own, ...on])].sort((a, b) => a - b);
}

/** The repositories beside home the team works in; also one where it was stopped, until the work there has ended. */
export const workedIn = ({ repositories }: WithRepositories): RepositorySummary[] =>
  (repositories ?? []).filter((r) => !r.home && (r.work === "works" || r.buildersNow + r.testersNow > 0));

/** Every role on Claude gets `model`; it is nobody's own fallback then. */
export const withModel = (drafts: readonly RoleDraft[], team: readonly RoleSetup[], model: string): RoleDraft[] =>
  drafts.map((d, i) =>
    team[i]?.provider === "claude"
      ? {
          ...d,
          model,
          fallback: namesIn(d.fallback)
            .filter((m) => !sameModel(m, model))
            .join(", "),
        }
      : d,
  );

export interface RoleDraft {
  count: string;
  model: string;
  effort: string;
  fallback: string;
}

export const roleDraft = (r: RoleSetup): RoleDraft => ({
  count: String(r.count),
  model: r.model ?? "",
  effort: r.effort ?? "",
  fallback: r.fallback.join(", "),
});

export const namesIn = (text: string): string[] =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Reads the form; one Lead and one Committer, and someone to build and to test, are always there. */
export function readTeam(
  drafts: readonly RoleDraft[],
  before: readonly RoleSetup[],
): { team: RoleSetup[] | null; errors: (string | null)[] } {
  const errors = drafts.map((d, i) => {
    const { role } = before[i]!;
    const n = /^\d+$/.test(d.count.trim()) ? Number(d.count) : NaN;
    if (role === "lead" && n !== 1) return tx("A factory has exactly one Lead");
    if (role === "committer" && n !== 1) return tx("A factory has exactly one Committer");
    if ((role === "builder" || role === "tester") && !(n >= 1)) return tx("At least one is needed to finish any task");
    if (!(n >= 0 && n <= 20)) return tx("Type a number from 0 to 20");
    if (namesIn(d.fallback).includes(d.model.trim())) return tx("The fallback must be another model");
    return null;
  });
  if (errors.some((e) => e !== null)) return { team: null, errors };
  const team = drafts.map((d, i) => ({
    ...before[i]!,
    count: Number(d.count),
    model: d.model.trim() || null,
    effort: d.effort || null,
    fallback: namesIn(d.fallback),
  }));
  return { team, errors };
}

/** Every model named in the team, to choose from while typing. */
export const modelsOf = (team: readonly RoleSetup[]): string[] => [
  ...new Set(team.flatMap((r) => [...(r.model ? [r.model] : []), ...r.fallback])),
];

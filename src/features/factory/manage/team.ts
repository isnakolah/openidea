/** The team as an owner edits it: one row per role. */
import { tx } from "@/platform/i18n";
import type { Role, RoleSetup } from "@/platform/ipc";

export const ROLES: Record<Role, string> = {
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  specialist: "Specialist",
};

export const MANY: Record<Role, string> = {
  lead: "Leads",
  builder: "Builders",
  tester: "Testers",
  designer: "Designers",
  architect: "Architects",
  reviewer: "Reviewers",
  specialist: "Specialists",
};

/** "Lead", "3 Builders". */
export const roleCount = ({ role, count }: Pick<RoleSetup, "role" | "count">) =>
  count === 1 ? tx(ROLES[role]) : `${count} ${tx(MANY[role])}`;

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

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

const names = (text: string) =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Reads the form; one Lead, and someone to build and to test, are always there. */
export function readTeam(
  drafts: readonly RoleDraft[],
  before: readonly RoleSetup[],
): { team: RoleSetup[] | null; errors: (string | null)[] } {
  const errors = drafts.map((d, i) => {
    const { role } = before[i]!;
    const n = /^\d+$/.test(d.count.trim()) ? Number(d.count) : NaN;
    if (role === "lead" && n !== 1) return tx("A factory has exactly one Lead");
    if ((role === "builder" || role === "tester") && !(n >= 1)) return tx("At least one is needed to finish any task");
    if (!(n >= 0 && n <= 20)) return tx("Type a number from 0 to 20");
    if (names(d.fallback).includes(d.model.trim())) return tx("The fallback must be another model");
    return null;
  });
  if (errors.some((e) => e !== null)) return { team: null, errors };
  const team = drafts.map((d, i) => ({
    ...before[i]!,
    count: Number(d.count),
    model: d.model.trim() || null,
    effort: d.effort || null,
    fallback: names(d.fallback),
  }));
  return { team, errors };
}

/** Every model named in the team, to choose from while typing. */
export const modelsOf = (team: readonly RoleSetup[]): string[] => [
  ...new Set(team.flatMap((r) => [...(r.model ? [r.model] : []), ...r.fallback])),
];

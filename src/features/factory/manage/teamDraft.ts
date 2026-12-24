/** What Team and delegation edits as one: read from its fields, sent as what changed, taken back the same way. */
import { tx } from "@/platform/i18n";
import type {
  CommitRules,
  Delegation,
  FactoryAction,
  FactoryHost,
  FactorySnapshot,
  Limits,
  RoleSetup,
} from "@/platform/ipc";
import { factoryClient } from "../client";
import { refreshFactory, useFactory } from "../store";
import { draftOf, readLimits } from "./limits";
import { readTeam, roleDraft, type RoleDraft } from "./team";

export interface Terms {
  team: RoleSetup[];
  delegation: Delegation;
  limits: Limits;
}

export const termsOf = ({ team, delegation, limits }: Terms): Terms => ({ team, delegation, limits });

/** Commit messages read like the ones before them. */
const LIKE_BEFORE: CommitRules["message"] = "history";

/** What a factory of an earlier version keeps to. */
const PRESET: CommitRules = {
  never: [".openidea/**", ".env*", "*.pem", "*.key", "test-results/**", "tmp/**"],
  largerThanKb: 1024,
  group: "concern",
  message: LIKE_BEFORE,
  lastLine: "nothing",
};

export const commitRulesOf = ({ commit }: Delegation): CommitRules => commit ?? PRESET;
export const ownFilesOf = ({ ownFiles }: Delegation) => ownFiles ?? "inHistory";

/** The engine goes by the higher of the two numbers it has for Builders and for Testers. */
export function placesOfRole({ role, count }: Pick<RoleSetup, "role" | "count">, limits: Limits): number {
  if (role === "builder") return Math.max(count, limits.builders);
  if (role === "tester") return Math.max(count, limits.testers);
  return count;
}

// Lists of patterns

const inOneLine = (patterns: readonly string[]) => patterns.join(", ");

/** A comma or a new line ends a pattern; a comma in `*.{ts,tsx}` belongs to it. */
export function patternsIn(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}") depth = Math.max(0, depth - 1);
    if (c !== undefined && c !== "\n" && (c !== "," || depth > 0)) continue;
    found.push(text.slice(from, i).trim());
    from = i + 1;
    depth = 0;
  }
  return [...new Set(found.filter(Boolean))];
}

/** It starts at a disk or a home folder, or climbs out of the project. */
export const leavesProject = (pattern: string): boolean =>
  /^(?:[/\\~]|[A-Za-z]:)/.test(pattern) || pattern.split(/[/\\]/).includes("..");

/** A `[` or `{` in it is not closed, or a `}` closes nothing: the factory could not read it. */
export function isBroken(pattern: string): boolean {
  let open = 0;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") i++;
    else if (c === "{") open++;
    else if (c === "}" && --open < 0) return true;
    else if (c === "[") {
      // The first one after `[` or `[!` stands for itself.
      const from = i + (/[!^]/.test(pattern[i + 1] ?? "") ? 3 : 2);
      i = pattern.indexOf("]", from);
      if (i < 0) return true;
    }
  }
  return open > 0;
}

/** `*`, `**`, `**` + `/*`: every file there is. */
const takesAll = (pattern: string) => /^\*[*/]*$/.test(pattern);

// The fields

export type ListField = "mayChange" | "byRequest" | "protected" | "never";

export interface TeamDraft {
  roles: RoleDraft[];
  goal: string;
  lists: Record<ListField, string>;
  /** `yyyy-mm-dd`, or "" for none. */
  review: string;
  /** Into which branch a pull request goes; "" is the repository's default. */
  target: string;
  /** Everything that is chosen, not typed. */
  chosen: Delegation;
}

const listOf = (d: Delegation, field: ListField) => (field === "never" ? commitRulesOf(d).never : d[field]);

const targetOf = ({ landing }: Delegation) => (landing?.type === "pullRequest" ? (landing.target ?? "") : "");

export function draftFrom({ team, delegation, limits }: Terms): TeamDraft {
  return {
    roles: team.map((r) => ({ ...roleDraft(r), count: String(placesOfRole(r, limits)) })),
    goal: delegation.goal,
    lists: {
      mayChange: inOneLine(delegation.mayChange),
      byRequest: inOneLine(delegation.byRequest),
      protected: inOneLine(delegation.protected),
      never: inOneLine(commitRulesOf(delegation).never),
    },
    review: draftOf(limits).review,
    target: targetOf(delegation),
    chosen: delegation,
  };
}

export type DraftField = ListField | "goal" | "review";

export interface ReadDraft {
  /** `null` while a field is wrong. */
  terms: Terms | null;
  /** One for each role, in their order. */
  roles: (string | null)[];
  errors: Partial<Record<DraftField, string>>;
}

/** Reads the fields. What nobody touched stays as it is, also where a field would not take it today. */
export function readDraft(draft: TeamDraft, base: Terms, nowMs: number, host: FactoryHost): ReadDraft {
  const before = draftFrom(base);
  const errors: ReadDraft["errors"] = {};

  const read = readTeam(draft.roles, base.team);
  const limits = { ...base.limits };
  const team = read.team?.map((role, i) => {
    if (draft.roles[i]!.count === before.roles[i]!.count) return { ...role, count: base.team[i]!.count };
    if (role.role === "builder") limits.builders = role.count;
    if (role.role === "tester") limits.testers = role.count;
    return role;
  });

  if (draft.review !== before.review) {
    // Only the day is read here; the limits themselves have a page of their own.
    const open = { spendUsd: null, cpuCores: null, memoryGb: null, diskGb: null, builders: 1, testers: 1 };
    const day = { ...open, reviewMs: base.limits.reviewMs };
    const { limits: found, errors: wrong } = readLimits({ ...draftOf(day), review: draft.review }, day, nowMs, host);
    if (found) limits.reviewMs = found.reviewMs;
    else errors.review = wrong.review ?? tx("Type a date");
  }

  const goal = draft.goal === before.goal ? base.delegation.goal : draft.goal.trim();
  if (!goal && goal !== base.delegation.goal) errors.goal = tx("Say what the Lead works towards");

  const patterns = (field: ListField): string[] => {
    const had = listOf(base.delegation, field);
    if (draft.lists[field] === before.lists[field]) return had;
    const typed = patternsIn(draft.lists[field]);
    const wrong = typed.filter((p) => !had.includes(p) && leavesProject(p)).join(", ");
    const broken = typed.filter((p) => !had.includes(p) && isBroken(p)).join(", ");
    const all = field === "never" ? typed.find((p) => !had.includes(p) && takesAll(p)) : undefined;
    if (wrong) errors[field] = tx`Not inside the project: ${wrong}. Write it from the project's folder, like tests/**`;
    else if (broken) errors[field] = tx`A bracket is not closed: ${broken}`;
    else if (all) errors[field] = tx`${all} is every file, so nothing could be committed`;
    return typed;
  };
  const [mayChange, byRequest, guarded, never] = [
    patterns("mayChange"),
    patterns("byRequest"),
    patterns("protected"),
    patterns("never"),
  ];
  const touched = mayChange !== base.delegation.mayChange;
  if (touched && mayChange.length === 0) errors.mayChange = tx("Name at least one folder the team may change");
  const both = mayChange.filter((p) => guarded.includes(p)).join(", ");
  if (both && (touched || guarded !== base.delegation.protected))
    errors.mayChange ??= tx`${both} is protected, so the team can't change it freely`;

  const { chosen } = draft;
  const sameNever = never === listOf(base.delegation, "never");
  const delegation: Delegation = {
    ...chosen,
    goal,
    mayChange,
    byRequest,
    protected: guarded,
    ...(sameNever ? {} : { commit: { ...commitRulesOf(chosen), never } }),
    ...(chosen.landing?.type === "pullRequest" && draft.target !== targetOf(chosen)
      ? { landing: { type: "pullRequest" as const, target: draft.target.trim() || null } }
      : {}),
  };
  const right = team && Object.keys(errors).length === 0;
  return { terms: right ? { team, delegation, limits } : null, roles: read.errors, errors };
}

// What changed

interface Patch {
  team: { of: Pick<RoleSetup, "role" | "provider">; to: Partial<RoleSetup> }[];
  delegation: Partial<Delegation>;
  limits: Partial<Limits>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function changed<T extends object>(from: T, to: T): Partial<T> {
  const over: Partial<T> = {};
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)]) as Set<keyof T>)
    if (!same(from[key], to[key])) over[key] = to[key];
  return over;
}

/** What leads from one to the other, by single settings: what somebody else changed meanwhile stays. */
export const changes = (from: Terms, to: Terms): Patch => ({
  team: from.team.flatMap((role, i) => {
    const over = changed(role, to.team[i] ?? role);
    return Object.keys(over).length ? [{ of: { role: role.role, provider: role.provider }, to: over }] : [];
  }),
  delegation: changed(from.delegation, to.delegation),
  limits: changed(from.limits, to.limits),
});

export const applied = (patch: Patch, now: Terms): Terms => ({
  team: now.team.map((role) => ({
    ...role,
    ...patch.team.find(({ of }) => of.role === role.role && of.provider === role.provider)?.to,
  })),
  delegation: { ...now.delegation, ...patch.delegation },
  limits: { ...now.limits, ...patch.limits },
});

const STEPS = ["team", "delegation", "limits"] as const;
type Step = (typeof STEPS)[number];

const touches = (patch: Patch, step: Step) =>
  step === "team" ? patch.team.length > 0 : Object.keys(patch[step]).length > 0;

export const isEmpty = (patch: Patch) => !STEPS.some((step) => touches(patch, step));

const actionOf = (step: Step, terms: Terms): FactoryAction =>
  step === "team"
    ? { type: "setTeam", team: terms.team }
    : step === "delegation"
      ? { type: "setDelegation", delegation: terms.delegation }
      : { type: "setLimits", limits: terms.limits };

export interface Sent {
  done: Step[];
  /** The factory took the steps before it and none after it. */
  refused: { step: Step; why: string } | null;
}

/** Sends what changed over what the factory has now, one step after the other, up to the first it refuses. */
export async function send(patch: Patch, factory: FactorySnapshot): Promise<Sent> {
  const terms = applied(patch, termsOf(useFactory.getState().factory ?? factory));
  const sent: Sent = { done: [], refused: null };
  for (const step of STEPS) {
    if (!touches(patch, step)) continue;
    try {
      // oxlint-disable-next-line no-await-in-loop -- one after the other: what follows a refused step is not sent
      await factoryClient().act(actionOf(step, terms));
      sent.done.push(step);
    } catch (e) {
      sent.refused = { step, why: e instanceof Error ? e.message : String(e) };
      break;
    }
  }
  if (sent.done.length > 0) await refreshFactory();
  return sent;
}

/** What Team and delegation edits as one: read from its fields, sent as what changed, taken back the same way. */
import { tx } from "@/platform/i18n";
import type {
  CommitRules,
  Delegation,
  FactoryAction,
  FactoryHost,
  FactorySnapshot,
  IdeError,
  Limits,
  RoleSetup,
} from "@/platform/ipc";
import { IpcError } from "@/platform/ipc";
import { factoryClient } from "../client";
import { type RepositoryId, type WithRepositories } from "../shared/repositoryTypes";
import { refreshFactory, useFactory } from "../store";
import { draftOf, readLimits } from "./limits";
import { readTeam, roleDraft, workedIn, type RoleDraft } from "./team";

export interface Terms {
  team: RoleSetup[];
  delegation: Delegation;
  limits: Limits;
  /** The repositories beside home the team works in; none while home is alone. */
  repositories: PlacesThere[];
  /** The id of the kind of software. */
  kind: string;
  /** Where work in the factory's own repository starts and lands. */
  branch: string;
}

/** How many work at once in one repository, within what this machine takes. */
export interface PlacesThere {
  id: RepositoryId;
  name: string;
  builders: number;
  testers: number;
}

type Has = Pick<FactorySnapshot, "projectId" | "team" | "delegation" | "limits" | "kind"> & WithRepositories;

export const termsOf = (factory: Has): Terms => ({
  team: factory.team,
  delegation: factory.delegation,
  limits: factory.limits,
  repositories: workedIn(factory).map(({ id, name, terms }) => ({
    id,
    name,
    builders: terms.builders,
    testers: terms.testers,
  })),
  kind: factory.kind.id,
  branch: factory.delegation.branch,
});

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

const PLACE_FIELDS = ["builders", "testers"] as const;
export type PlaceField = (typeof PLACE_FIELDS)[number];
type PlacesDraft = Record<RepositoryId, Record<PlaceField, string>>;

/** How many Builders or Testers this machine takes, as the rows of the roles have it now. */
export function mostAtOnce(field: PlaceField, roles: readonly RoleDraft[], { team, limits }: Terms): number {
  const role = field === "builders" ? "builder" : "tester";
  const counts = team.flatMap((r, i) => (r.role === role ? [Number(roles[i]?.count) || 0] : []));
  return Math.max(0, ...counts) || limits[field];
}

/** What was chosen here over what the factory has now; `both`: what somebody else changed as well. */
export function mergePlaces(
  was: PlacesDraft,
  mine: PlacesDraft,
  has: PlacesDraft,
): { over: PlacesDraft; both: { id: RepositoryId; field: PlaceField }[] } {
  const both: { id: RepositoryId; field: PlaceField }[] = [];
  const over = Object.fromEntries(
    Object.entries(has).map(([id, now]) => {
      const [old, own] = [was[id], mine[id]];
      const to = { ...now };
      for (const field of PLACE_FIELDS) {
        if (!old || !own || own[field] === old[field]) continue;
        to[field] = own[field];
        if (now[field] !== old[field] && now[field] !== own[field]) both.push({ id, field });
      }
      return [id, to];
    }),
  );
  return { over, both };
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
  /** By repository. */
  places: PlacesDraft;
  /** Everything that is chosen, not typed. */
  chosen: Delegation;
  kind: string;
  /** As it is typed. */
  branch: string;
}

const listOf = (d: Delegation, field: ListField) => (field === "never" ? commitRulesOf(d).never : d[field]);

const targetOf = ({ landing }: Delegation) => (landing?.type === "pullRequest" ? (landing.target ?? "") : "");

export function draftFrom({ team, delegation, limits, repositories, kind, branch }: Terms): TeamDraft {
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
    places: Object.fromEntries(
      repositories.map((r) => [r.id, { builders: String(r.builders), testers: String(r.testers) }]),
    ),
    chosen: delegation,
    kind,
    branch,
  };
}

export type DraftField = ListField | "goal" | "review" | "branch";

export interface ReadDraft {
  /** `null` while a field is wrong. */
  terms: Terms | null;
  /** One for each role, in their order. */
  roles: (string | null)[];
  errors: Partial<Record<DraftField, string>>;
  /** What is wrong with the counts of a repository. */
  places: Record<RepositoryId, Partial<Record<PlaceField, string>>>;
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

  const places: ReadDraft["places"] = {};
  const repositories = base.repositories.map((r) => {
    const to = { ...r };
    for (const field of PLACE_FIELDS) {
      const chosen = draft.places[r.id]?.[field] ?? String(r[field]);
      const most = mostAtOnce(field, draft.roles, base);
      to[field] = Number(chosen);
      if (to[field] <= most) continue;
      // It was above before: that is no fault of what is being changed now.
      if (to[field] === r[field] && most === mostAtOnce(field, before.roles, base)) continue;
      (places[r.id] ??= {})[field] =
        field === "builders"
          ? tx`${r.name}: Builders can be at most ${most}, the limit of this machine`
          : tx`${r.name}: Testers can be at most ${most}, the limit of this machine`;
    }
    return to;
  });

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

  const branch = draft.branch.trim();
  if (!branch) errors.branch = tx("Name a branch");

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
  const right = team && Object.keys(errors).length === 0 && Object.keys(places).length === 0;
  const terms = right ? { team, delegation, limits, repositories, kind: draft.kind, branch } : null;
  return { terms, roles: read.errors, errors, places };
}

// What changed

interface Patch {
  team: { of: Pick<RoleSetup, "role" | "provider">; to: Partial<RoleSetup> }[];
  delegation: Partial<Delegation>;
  limits: Partial<Limits>;
  repositories: { of: RepositoryId; to: Partial<PlacesThere> }[];
  kind?: string;
  branch?: string;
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
  // Its branch is changed by a step of its own.
  delegation: changed(from.delegation, { ...to.delegation, branch: from.delegation.branch }),
  limits: changed(from.limits, to.limits),
  repositories: from.repositories.flatMap((r) => {
    const over = changed(r, to.repositories.find(({ id }) => id === r.id) ?? r);
    return Object.keys(over).length ? [{ of: r.id, to: over }] : [];
  }),
  ...(from.kind !== to.kind && { kind: to.kind }),
  ...(from.branch !== to.branch && { branch: to.branch }),
});

export const applied = (patch: Patch, now: Terms): Terms => ({
  team: now.team.map((role) => ({
    ...role,
    ...patch.team.find(({ of }) => of.role === role.role && of.provider === role.provider)?.to,
  })),
  delegation: { ...now.delegation, ...patch.delegation },
  limits: { ...now.limits, ...patch.limits },
  repositories: now.repositories.map((r) => ({ ...r, ...patch.repositories.find(({ of }) => of === r.id)?.to })),
  kind: patch.kind ?? now.kind,
  branch: patch.branch ?? now.branch,
});

/**
 * The repositories after the limits their counts keep within. The kind and the branch last: what runs can hold them
 * up, and the rest is saved then.
 */
const STEPS = ["team", "delegation", "limits", "repositories", "kind", "branch"] as const;
type Step = (typeof STEPS)[number];

function touches(patch: Patch, step: Step): boolean {
  if (step === "kind" || step === "branch") return patch[step] !== undefined;
  return step === "team" || step === "repositories" ? patch[step].length > 0 : Object.keys(patch[step]).length > 0;
}

export const isEmpty = (patch: Patch) => !STEPS.some((step) => touches(patch, step));

/** `null` when there is nothing left to change. The repositories go in one change: all of them, or none. */
function actionOf(step: Step, patch: Patch, terms: Terms, factory: Has, undo: boolean): FactoryAction | null {
  if (step === "team") return { type: "setTeam", team: terms.team };
  if (step === "delegation") return { type: "setDelegation", delegation: terms.delegation };
  if (step === "limits") return { type: "setLimits", limits: terms.limits };
  if (step === "kind") return { type: "setKind", kind: terms.kind };
  if (step === "branch") return { type: "setBranch", branch: terms.branch };
  const [first, ...also] = patch.repositories.flatMap(({ of }) => {
    const has = factory.repositories?.find((r) => r.id === of);
    const to = terms.repositories.find((r) => r.id === of);
    if (!has || !to) return [];
    const { builders, testers } = to;
    return [{ repository: of, terms: { ...has.terms, builders, testers }, revision: has.revision }];
  });
  if (!first) return null;
  const action = { type: "editTerms" as const, ...first, also, undo };
  return action;
}

export interface Sent {
  done: Step[];
  /** The factory took the steps before it and none after it. */
  refused: { step: Step; why: string; data: IdeError["data"]; repositories: RepositoryId[] } | null;
}

/**
 * Sends what changed over what the factory has now, one step after the other, up to the first it refuses. `undo`: it
 * takes an earlier change back.
 */
export async function send(patch: Patch, factory: FactorySnapshot, undo = false): Promise<Sent> {
  const now: Has = useFactory.getState().factory ?? factory;
  const terms = applied(patch, termsOf(now));
  const sent: Sent = { done: [], refused: null };
  for (const step of STEPS) {
    if (!touches(patch, step)) continue;
    const action = actionOf(step, patch, terms, now, undo);
    if (!action) continue;
    try {
      // oxlint-disable-next-line no-await-in-loop -- one after the other: what follows a refused step is not sent
      await factoryClient().act(action);
      sent.done.push(step);
    } catch (e) {
      const repositories = step === "repositories" ? patch.repositories.map(({ of }) => of) : [];
      const data = e instanceof IpcError ? e.data : null;
      sent.refused = { step, why: e instanceof Error ? e.message : String(e), data, repositories };
      break;
    }
  }
  if (sent.done.length > 0) await refreshFactory();
  return sent;
}

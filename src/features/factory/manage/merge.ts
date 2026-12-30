/**
 * A form over what the factory has now. Fields nobody touched follow it; a field that was changed here and by
 * somebody else is kept as it was typed, and named, so that nothing is saved over the other change unseen.
 */
import { t, tx } from "@/platform/i18n";
import type { Limits, RoleSetup } from "@/platform/ipc";
import { useFactory } from "../store";
import type { Both, LimitsForm, TeamForm } from "./drafts";
import { draftOf, type Field, type LimitsDraft } from "./limits";
import { effortWord, modelName, namesIn, ROLES, type RoleDraft } from "./team";
import {
  applied,
  changes,
  commitRulesOf,
  draftFrom,
  mergePlaces,
  type ListField,
  type TeamDraft,
  type Terms,
} from "./teamDraft";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function three<T extends object>(was: T, mine: T, has: T): { over: T; both: (keyof T)[] } {
  const over = { ...has };
  const both: (keyof T)[] = [];
  for (const key of new Set([...Object.keys(was), ...Object.keys(mine)]) as Set<keyof T>) {
    if (same(mine[key], was[key])) continue;
    over[key] = mine[key];
    if (!same(has[key], was[key]) && !same(has[key], mine[key])) both.push(key);
  }
  return { over, both };
}

/** `name`: already translated. */
const nowIs = (name: string, value: string) => tx`${name} is now ${value}.`;

/** What was not decided yet stays asked, unless it was asked again with a newer value. */
const together = (before: readonly Both[], more: readonly Both[], agreed: (one: Both) => boolean): Both[] => [
  ...before.filter((b) => (b.has === undefined || !agreed(b)) && !more.some((m) => m.at === b.at)),
  ...more,
];

const LIMIT_NAMES: Record<Field, string> = {
  cpuCores: "Processor",
  memoryGb: "Memory",
  diskGb: "Disk",
  spendUsd: "Spend",
  builders: "Builders at once",
  testers: "Testers at once",
  quickTokens: "Quick task",
  review: "Review date",
};

export function mergeLimits(form: LimitsForm, now: Limits): LimitsForm {
  if (same(form.base, now)) return form;
  const has = draftOf(now);
  const { over, both } = three(draftOf(form.base), form.draft, has);
  const more = both.map((f) => ({ at: f, said: nowIs(tx(LIMIT_NAMES[f]), has[f] || tx("None")), has: has[f] }));
  return { ...form, base: now, draft: over, both: together(form.both, more, (b) => over[b.at as Field] === b.has) };
}

/** The fields of the limits with the other values where both changed one. */
export const limitsWithTheirs = ({ draft, both }: LimitsForm): LimitsDraft =>
  Object.assign({ ...draft }, ...both.map((b) => ({ [b.at]: b.has })));

const keyOf = ({ role, provider }: Pick<RoleSetup, "role" | "provider">) => `${role}/${provider}`;

const ROLE_FIELDS: Record<keyof RoleDraft, { name: string; none: string; word: (value: string) => string }> = {
  count: { name: "At once", none: "None", word: String },
  model: { name: "Model", none: "Chosen by the Lead", word: modelName },
  effort: { name: "Effort", none: "Automatic", word: effortWord },
  fallback: { name: "If it is not available", none: "Waits", word: (v) => namesIn(v).map(modelName).join(", ") },
};

const LIST_NAMES: Record<ListField, string> = {
  mayChange: "May change",
  byRequest: "By request",
  protected: "Protected",
  never: "Never goes in",
};

/** What is chosen, by its name on the page. */
const CHOSEN: Record<string, () => string> = {
  steps: () => tx("Workflow"),
  landing: () => tx("Workflow"),
  autoLand: () => tx("Workflow"),
  leadMayAddTasks: () => tx("Add linked tasks inside the goal"),
  leadMayAddSpecialists: () => tx("Add a specialist when a task needs one"),
  ownFiles: () => tx("The factory's own files"),
  largerThanKb: () => tx("Larger than"),
  group: () => tx("Commits"),
  message: () => t("factory.commit.message"),
  lastLine: () => tx("Last line"),
};
const elseChosen = (key: string, has: unknown) => {
  const name = CHOSEN[key]?.() ?? key;
  return typeof has === "boolean" && key !== "autoLand"
    ? nowIs(name, has ? tx("On") : tx("Off"))
    : tx`${name} was changed.`;
};

const wordsOf = ({ goal, review, target, kind, branch }: TeamDraft) => ({
  goal,
  review,
  target,
  kind,
  branch,
});
const WORD_NAMES: Record<keyof ReturnType<typeof wordsOf>, string> = {
  goal: "Goal",
  review: "Review date",
  target: "Into branch",
  kind: "Kind",
  branch: "Works from",
};
/** `id`: of the kind the factory has now. */
function kindName(id: string): string {
  const kind = useFactory.getState().factory?.kind;
  return kind?.id === id ? tx(kind.title) : id;
}

export function mergeTeam(form: TeamForm, now: Terms): TeamForm {
  if (same(form.base, now)) return form;
  const { base, draft: mine } = form;
  const [was, has] = [draftFrom(base), draftFrom(now)];
  const more: Both[] = [];
  const found = new Set<number>();
  const roles = now.team.map((role, i) => {
    const at = base.team.findIndex((r, k) => !found.has(k) && keyOf(r) === keyOf(role));
    if (at < 0) return has.roles[i]!;
    found.add(at);
    const { over, both } = three(was.roles[at]!, mine.roles[at]!, has.roles[i]!);
    for (const field of both) {
      const { name, none, word } = ROLE_FIELDS[field];
      const value = has.roles[i]![field];
      more.push({
        at: `roles ${keyOf(role)} ${field}`,
        said: nowIs(`${tx(ROLES[role.role])}, ${tx(name)}`, value ? word(value) : tx(none)),
        has: value,
      });
    }
    return over;
  });
  base.team.forEach((one, i) => {
    if (found.has(i) || same(was.roles[i], mine.roles[i])) return;
    const role = tx(ROLES[one.role]);
    more.push({ at: `gone ${keyOf(one)}`, said: tx`${role} is not in the team any more.`, has: undefined });
  });

  const words = three(wordsOf(was), wordsOf(mine), wordsOf(has));
  for (const key of words.both) {
    const value = key === "kind" ? kindName(has.kind) : has[key] || tx("None");
    more.push({ at: key, said: nowIs(tx(WORD_NAMES[key]), value), has: has[key] });
  }
  const lists = three(was.lists, mine.lists, has.lists);
  for (const key of lists.both)
    more.push({
      at: `lists ${key}`,
      said: nowIs(tx(LIST_NAMES[key]), has.lists[key] || tx("None")),
      has: has.lists[key],
    });

  const places = mergePlaces(was.places, mine.places, has.places);
  for (const { id, field } of places.both) {
    const name = now.repositories.find((r) => r.id === id)?.name ?? id;
    const value = has.places[id]![field];
    more.push({
      at: `places ${id} ${field}`,
      said: nowIs(`${name}, ${tx(field === "builders" ? "Builders" : "Testers")}`, value),
      has: value,
    });
  }

  const chosen = three(
    { ...was.chosen, commit: undefined },
    { ...mine.chosen, commit: undefined },
    { ...has.chosen, commit: undefined },
  );
  for (const key of chosen.both)
    more.push({ at: `chosen ${key}`, said: elseChosen(key, has.chosen[key]), has: has.chosen[key] });
  let { commit } = has.chosen;
  if (!same(mine.chosen.commit, was.chosen.commit)) {
    const rules = three(commitRulesOf(was.chosen), commitRulesOf(mine.chosen), commitRulesOf(has.chosen));
    commit = rules.over;
    for (const key of rules.both) {
      const value = commitRulesOf(has.chosen)[key];
      more.push({ at: `commit ${key}`, said: elseChosen(key, value), has: value });
    }
  }
  const draft: TeamDraft = {
    roles,
    ...words.over,
    lists: lists.over,
    places: places.over,
    // In the order the factory has them: a draft is compared with it as it stands.
    chosen: { ...has.chosen, ...chosen.over, commit },
  };
  return {
    ...form,
    base: now,
    first: applied(changes(base, form.first), now),
    draft,
    both: together(form.both, more, (b) => same(withOne(draft, now, b), draft)),
  };
}

function withOne(draft: TeamDraft, base: Terms, { at, has }: Both): TeamDraft {
  const [part, of, field] = at.split(" ") as [string, string?, string?];
  if (part === "gone") return draft;
  if (part === "roles") {
    const role = base.team.findIndex((r) => keyOf(r) === of);
    return { ...draft, roles: draft.roles.map((r, i) => (i === role ? { ...r, [field!]: has } : r)) };
  }
  if (part === "lists") return { ...draft, lists: { ...draft.lists, [of!]: has } };
  if (part === "places") {
    const counts = draft.places[of!];
    // The team can have stopped working there since.
    return counts ? { ...draft, places: { ...draft.places, [of!]: { ...counts, [field!]: has } } } : draft;
  }
  if (part === "chosen") return { ...draft, chosen: { ...draft.chosen, [of!]: has } };
  if (part === "commit")
    return { ...draft, chosen: { ...draft.chosen, commit: { ...commitRulesOf(draft.chosen), [of!]: has } } };
  return { ...draft, [part]: has };
}

/** The fields of the team with the other values where both changed one. */
export const teamWithTheirs = ({ draft, base, both }: TeamForm): TeamDraft =>
  both.reduce((over, one) => withOne(over, base, one), draft);

/**
 * "Make like this for another environment": the resources of the other environment that play the
 * part a rule's scopes and action groups play in its own, and the name the copy takes. Resources
 * are matched by type, then by the name that differs from the original in the fewest places. Pure.
 */
import type { AzEnvOverview, AzResource } from "@/platform/ipc";

type Res = Pick<AzResource, "id" | "name" | "type">;

export interface Counterpart {
  /** The id in the other environment; the same id when it is kept. */
  id: string;
  /** `matched` in the other environment, `kept` (outside both, such as a shared action group), or `missing`. */
  how: "matched" | "kept" | "missing";
}

const lower = (s: string) => s.toLowerCase();

const typeOf = (id: string): string => {
  const parts = id.split("/").filter(Boolean);
  const at = parts.map(lower).lastIndexOf("providers");
  return at >= 0 && at + 2 < parts.length ? lower(`${parts[at + 1]}/${parts[at + 2]}`) : "";
};

const groupOf = (id: string): string | null => {
  const m = /\/resourcegroups\/([^/]+)/i.exec(id);
  return m ? m[1]! : null;
};

/** How alike two names are: the length of what they share at the start and at the end. */
function likeness(a: string, b: string): number {
  const [x, y] = [lower(a), lower(b)];
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let end = 0;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  return start + end;
}

const allOf = (env: Pick<AzEnvOverview, "resources" | "apps">): Res[] => [
  ...env.resources,
  ...env.apps.map((a) => ({ id: a.id, name: a.name, type: "Microsoft.App/containerApps" })),
];

/** The resource of `to` that plays the part `id` plays in `from`. */
export function counterpart(
  id: string,
  from: Pick<AzEnvOverview, "resources" | "apps" | "resourceGroups">,
  to: Pick<AzEnvOverview, "resources" | "apps" | "resourceGroups">,
  toSubscription: string,
): Counterpart {
  const group = groupOf(id);
  const type = typeOf(id);
  // A resource group scope: the group at the same place in the other environment.
  if (group && !type) {
    const at = from.resourceGroups.findIndex((g) => lower(g) === lower(group));
    if (at < 0) return { id, how: "kept" };
    const other = to.resourceGroups[at] ?? to.resourceGroups[0];
    return other
      ? { id: `/subscriptions/${toSubscription}/resourceGroups/${other}`, how: "matched" }
      : { id, how: "missing" };
  }
  const inFrom = group !== null && from.resourceGroups.some((g) => lower(g) === lower(group));
  if (!inFrom) return { id, how: "kept" };
  const original = allOf(from).find((r) => lower(r.id) === lower(id));
  const name = original?.name ?? id.split("/").filter(Boolean).at(-1) ?? "";
  const candidates = allOf(to).filter((r) => lower(r.type) === type);
  if (!candidates.length) return { id, how: "missing" };
  const best = [...candidates].sort((a, b) => likeness(b.name, name) - likeness(a.name, name))[0]!;
  return { id: best.id, how: "matched" };
}

/** The one dash-separated part two names differ in: `ca-x-np-api` / `ca-x-p-api` → [`np`, `p`]. */
export function differingPart(a: string, b: string): [string, string] | null {
  const [x, y] = [a.split("-"), b.split("-")];
  if (x.length !== y.length) return null;
  const at = x.map((p, i) => (lower(p) === lower(y[i]!) ? -1 : i)).filter((i) => i >= 0);
  return at.length === 1 ? [x[at[0]!]!, y[at[0]!]!] : null;
}

/**
 * The copy's name: the parts that name the environment in the original swapped for the other
 * environment's (learnt from matched resource names and the environment names), else the name
 * with the environment added.
 */
export function copyName(name: string, fromEnv: string, toEnv: string, swaps: readonly [string, string][]): string {
  const all: [string, string][] = [[fromEnv, toEnv], ...swaps];
  const parts = name.split("-");
  let changed = false;
  const out = parts.map((p) => {
    const swap = all.find(([a]) => lower(a) === lower(p));
    if (!swap) return p;
    changed = true;
    return swap[1];
  });
  return changed ? out.join("-") : `${name}-${toEnv}`;
}

/** The name swaps that matched pairs of resources teach. */
export function swapsOf(pairs: readonly [string, string][]): [string, string][] {
  const out: [string, string][] = [];
  for (const [a, b] of pairs) {
    const d = differingPart(a, b);
    if (d && !out.some(([x]) => lower(x) === lower(d[0]))) out.push(d);
  }
  return out;
}

export interface CopyMapping {
  scopes: Counterpart[];
  actionGroups: Counterpart[];
  name: string;
  resourceGroup: string;
}

/** Everything a copy of a rule in `to` needs, from the rule's id, scopes and action group ids. */
export function mapCopy(
  rule: { id: string; name: string; scopes: readonly string[]; actionGroups: readonly string[] },
  from: Pick<AzEnvOverview, "name" | "resources" | "apps" | "resourceGroups">,
  to: Pick<AzEnvOverview, "name" | "resources" | "apps" | "resourceGroups">,
  toSubscription: string,
): CopyMapping {
  const scopes = rule.scopes.map((s) => counterpart(s, from, to, toSubscription));
  const actionGroups = rule.actionGroups.map((g) => counterpart(g, from, to, toSubscription));
  const nameOf = (id: string) =>
    allOf({ resources: [...from.resources, ...to.resources], apps: [...from.apps, ...to.apps] }).find(
      (r) => lower(r.id) === lower(id),
    )?.name;
  const pairs: [string, string][] = [];
  [...rule.scopes, ...rule.actionGroups].forEach((orig, i) => {
    const mapped = i < scopes.length ? scopes[i]! : actionGroups[i - scopes.length]!;
    const [a, b] = [nameOf(orig), nameOf(mapped.id)];
    if (mapped.how === "matched" && a && b) pairs.push([a, b]);
  });
  const ruleGroup = groupOf(rule.id);
  const at = ruleGroup ? from.resourceGroups.findIndex((g) => lower(g) === lower(ruleGroup)) : -1;
  return {
    scopes,
    actionGroups,
    name: copyName(rule.name, from.name, to.name, swapsOf(pairs)),
    resourceGroup: to.resourceGroups[at >= 0 ? at : 0] ?? to.resourceGroups[0] ?? "",
  };
}

/** The action group ids in a rule's template, by its kind. */
export function actionGroupIds(kind: string, template: string | null): string[] {
  if (!template) return [];
  let props: Record<string, unknown> = {};
  try {
    props = ((JSON.parse(template) as { properties?: Record<string, unknown> }).properties ?? {}) as Record<
      string,
      unknown
    >;
  } catch {
    return [];
  }
  const ids = (list: unknown, key?: string): string[] =>
    Array.isArray(list)
      ? list.flatMap((x) => {
          const v = key ? (x as Record<string, unknown> | null)?.[key] : x;
          return typeof v === "string" && v ? [v] : [];
        })
      : [];
  const actions = props.actions as Record<string, unknown> | unknown[] | undefined;
  switch (kind) {
    case "log":
      return ids((actions as Record<string, unknown> | undefined)?.actionGroups);
    case "metric":
      return ids(actions, "actionGroupId");
    case "activity":
      return ids((actions as Record<string, unknown> | undefined)?.actionGroups, "actionGroupId");
    case "smart":
      return ids((props.actionGroups as Record<string, unknown> | undefined)?.groupIds);
    default:
      return [];
  }
}

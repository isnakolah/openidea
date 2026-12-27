/**
 * The Azure settings page's draft of `.openidea/azure.toml`: the environments in promotion order,
 * the resource groups each one owns, and the rest. It is checked as the host checks it and shown as
 * the TOML the host writes, before anything is saved. Pure.
 */
import { tx } from "@/platform/i18n";
import type { AzResourceGroup, AzureConfig } from "@/platform/ipc";

export interface EnvDraft {
  /** Stays the same while the name is edited. */
  id: string;
  name: string;
  label: string;
  prod: boolean;
  /** Kept as the file has it; the page does not edit it. */
  subscription: string | null;
  /** Its resource groups when it is in a subscription of its own: kept as found, not edited here. */
  otherGroups: string[];
}

export interface SettingsDraft {
  subscription: string;
  tenant: string | null;
  envs: EnvDraft[];
  /** Resource group name → the id of the environment that owns it. */
  owners: Record<string, string>;
  /** As typed: names apart by spaces or commas. */
  registries: string;
  hours: number;
  reason: string;
  refreshSeconds: number;
}

const DEFAULT_REASON = "{ticket} · {action}";
const DEFAULT_HOURS = 2;
const DEFAULT_REFRESH = 30;

/** The order changes usually reach environments in; a name not here goes before prod. */
const PROMOTION = [
  "local",
  "dev",
  "development",
  "test",
  "qa",
  "int",
  "uat",
  "staging",
  "stage",
  "preprod",
  "nonprod",
  "prod",
  "production",
];

const isProdName = (name: string) => ["prod", "production", "prd", "live"].includes(name.toLowerCase());

function promotionRank(name: string): number {
  const at = PROMOTION.indexOf(name.toLowerCase());
  if (at >= 0) return at;
  return isProdName(name) ? PROMOTION.length : PROMOTION.indexOf("preprod") + 0.5;
}

export function emptyDraft(subscription: string, tenant: string | null): SettingsDraft {
  return {
    subscription,
    tenant,
    envs: [],
    owners: {},
    registries: "",
    hours: DEFAULT_HOURS,
    reason: DEFAULT_REASON,
    refreshSeconds: DEFAULT_REFRESH,
  };
}

/** The page's draft of a saved config. */
export function draftOf(config: AzureConfig): SettingsDraft {
  const elsewhere = (e: AzureConfig["environments"][number]) =>
    !!e.subscription && e.subscription.toLowerCase() !== config.subscription.toLowerCase();
  const envs = config.environments.map((e, i) => ({
    id: `env-${i}`,
    name: e.name,
    label: e.label ?? "",
    prod: e.prod,
    subscription: e.subscription,
    otherGroups: elsewhere(e) ? [...e.resourceGroups] : [],
  }));
  const owners: Record<string, string> = {};
  config.environments.forEach((e, i) => {
    if (elsewhere(e)) return;
    for (const group of e.resourceGroups) owners[group] = `env-${i}`;
  });
  return {
    subscription: config.subscription,
    tenant: config.tenant,
    envs,
    owners,
    registries: config.registries.join(", "),
    hours: config.pim.defaultHours,
    reason: config.pim.reason,
    refreshSeconds: config.refreshSeconds,
  };
}

/** Environments by what the groups' names suggest, in promotion order with prod marked; each group with its suggestion. */
export function suggestEnvs(draft: SettingsDraft, groups: readonly AzResourceGroup[]): SettingsDraft {
  const names: string[] = [];
  for (const g of groups) {
    const env = g.suggestedEnv?.trim().toLowerCase();
    if (env && !names.includes(env)) names.push(env);
  }
  names.sort((a, b) => promotionRank(a) - promotionRank(b) || a.localeCompare(b));
  const envs = names.map((name, i) => ({
    id: `env-${i}`,
    name,
    label: "",
    prod: isProdName(name),
    subscription: null,
    otherGroups: [],
  }));
  const owners: Record<string, string> = {};
  for (const g of groups) {
    const env = envs.find((e) => e.name === g.suggestedEnv?.trim().toLowerCase());
    if (env) owners[g.name] = env.id;
  }
  return { ...draft, envs, owners };
}

/**
 * The draft of what Find Environments found across the subscriptions, keeping the PIM, registry and
 * refresh settings already in the form.
 */
export function discoveredDraft(draft: SettingsDraft, found: AzureConfig): SettingsDraft {
  return {
    ...draftOf(found),
    registries: draft.registries,
    hours: draft.hours,
    reason: draft.reason,
    refreshSeconds: draft.refreshSeconds,
  };
}

/** A new environment's id, not used by any in `envs`. */
export function newEnvId(envs: readonly EnvDraft[]): string {
  let i = envs.length;
  while (envs.some((e) => e.id === `env-${i}`)) i++;
  return `env-${i}`;
}

/** Moves the environment at `index` one place earlier (-1) or later (+1) in promotion order. */
export function moveEnv(envs: readonly EnvDraft[], index: number, by: -1 | 1): EnvDraft[] {
  const to = index + by;
  if (to < 0 || to >= envs.length) return [...envs];
  const next = [...envs];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** Leaves the environment out, and the groups it owned unused. */
export function removeEnv(draft: SettingsDraft, id: string): SettingsDraft {
  const owners = Object.fromEntries(Object.entries(draft.owners).filter(([, owner]) => owner !== id));
  return { ...draft, envs: draft.envs.filter((e) => e.id !== id), owners };
}

export const registryList = (text: string): string[] =>
  text
    .split(/[\s,;]+/)
    .map((r) => r.trim())
    .filter(Boolean);

/**
 * The config the draft stands for. A group keeps its place in `groupOrder` (the order the
 * subscription lists them); groups the list does not have follow in the order they were given.
 */
export function configOf(draft: SettingsDraft, groupOrder: readonly string[] = []): AzureConfig {
  const owned = Object.keys(draft.owners);
  const rank = (g: string) => {
    const at = groupOrder.indexOf(g);
    return at >= 0 ? at : groupOrder.length + owned.indexOf(g);
  };
  return {
    version: 1,
    subscription: draft.subscription.trim(),
    tenant: draft.tenant?.trim() || null,
    environments: draft.envs.map((e) => ({
      name: e.name.trim(),
      label: e.label.trim() || null,
      resourceGroups: [
        ...owned.filter((g) => draft.owners[g] === e.id).sort((a, b) => rank(a) - rank(b)),
        ...e.otherGroups,
      ],
      subscription: e.subscription,
      prod: e.prod,
    })),
    registries: registryList(draft.registries),
    pim: { defaultHours: draft.hours, reason: draft.reason },
    refreshSeconds: draft.refreshSeconds,
  };
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENV_NAME = /^[A-Za-z0-9_-]+$/;
const GROUP_NAME = /^[\p{L}\p{N}\-_.()]+$/u;
const REGISTRY_NAME = /^[A-Za-z0-9]+$/;

/** What the host would refuse in `config`, in the words of the page; empty when it can be saved. */
export function configProblems(config: AzureConfig): string[] {
  const problems: string[] = [];
  if (!GUID.test(config.subscription)) problems.push(tx("Choose a subscription."));
  if (!config.environments.length) problems.push(tx("Add at least one environment."));
  const names = new Set<string>();
  const owners = new Map<string, string>();
  for (const env of config.environments) {
    if (!ENV_NAME.test(env.name)) {
      problems.push(
        env.name
          ? tx`The environment name ${env.name} can only have letters, digits, - and _.`
          : tx("Every environment needs a name."),
      );
      continue;
    }
    if (names.has(env.name.toLowerCase())) problems.push(tx`There are two environments named ${env.name}.`);
    names.add(env.name.toLowerCase());
    if (!env.resourceGroups.length) problems.push(tx`Give ${env.name} at least one resource group.`);
    // A group name can come back in each subscription; it belongs to one environment per subscription.
    const sub = (env.subscription ?? config.subscription).toLowerCase();
    for (const group of env.resourceGroups) {
      if (!GROUP_NAME.test(group) || group.endsWith(".")) problems.push(tx`${group} is not a resource group name.`);
      const before = owners.get(`${sub}/${group.toLowerCase()}`);
      if (before && before !== env.name) problems.push(tx`${group} belongs to both ${before} and ${env.name}.`);
      owners.set(`${sub}/${group.toLowerCase()}`, env.name);
    }
  }
  for (const registry of config.registries)
    if (!REGISTRY_NAME.test(registry)) problems.push(tx`${registry} is not a registry name: letters and digits only.`);
  if (!(config.pim.defaultHours >= 1 && config.pim.defaultHours <= 24 && Number.isInteger(config.pim.defaultHours)))
    problems.push(tx("A role is activated for 1 to 24 hours."));
  if (!(config.refreshSeconds >= 10)) problems.push(tx("Refresh every 10 seconds or more."));
  return problems;
}

/** The comment the host writes at the top of the file. */
const HEADER = `# The Azure view of OpenIDEA reads this file: the project's environments in promotion order and
# the resource groups each one owns. OpenIDEA only reads from Azure; every change asks first and
# runs an \`az\` command you can see.
`;

/** A TOML basic string. */
export function tomlString(text: string): string {
  let out = '"';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

const tomlArray = (items: readonly string[]) => `[${items.map(tomlString).join(", ")}]`;

/** `.openidea/azure.toml` as the host writes `config`: its header, the settings, each environment, then PIM. */
export function tomlPreview(config: AzureConfig): string {
  const lines = [`version = ${config.version}`, `subscription = ${tomlString(config.subscription)}`];
  if (config.tenant) lines.push(`tenant = ${tomlString(config.tenant)}`);
  lines.push(`refresh_seconds = ${config.refreshSeconds}`);
  if (config.registries.length) lines.push(`registries = ${tomlArray(config.registries)}`);
  for (const env of config.environments) {
    lines.push("", "[[environment]]", `name = ${tomlString(env.name)}`);
    if (env.label) lines.push(`label = ${tomlString(env.label)}`);
    lines.push(`resource_groups = ${tomlArray(env.resourceGroups)}`);
    if (env.subscription) lines.push(`subscription = ${tomlString(env.subscription)}`);
    lines.push(`prod = ${env.prod}`);
  }
  lines.push("", "[pim]", `default_hours = ${config.pim.defaultHours}`, `reason = ${tomlString(config.pim.reason)}`);
  return `${HEADER}\n${lines.join("\n")}\n`;
}

/** Whether two configs would write the same file. */
export const sameConfig = (a: AzureConfig | null | undefined, b: AzureConfig): boolean =>
  !!a && tomlPreview(a) === tomlPreview(b);

/**
 * What differs between the person's machine and an environment, as rows: the apps that run, the
 * resources they use, and the settings of one app (its appsettings files, launch profile and the
 * AppHost on one side; the container app's variables and App Configuration on the other). Values are
 * compared only where both are shown; a secret is never compared, only said to be there.
 */
import { tx as txNow } from "@/platform/i18n";
import type {
  AzAppDetail,
  AzAppSummary,
  AzConfigCell,
  AzConfigCompare,
  AzLocalSetup,
  AzResource,
  LocalProject,
} from "@/platform/ipc";

type Tx = typeof txNow;

export type DiffState = "different" | "onlyHere" | "onlyThere" | "unknown" | "same";
export type DiffSection = "apps" | "resources" | "settings";

/** Worst first: what explains a difference before what is the same. */
export const DIFF_ORDER: readonly DiffState[] = ["different", "onlyThere", "onlyHere", "unknown", "same"];
const SECTION_ORDER: readonly DiffSection[] = ["apps", "resources", "settings"];

export interface DiffRow {
  key: string;
  section: DiffSection;
  /** The group it is shown in: "Apps", or a settings section such as "Certificates". */
  group: string;
  what: string;
  here: string | null;
  there: string | null;
  state: DiffState;
  note: string | null;
}

export interface RemoteSide {
  envLabel: string;
  apps: readonly AzAppSummary[];
  /** Apps read in full, by name. */
  details: Readonly<Record<string, AzAppDetail | undefined>>;
  config: AzConfigCompare | null;
  /** The environment's name, to pick an App Configuration label. */
  env: string;
  resources: readonly AzResource[];
}

export interface DiffChoice {
  /** The app whose settings are compared, by role (`api`); `null`: none. */
  role: string | null;
  /** Which `appsettings.<name>.json` applies over `appsettings.json` (`Development`). */
  environment: string | null;
  /** The launch profile whose variables apply; `null`: the first. */
  profile: string | null;
}

/** `Certificates__Issuer` → `certificates:issuer`: how .NET matches a key. */
export const normKey = (key: string): string => key.replace(/__/g, ":").toLowerCase();

/** `ca-orders-np-eus-api` → `api`. */
export const roleOf = (name: string): string => (name.split(/[-.]/).pop() ?? name).toLowerCase();

interface Value {
  key: string;
  /** The value, when it may be shown and is known. */
  value: string | null;
  masked: boolean;
  /** Where it comes from, as a person reads it. */
  from: string;
}

const known = (v: Value) => v.value !== null && !v.masked;

/** The `appsettings.<name>.json` names of a project: the environments it has settings for. */
export function settingsEnvironments(project: LocalProject | undefined): string[] {
  const names = new Set<string>();
  for (const s of project?.settings ?? []) {
    const m = /^appsettings\.(.+)\.json$/i.exec(s.source);
    if (m) names.add(m[1]!);
  }
  return [...names].sort();
}

/** The project that runs `role` here: a web project of that role, else any project of it. */
export function projectOf(setup: AzLocalSetup, role: string | null): LocalProject | undefined {
  if (!role) return undefined;
  const of = setup.projects.filter((p) => p.role === role && !p.aspireHost);
  return of.find((p) => p.web) ?? of[0];
}

function localValues(setup: AzLocalSetup, choice: DiffChoice, tx: Tx): Map<string, Value> {
  const out = new Map<string, Value>();
  const project = projectOf(setup, choice.role);
  if (!project) return out;
  const put = (key: string, v: Omit<Value, "key">) => out.set(normKey(key), { key, ...v });
  const overlay = choice.environment ? `appsettings.${choice.environment}.json`.toLowerCase() : null;
  for (const file of ["appsettings.json", overlay]) {
    if (!file) continue;
    for (const s of project.settings)
      if (s.source.toLowerCase() === file) put(s.key, { value: s.value, masked: s.masked, from: s.source });
  }
  const profile = project.profiles.find((p) => p.name === choice.profile) ?? project.profiles[0];
  const profileName = profile?.name ?? "";
  for (const s of profile?.environment ?? [])
    put(s.key, { value: s.value, masked: s.masked, from: tx`Launch profile ${profileName}` });
  for (const e of setup.aspire?.environment ?? [])
    if (e.resource.toLowerCase() === choice.role)
      put(e.key, { value: null, masked: false, from: tx("Set by the AppHost") });
  return out;
}

/** The cell of a key to compare: the environment's label, else no label. */
function pickCell(config: AzConfigCompare, env: string): Map<string, { key: string; cell: AzConfigCell }> {
  const out = new Map<string, { key: string; cell: AzConfigCell; rank: number }>();
  for (const row of config.keys) {
    const cell = row.cells[0];
    if (!cell?.present) continue;
    const rank = row.label === null ? 1 : row.label.toLowerCase() === env.toLowerCase() ? 0 : -1;
    if (rank < 0) continue;
    const k = normKey(row.key);
    const was = out.get(k);
    if (!was || rank < was.rank) out.set(k, { key: row.key, cell, rank });
  }
  return out;
}

function remoteValues(remote: RemoteSide, role: string | null, tx: Tx): Map<string, Value> {
  const out = new Map<string, Value>();
  if (!role) return out;
  const app = remote.apps.find((a) => roleOf(a.name) === role || a.role.toLowerCase() === role);
  const detail = app ? remote.details[app.name] : undefined;
  for (const v of detail?.env ?? []) {
    const secret = v.source.kind === "secret" ? v.source.name : null;
    out.set(normKey(v.name), {
      key: v.name,
      value: null,
      masked: secret !== null,
      from: secret !== null ? tx`Container App secret ${secret}` : tx("Container App variable"),
    });
  }
  if (remote.config)
    for (const [k, { key, cell }] of pickCell(remote.config, remote.env)) {
      const ref = cell.keyVaultRef;
      out.set(k, {
        key,
        value: cell.masked || ref ? null : cell.value,
        masked: cell.masked || ref !== null,
        from: ref ? tx("Key Vault reference in App Configuration") : tx("App Configuration"),
      });
    }
  return out;
}

const shown = (v: Value, tx: Tx): string => {
  if (v.masked) return tx`Set, hidden · ${v.from}`;
  if (v.value === null) return v.from;
  if (v.value === "") return tx`Empty · ${v.from}`;
  return `${v.value} · ${v.from}`;
};

/** The first section of a key: `Certificates:Issuer` → `Certificates`. */
const groupOf = (key: string) => key.split(/:|__/)[0] || key;

/** The settings of the chosen app on both sides, one row per key. */
export function settingRows(setup: AzLocalSetup, remote: RemoteSide, choice: DiffChoice, tx: Tx = txNow): DiffRow[] {
  const here = localValues(setup, choice, tx);
  const there = remoteValues(remote, choice.role, tx);
  const env = remote.envLabel;
  const rows: DiffRow[] = [];
  for (const k of new Set([...here.keys(), ...there.keys()])) {
    const h = here.get(k);
    const t = there.get(k);
    const key = (h ?? t)!.key;
    let state: DiffState;
    let note: string | null = null;
    if (h && !t) {
      state = "onlyHere";
      note = tx`Not set in ${env}: the app uses its default there`;
    } else if (t && !h) {
      state = "onlyThere";
      note = tx`Set only in ${env}`;
    } else if (known(h!) && known(t!)) {
      state = h!.value === t!.value ? "same" : "different";
      if (state === "different") note = tx`Another value in ${env}`;
    } else if (known(t!) && t!.value === "" && h!.value !== "") {
      state = "different";
      note = tx`Empty in ${env}, set on your machine`;
    } else {
      state = "unknown";
      note =
        h!.masked || t!.masked
          ? tx("A secret on one side: values are not compared")
          : tx("Set on both sides; a value is not read");
    }
    rows.push({
      key: `setting:${k}`,
      section: "settings",
      group: groupOf(key),
      what: key,
      here: h ? shown(h, tx) : null,
      there: t ? shown(t, tx) : null,
      state,
      note,
    });
  }
  return rows;
}

/** The apps on both sides, by role. */
export function appRows(setup: AzLocalSetup, remote: RemoteSide, tx: Tx = txNow): DiffRow[] {
  const local = new Map<string, string>();
  for (const p of setup.projects) {
    if (p.aspireHost || !p.web) continue;
    const url = p.profiles.flatMap((f) => f.urls).find((u) => u.startsWith("http://")) ?? p.profiles[0]?.urls[0];
    local.set(p.role, url ? `${p.name} · ${url}` : p.name);
  }
  for (const r of setup.aspire?.resources ?? [])
    if (r.kind === "project" && !local.has(r.name.toLowerCase()))
      local.set(r.name.toLowerCase(), tx`${r.name} in the AppHost`);
  const far = new Map<string, string>();
  for (const a of remote.apps) {
    const ingress = remote.details[a.name]?.ingress;
    const parts = [a.name];
    if (ingress) {
      const port = ingress.targetPort;
      parts.push(ingress.external ? tx`external, port ${port}` : tx`internal, port ${port}`);
    }
    far.set(roleOf(a.name), parts.join(" · "));
  }
  const env = remote.envLabel;
  return [...new Set([...local.keys(), ...far.keys()])].sort().map((role) => {
    const h = local.get(role) ?? null;
    const t = far.get(role) ?? null;
    return {
      key: `app:${role}`,
      section: "apps",
      group: tx("Apps"),
      what: role,
      here: h,
      there: t,
      state: h && t ? "same" : h ? "onlyHere" : "onlyThere",
      note: h && t ? tx("Runs on both") : h ? tx`Runs only on your machine` : tx`Runs only in ${env}`,
    } satisfies DiffRow;
  });
}

/** Kinds of resource that a local run and Azure can both have. */
const SHARED_KINDS: Readonly<Record<string, string>> = {
  postgres: "PostgreSQL",
  database: "PostgreSQL",
  redis: "Redis",
  serviceBus: "Service Bus",
  storage: "Storage",
  keyVault: "Key Vault",
  appConfiguration: "App Configuration",
  appInsights: "Application Insights",
};
const LOCAL_KIND_OF: Readonly<Record<string, string>> = { database: "postgres" };

const names = (list: readonly string[]) =>
  list.length <= 3 ? list.join(", ") : `${list.slice(0, 3).join(", ")} +${list.length - 3}`;

/** The resources the AppHost runs beside those of the environment, by kind. */
export function resourceRows(setup: AzLocalSetup, remote: RemoteSide, tx: Tx = txNow): DiffRow[] {
  const local = new Map<string, string[]>();
  for (const r of setup.aspire?.resources ?? []) {
    if (!(r.kind in SHARED_KINDS) && r.kind !== "container") continue;
    const kind = LOCAL_KIND_OF[r.kind] ?? r.kind;
    local.set(kind, [
      ...(local.get(kind) ?? []),
      r.kind === "container" && r.detail ? `${r.name} (${r.detail})` : r.name,
    ]);
  }
  const far = new Map<string, string[]>();
  for (const r of remote.resources) if (r.kind in SHARED_KINDS) far.set(r.kind, [...(far.get(r.kind) ?? []), r.name]);
  const env = remote.envLabel;
  return [...new Set([...local.keys(), ...far.keys()])].sort().map((kind) => {
    const h = local.get(kind);
    const t = far.get(kind);
    return {
      key: `resource:${kind}`,
      section: "resources",
      group: tx("Resources"),
      what: kind === "container" ? tx("Containers") : tx(SHARED_KINDS[kind]!),
      here: h ? names(h) : null,
      there: t ? names(t) : null,
      state: h && t ? "same" : h ? "onlyHere" : "onlyThere",
      note: h && t ? tx("On both, each its own") : h ? tx("Only on your machine") : tx`Only in ${env}`,
    } satisfies DiffRow;
  });
}

/** Every row: apps, resources, then the chosen app's settings. */
export function localVsRemote(setup: AzLocalSetup, remote: RemoteSide, choice: DiffChoice, tx: Tx = txNow): DiffRow[] {
  return [...appRows(setup, remote, tx), ...resourceRows(setup, remote, tx), ...settingRows(setup, remote, choice, tx)];
}

export const isDifference = (state: DiffState): boolean =>
  state === "different" || state === "onlyHere" || state === "onlyThere";

export interface DiffGroup {
  key: string;
  section: DiffSection;
  title: string;
  /** What is shown, worst first. */
  rows: DiffRow[];
  /** Of all its rows, by state, before the filter. */
  counts: Record<DiffState, number>;
}

export interface DiffView {
  groups: DiffGroup[];
  /** Rows the same or not compared that are not shown. */
  hidden: number;
  counts: Record<DiffState, number>;
}

const zero = (): Record<DiffState, number> => ({ different: 0, onlyHere: 0, onlyThere: 0, unknown: 0, same: 0 });

/**
 * The rows grouped, groups with differences first: only the differences unless `all`, and only rows
 * whose text has `filter` in it.
 */
export function groupRows(rows: readonly DiffRow[], filter: string, all: boolean): DiffView {
  const needle = filter.trim().toLowerCase();
  const matches = (r: DiffRow) =>
    !needle || [r.what, r.here, r.there, r.note, r.group].some((t) => t?.toLowerCase().includes(needle));
  const byGroup = new Map<string, DiffGroup>();
  const counts = zero();
  let hidden = 0;
  for (const r of rows) {
    counts[r.state]++;
    const key = `${r.section}:${r.group.toLowerCase()}`;
    let group = byGroup.get(key);
    if (!group) {
      group = { key, section: r.section, title: r.group, rows: [], counts: zero() };
      byGroup.set(key, group);
    }
    group.counts[r.state]++;
    if (!matches(r)) continue;
    if (!all && !isDifference(r.state)) {
      hidden++;
      continue;
    }
    group.rows.push(r);
  }
  const rank = (s: DiffState) => DIFF_ORDER.indexOf(s);
  const differences = (g: DiffGroup) => g.counts.different + g.counts.onlyHere + g.counts.onlyThere;
  const groups = [...byGroup.values()]
    .filter((g) => g.rows.length > 0)
    .map((g) => ({ ...g, rows: g.rows.sort((a, b) => rank(a.state) - rank(b.state) || a.what.localeCompare(b.what)) }))
    .sort(
      (a, b) =>
        SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section) ||
        Number(b.counts.different > 0) - Number(a.counts.different > 0) ||
        differences(b) - differences(a) ||
        a.title.localeCompare(b.title),
    );
  return { groups, hidden, counts };
}

/** The environment a machine is compared with first: one named nonprod, else the last before prod. */
export function envToCompare(envs: readonly { name: string; prod: boolean }[]): string | null {
  const named = envs.find((e) => /non-?prod/i.test(e.name));
  if (named) return named.name;
  const before = envs.filter((e) => !e.prod);
  return before.at(-1)?.name ?? envs[0]?.name ?? null;
}

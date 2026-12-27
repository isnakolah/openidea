/**
 * What the resource pages of the Azure view work out from what was read: where a resource lives,
 * which failures are an app's, how a configuration value shows, the state of a secret, a queue or
 * a server, and where each image of a registry runs. Pure: times come in as arguments.
 */
import type {
  AzAppSummary,
  AzConfigCell,
  AzEnvOverview,
  AzMetricSeries,
  AzRegistry,
  AzResourceKind,
  AzSecretMeta,
  AzTag,
} from "@/platform/ipc";
import { revisionState, type AzState } from "../parts/Mark";
import { timeOf } from "./numbers";

const DAY = 24 * 60 * 60_000;

// Resources

/** The subscription, resource group and name of an ARM id; `null` for a part it does not have. */
export function armParts(id: string): { subscription: string | null; resourceGroup: string | null; name: string } {
  const parts = id.split("/").filter(Boolean);
  let subscription: string | null = null;
  let resourceGroup: string | null = null;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]!.toLowerCase();
    if (part === "subscriptions") subscription = parts[i + 1]!;
    else if (part === "resourcegroups") resourceGroup = parts[i + 1]!;
  }
  return { subscription, resourceGroup, name: parts.at(-1) ?? id };
}

/** The environment's resources of one kind, in the order the overview has them. */
export const resourcesOf = (env: AzEnvOverview | undefined, kind: AzResourceKind) =>
  (env?.resources ?? []).filter((r) => r.kind === kind);

/** Whether a cloud role name of Application Insights is this app: its name, its short role, or a part that is it. */
export function sameRole(role: string, app: Pick<AzAppSummary, "name" | "role">): boolean {
  const said = role.trim().toLowerCase();
  if (!said) return false;
  const name = app.name.toLowerCase();
  const short = app.role.toLowerCase();
  if (said === name || said === short) return true;
  return short.length > 1 && said.split(/[-_.\s/]+/).includes(short);
}

/** The app of `env` that a cloud role name stands for, if one does. */
export const appOfRole = <A extends Pick<AzAppSummary, "name" | "role">>(
  apps: readonly A[],
  role: string,
): A | undefined =>
  apps.find((a) => a.name.toLowerCase() === role.trim().toLowerCase()) ?? apps.find((a) => sameRole(role, a));

// Metrics

export type MetricPick = "total" | "average" | "maximum";

/** One value per point of a metric, by the aggregation it is read in; `null` where Azure has none. */
export function seriesValues(series: AzMetricSeries | undefined, pick: MetricPick): (number | null)[] {
  return (series?.points ?? []).map((p) => {
    const value = p[pick] ?? (pick === "total" ? null : (p.average ?? p.maximum ?? null));
    return value === null || !Number.isFinite(value) ? null : value;
  });
}

/** The newest value that is there. */
export const lastValue = (values: readonly (number | null)[]): number | null =>
  values.findLast((v): v is number => v !== null) ?? null;

export const sumValues = (values: readonly (number | null)[]): number =>
  values.reduce<number>((sum, v) => sum + (v ?? 0), 0);

/** The series of a metric, by its name as asked for. */
export const seriesNamed = (all: readonly AzMetricSeries[] | null, name: string): AzMetricSeries | undefined =>
  all?.find((s) => s.name.toLowerCase() === name.toLowerCase());

/** From `failAt` a share or percentage is failing, from `watchAt` to watch. */
export function levelState(value: number | null, watchAt: number, failAt: number): AzState | undefined {
  if (value === null) return undefined;
  if (value >= failAt) return "failing";
  return value >= watchAt ? "watch" : "healthy";
}

// App Configuration

export type KeyDiff = "same" | "differs" | "missing";

/** The secret's name in a Key Vault secret URI (`https://kv.vault.azure.net/secrets/name/version`). */
export function vaultSecretName(uri: string): string {
  const m = /\/secrets\/([^/?#]+)/i.exec(uri);
  return m ? decodeURIComponent(m[1]!) : uri;
}

/** What a cell stands for when cells are compared: a masked value counts as equal, it cannot be read. */
function cellSignature(cell: AzConfigCell): string | null {
  if (!cell.present) return null;
  if (cell.masked) return "masked";
  if (cell.keyVaultRef) return `vault:${vaultSecretName(cell.keyVaultRef).toLowerCase()}`;
  return `value:${cell.value ?? ""}`;
}

/** The environments (by column) whose store has none of the keys: an empty store, not a missing key. */
export const emptyColumns = (rows: readonly { cells: readonly AzConfigCell[] }[]): Set<string> =>
  new Set(
    rows.length
      ? rows[0]!.cells
          .map((c) => c.env)
          .filter((env) => rows.every((r) => !r.cells.find((c) => c.env === env)?.present))
      : [],
  );

/**
 * Missing in some environment, there everywhere with another value somewhere, or the same. Environments in
 * `empty` (a store with no keys) do not count.
 */
export function keyDiff(cells: readonly AzConfigCell[], empty: ReadonlySet<string> = new Set()): KeyDiff {
  const counted = cells.filter((c) => !empty.has(c.env));
  const present = counted.filter((c) => c.present);
  if (present.length < counted.length) return "missing";
  return new Set(present.map(cellSignature)).size > 1 ? "differs" : "same";
}

/** A value as the page shows it: a secret-looking one masked, a Key Vault reference by its secret. */
export type ShownValue =
  | { kind: "missing" }
  | { kind: "masked" }
  | { kind: "vault"; secret: string; uri: string }
  | { kind: "flag"; on: boolean; text: string }
  | { kind: "value"; text: string };

const FLAG_PREFIX = ".appconfig.featureflag/";
const FLAG_TYPE = "application/vnd.microsoft.appconfig.ff+json";

/** The feature flag's own name, for a feature-flag key; `null` for any other key. */
export const flagName = (key: string): string | null =>
  key.startsWith(FLAG_PREFIX) ? key.slice(FLAG_PREFIX.length) || null : null;

/** Whether a feature flag's JSON value says it is on; `null` when it is not a flag's value. */
function flagOn(value: string | null): boolean | null {
  try {
    const parsed: unknown = JSON.parse(value ?? "");
    const enabled = typeof parsed === "object" && parsed !== null ? (parsed as { enabled?: unknown }).enabled : null;
    return typeof enabled === "boolean" ? enabled : null;
  } catch {
    return null;
  }
}

export function shownValue(cell: {
  present?: boolean;
  masked: boolean;
  value: string | null;
  keyVaultRef: string | null;
  contentType?: string | null;
}): ShownValue {
  if (cell.present === false) return { kind: "missing" };
  if (cell.masked) return { kind: "masked" };
  if (cell.keyVaultRef) return { kind: "vault", secret: vaultSecretName(cell.keyVaultRef), uri: cell.keyVaultRef };
  const on = cell.contentType?.startsWith(FLAG_TYPE) ? flagOn(cell.value) : null;
  if (on !== null) return { kind: "flag", on, text: cell.value ?? "" };
  return { kind: "value", text: cell.value ?? "" };
}

const SECRET_LOOKING =
  /secret|password|passwd|pwd|token|apikey|api_key|connectionstring|connection_string|sas|credential/i;

/** A key or content type that looks secret: its value shows as dots, as the host masks it. */
export const looksSecret = (key: string, contentType?: string | null): boolean =>
  SECRET_LOOKING.test(key) || SECRET_LOOKING.test(contentType ?? "");

// Key Vault

/** Under this many days to its expiry a secret is to watch. */
export const EXPIRY_WATCH_DAYS = 30;

/** Expired: failing; expiring within 30 days: to watch; disabled: not in use. */
export function secretState(secret: Pick<AzSecretMeta, "enabled" | "expires">, now: number): AzState {
  if (!secret.enabled) return "notYet";
  const at = timeOf(secret.expires);
  if (at === null) return "healthy";
  if (at <= now) return "failing";
  return at - now < EXPIRY_WATCH_DAYS * DAY ? "watch" : "healthy";
}

/** Whole days until `expires`, rounded down; negative once it is past. */
export function daysLeft(expires: string | null, now: number): number | null {
  const at = timeOf(expires);
  return at === null ? null : Math.floor((at - now) / DAY);
}

// Service Bus

/** From this many dead letters a subscription or queue is failing; from one, to watch. */
export const DEAD_LETTERS_FAILING = 50;

/** By its dead letters first, then by whether it takes messages. */
export function deadLetterState(deadLetters: number, status: string): AzState {
  if (deadLetters >= DEAD_LETTERS_FAILING) return "failing";
  if (deadLetters > 0) return "watch";
  const said = status.trim().toLowerCase();
  if (!said || said === "active") return "healthy";
  if (said === "disabled") return "notYet";
  if (said === "creating" || said === "renaming" || said === "restoring") return "deploying";
  return "watch";
}

// PostgreSQL

/** As Azure reports a flexible server's state. */
export function serverState(state: string): AzState {
  const said = state.trim().toLowerCase();
  if (said === "ready") return "healthy";
  if (!said || said === "stopped" || said === "disabled") return "notYet";
  if (["starting", "stopping", "updating", "provisioning", "restarting", "migrating"].includes(said))
    return "deploying";
  return "watch";
}

interface SourceLike {
  id?: string;
  host?: string;
  database?: string;
}

/** The Database tool window's data source for the server `fqdn`, the one of `database` first. */
export function sourceFor<S extends SourceLike>(sources: readonly S[], fqdn: string, database?: string): S | undefined {
  const host = fqdn.trim().toLowerCase();
  if (!host) return undefined;
  const mine = sources.filter((s) => s.id && (s.host ?? "").trim().toLowerCase() === host);
  return (database && mine.find((s) => s.database === database)) || mine[0];
}

// Container Registry

export interface ImageRef {
  /** The login server, such as `acrshop.azurecr.io`; empty for Docker Hub. */
  registry: string;
  repository: string;
  tag: string | null;
  digest: string | null;
}

/** An image reference `[registry/]repository[:tag][@digest]`. */
export function parseImage(image: string): ImageRef | null {
  let rest = image.trim();
  if (!rest) return null;
  let digest: string | null = null;
  const at = rest.indexOf("@");
  if (at >= 0) {
    digest = rest.slice(at + 1) || null;
    rest = rest.slice(0, at);
  }
  const slash = rest.indexOf("/");
  const first = slash >= 0 ? rest.slice(0, slash) : "";
  const hasRegistry = slash >= 0 && (first.includes(".") || first.includes(":") || first === "localhost");
  const registry = hasRegistry ? first.toLowerCase() : "";
  const path = hasRegistry ? rest.slice(slash + 1) : rest;
  const colon = path.lastIndexOf(":");
  const tag = colon > path.lastIndexOf("/") ? path.slice(colon + 1) || null : null;
  const repository = tag !== null ? path.slice(0, colon) : path;
  return repository ? { registry, repository, tag, digest } : null;
}

/** Where a revision runs an image: its environment, app and how much of the app's traffic it takes. */
export interface ImageRun {
  env: string;
  app: string;
  revision: string;
  traffic: number;
  state: AzState;
}

export interface ImageRuns {
  /** By `repository:tag`, as `tagKey` writes it. */
  byTag: Map<string, ImageRun[]>;
  /** Revisions that run an image of this registry whose tag is not among the tags read. */
  unlisted: (ImageRun & { image: string })[];
}

export const tagKey = (repository: string, tag: string): string => `${repository.toLowerCase()}:${tag}`;

/**
 * Every active revision of `envs` that runs an image of `registry`: by digest wherever the image
 * came from, else by repository and tag in this registry's login server.
 */
export function imageRuns(
  registry: Pick<AzRegistry, "loginServer" | "repositories">,
  envs: readonly AzEnvOverview[],
): ImageRuns {
  const server = registry.loginServer.toLowerCase();
  const byDigest = new Map<string, { repository: string; tag: AzTag }>();
  const byName = new Map<string, { repository: string; tag: AzTag }>();
  for (const repo of registry.repositories)
    for (const tag of repo.tags) {
      if (tag.digest && !byDigest.has(tag.digest)) byDigest.set(tag.digest, { repository: repo.name, tag });
      byName.set(tagKey(repo.name, tag.name), { repository: repo.name, tag });
    }
  const byTag = new Map<string, ImageRun[]>();
  const unlisted: (ImageRun & { image: string })[] = [];
  for (const env of envs)
    for (const app of env.apps)
      for (const revision of app.revisions) {
        if (!revision.active) continue;
        const ref = parseImage(revision.image);
        if (!ref) continue;
        const found =
          (ref.digest ? byDigest.get(ref.digest) : undefined) ??
          (ref.registry === server && ref.tag ? byName.get(tagKey(ref.repository, ref.tag)) : undefined);
        const run: ImageRun = {
          env: env.name,
          app: app.name,
          revision: revision.name,
          traffic: revision.trafficWeight,
          state: revisionState(revision),
        };
        if (found) {
          const key = tagKey(found.repository, found.tag.name);
          byTag.set(key, [...(byTag.get(key) ?? []), run]);
        } else if (ref.registry === server) unlisted.push({ ...run, image: revision.image });
      }
  return { byTag, unlisted };
}

/** `sha256:9f2c…e01`: enough of a digest to tell it apart. */
export function shortDigest(digest: string): string {
  const [algo, hex] = digest.includes(":") ? digest.split(":", 2) : ["", digest];
  const short = hex!.length > 10 ? `${hex!.slice(0, 4)}…${hex!.slice(-3)}` : hex!;
  return algo ? `${algo}:${short}` : short;
}

/** The registry names the view knows: in the environments' resource groups, then the config's own. */
export function registryNames(envs: readonly AzEnvOverview[], extra: readonly string[]): string[] {
  const names: string[] = [];
  const add = (name: string) => {
    if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
  };
  for (const env of envs) for (const r of resourcesOf(env, "registry")) add(r.name);
  for (const name of extra) add(name.trim());
  return names;
}

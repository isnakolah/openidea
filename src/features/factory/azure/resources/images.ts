/**
 * The images the environments' container apps run, worked out from their active revisions alone:
 * what a registry page can say when the registry itself cannot be read, and the filter and grouping
 * the image lists share. Pure.
 */
import type { AzEnvOverview } from "@/platform/ipc";
import { revisionState, type AzState } from "../parts/Mark";
import { parseImage } from "../pages/resourceModel";

export interface ImageRunHere {
  env: string;
  app: string;
  revision: string;
  traffic: number;
  /** When the revision was made: since then it runs this image. */
  since: string;
  state: AzState;
}

export interface ImageInUse {
  /** As the revision names it. */
  image: string;
  /** The login server (`acrshareddeus.azurecr.io`); empty for Docker Hub. */
  registry: string;
  repository: string;
  tag: string | null;
  digest: string | null;
  runs: ImageRunHere[];
  /** The oldest run's `since`. */
  since: string;
}

/** The registry name of a login server: `acrshareddeus` of `acrshareddeus.azurecr.io`. */
export const registryName = (server: string): string => server.split(".")[0] ?? server;

const sameRegistry = (server: string, registry: string) => {
  const s = server.toLowerCase();
  const r = registry.toLowerCase();
  return s === r || registryName(s) === r;
};

/**
 * Every image an active revision of `envs` runs, one entry per image (by digest when it has one,
 * else by repository and tag); of one registry when `registry` (a name or a login server) is given.
 * By repository, then the newest first.
 */
export function imagesInUse(envs: readonly AzEnvOverview[], registry?: string | null): ImageInUse[] {
  const found = new Map<string, ImageInUse>();
  for (const env of envs)
    for (const app of env.apps)
      for (const revision of app.revisions) {
        if (!revision.active) continue;
        const ref = parseImage(revision.image);
        if (!ref) continue;
        if (registry && !sameRegistry(ref.registry, registry)) continue;
        const key = `${ref.registry}/${ref.repository}${ref.digest ? `@${ref.digest}` : `:${ref.tag ?? ""}`}`;
        const run: ImageRunHere = {
          env: env.name,
          app: app.name,
          revision: revision.name,
          traffic: revision.trafficWeight,
          since: revision.createdTime,
          state: revisionState(revision),
        };
        const known = found.get(key);
        if (known) {
          known.runs.push(run);
          if (run.since && (!known.since || run.since < known.since)) known.since = run.since;
        } else
          found.set(key, {
            image: revision.image,
            registry: ref.registry,
            repository: ref.repository,
            tag: ref.tag,
            digest: ref.digest,
            runs: [run],
            since: run.since,
          });
      }
  return [...found.values()].sort((a, b) => a.repository.localeCompare(b.repository) || b.since.localeCompare(a.since));
}

/** The Azure container registries the revisions pull from, by name. */
export function registriesInUse(envs: readonly AzEnvOverview[]): string[] {
  const names = new Set<string>();
  for (const image of imagesInUse(envs))
    if (image.registry.endsWith(".azurecr.io")) names.add(registryName(image.registry));
  return [...names].sort();
}

/** The images whose repository, tag, digest, app or environment has every word of `text`. */
export function filterImages(images: readonly ImageInUse[], text: string): ImageInUse[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return images.slice();
  return images.filter((i) => {
    const hay = [i.repository, i.tag ?? "", i.digest ?? "", ...i.runs.flatMap((r) => [r.app, r.env, r.revision])]
      .join("\n")
      .toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface ImageGroup {
  key: string;
  /** The repository, or `env · app`. */
  label: string;
  images: ImageInUse[];
}

/** By repository, in the order the images come. */
export function byRepository(images: readonly ImageInUse[]): ImageGroup[] {
  const groups = new Map<string, ImageGroup>();
  for (const i of images) {
    const g = groups.get(i.repository) ?? { key: i.repository, label: i.repository, images: [] };
    g.images.push(i);
    groups.set(i.repository, g);
  }
  return [...groups.values()];
}

/** By the app that runs them, environments in `order`, apps by name; an image two apps run is under both. */
export function byApp(images: readonly ImageInUse[], order: readonly string[]): ImageGroup[] {
  const groups = new Map<string, ImageGroup & { env: string; app: string }>();
  for (const i of images)
    for (const r of i.runs) {
      const key = `${r.env}/${r.app}`;
      const g = groups.get(key) ?? { key, label: `${r.env} · ${r.app}`, env: r.env, app: r.app, images: [] };
      if (!g.images.includes(i)) g.images.push(i);
      groups.set(key, g);
    }
  const rank = (env: string) => {
    const at = order.indexOf(env);
    return at < 0 ? order.length : at;
  };
  return [...groups.values()]
    .sort((a, b) => rank(a.env) - rank(b.env) || a.app.localeCompare(b.app))
    .map(({ key, label, images: list }) => ({ key, label, images: list }));
}

/** A number in few characters: 950, 1.2k, 3.4M. */
export function compact(n: number): string {
  if (!Number.isFinite(n)) return "–";
  const abs = Math.abs(n);
  const short = (v: number, unit: string) => `${String(Number(v.toFixed(v >= 10 ? 0 : 1)))}${unit}`;
  if (abs >= 1e9) return short(n / 1e9, "G");
  if (abs >= 1e6) return short(n / 1e6, "M");
  if (abs >= 1e3) return short(n / 1e3, "k");
  return String(Math.round(n));
}

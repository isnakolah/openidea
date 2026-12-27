/** Which page of the Azure view shows a resource, and the name of its kind. */
import { tx } from "@/platform/i18n";
import type { AzEnvOverview, AzFiredAlert, AzResource, AzResourceKind } from "@/platform/ipc";
import type { AzureRoute } from "../store";

const KIND_LABELS: Readonly<Record<AzResourceKind, string>> = {
  containerApp: "Container App",
  containerAppEnvironment: "Container Apps environment",
  appInsights: "Application Insights",
  logAnalytics: "Log Analytics",
  appConfiguration: "App Configuration",
  keyVault: "Key Vault",
  serviceBus: "Service Bus",
  postgres: "PostgreSQL",
  registry: "Container Registry",
  redis: "Redis",
  storage: "Storage",
  other: "Other",
};

/** "Key Vault", translated. */
export const kindLabel = (kind: AzResourceKind): string => tx(KIND_LABELS[kind]);

/** The order data and platform resources are listed in. */
export const KIND_ORDER: readonly AzResourceKind[] = [
  "postgres",
  "redis",
  "serviceBus",
  "appConfiguration",
  "keyVault",
  "registry",
  "storage",
  "containerAppEnvironment",
  "appInsights",
  "logAnalytics",
  "other",
];

/** The page of the view that shows a resource of `env`; `null` for a kind without one. */
export function routeOfResource(env: string, resource: Pick<AzResource, "kind" | "name">): AzureRoute | null {
  switch (resource.kind) {
    case "containerApp":
      return { page: "app", env, name: resource.name };
    case "containerAppEnvironment":
      return { page: "app", env };
    // A config route's name is a key: the store itself is the environment's own.
    case "appConfiguration":
    case "keyVault":
      return { page: "config", env };
    case "serviceBus":
      return { page: "bus", env, name: resource.name };
    case "postgres":
      return { page: "postgres", env, name: resource.name };
    case "registry":
      return { page: "registry", env, name: resource.name };
    case "redis":
      return { page: "redis", env, name: resource.name };
    case "storage":
      return { page: "storage", env, name: resource.name };
    default:
      return null;
  }
}

const lastSegment = (id: string) => id.split("/").filter(Boolean).at(-1) ?? id;

/**
 * The resource `target` names, a full id or a name, in `envs`; in `env` first when it is given.
 * Container apps count too, as resources of kind `containerApp`.
 */
export function findResource(
  envs: readonly AzEnvOverview[],
  target: string,
  env?: string | null,
): { env: string; resource: Pick<AzResource, "id" | "name" | "kind"> } | null {
  const wanted = target.trim().toLowerCase();
  if (!wanted) return null;
  const name = lastSegment(wanted);
  const ordered = env ? [...envs].sort((a, b) => Number(b.name === env) - Number(a.name === env)) : envs;
  for (const byId of [true, false])
    for (const e of ordered) {
      const all: Pick<AzResource, "id" | "name" | "kind">[] = [
        ...e.resources,
        ...e.apps.map((a) => ({ id: a.id, name: a.name, kind: "containerApp" as const })),
      ];
      const found = all.find((r) => (byId ? r.id.toLowerCase() === wanted : r.name.toLowerCase() === name));
      if (found) return { env: e.name, resource: found };
    }
  return null;
}

/** Where an alert's target leads in the view, if anywhere. */
export function alertRoute(
  alert: Pick<AzFiredAlert, "target" | "environment">,
  envs: readonly AzEnvOverview[],
): AzureRoute | null {
  const found = findResource(envs, alert.target, alert.environment);
  return found ? routeOfResource(found.env, found.resource) : null;
}

/** The last part of a resource id, for a name to show: `ca-orders-np-api`. */
export const resourceName = (target: string): string => lastSegment(target);

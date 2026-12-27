/**
 * A link that opens a part of OpenIDEA, never the system browser: a page of the Azure view, or
 * whatever `onOpen` opens. Its tooltip says where it leads.
 */
import clsx from "clsx";
import type { ReactNode } from "react";
import { tx } from "@/platform/i18n";
import { tooltipAttrs } from "@/ui";
import { go, tabTitle, type AzureRoute } from "../store";
import styles from "./parts.module.css";

/** Where `route` leads, as a tooltip says it. */
export function opensText(route: AzureRoute): string {
  if ("tab" in route) return tx`Opens ${tabTitle(route.tab)} in the Azure view`;
  if (route.page === "incident") return route.id ? tx("Opens the incident") : tx("Opens the incidents");
  const { env } = route;
  switch (route.page) {
    case "app":
      return route.name ? tx`Opens the app ${route.name} in ${env}` : tx`Opens the apps of ${env}`;
    case "config":
      return route.name
        ? tx`Opens ${route.name} in the configuration of ${env}`
        : tx`Opens the configuration of ${env}`;
    case "bus":
      return tx`Opens Service Bus in ${env}`;
    case "postgres":
      return tx`Opens PostgreSQL in ${env}`;
    case "registry":
      return route.name ? tx`Opens the registry ${route.name}` : tx`Opens the registries of ${env}`;
    case "redis":
      return route.name ? tx`Opens the Redis cache ${route.name}` : tx`Opens Redis in ${env}`;
    case "storage":
      return route.name ? tx`Opens the storage account ${route.name}` : tx`Opens Storage in ${env}`;
    case "trace":
      return tx`Opens the trace of ${route.operationId} in ${env}`;
    case "local":
      return tx`Opens your machine beside ${env}`;
  }
}

interface InLinkProps {
  children: ReactNode;
  /** A page of the Azure view. */
  to?: AzureRoute;
  /** Anything else in OpenIDEA: an editor tab, a tool window, a card. */
  onOpen?: () => void;
  /** Where it leads, for the tooltip; said for `to` by itself. */
  opens?: string;
  className?: string;
}

export function InLink({ children, to, onOpen, opens, className }: InLinkProps) {
  const tip = opens ?? (to ? opensText(to) : undefined);
  return (
    <button
      type="button"
      className={clsx(styles.link, className)}
      onClick={() => {
        onOpen?.();
        if (to) go(to);
      }}
      data-tooltip-focus=""
      {...tooltipAttrs(tip, undefined, true)}
    >
      {children}
    </button>
  );
}

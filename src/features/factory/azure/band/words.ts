/** How the map and the band say their numbers: compact counts, shares and times. */
import { tx } from "@/platform/i18n";
import { latency, percent } from "../pages/numbers";
import type { MapEdge, MapNode, NodeKind } from "./graph";

interface Totals {
  calls: number;
  failed: number;
  p95: number;
}

/** 950, 1.2k, 3.4M. */
export function compact(n: number): string {
  const abs = Math.abs(n);
  const short = (v: number) => String(Number(v.toFixed(v < 10 ? 1 : 0)));
  if (abs >= 1_000_000) return `${short(n / 1_000_000)}M`;
  if (abs >= 1_000) return `${short(n / 1_000)}k`;
  return String(Math.round(n));
}

const KIND_NAMES: Readonly<Record<NodeKind, string>> = {
  outside: "Who calls",
  app: "Container App",
  role: "Service",
  serviceBus: "Service Bus",
  postgres: "Postgres",
  redis: "Redis",
  appConfiguration: "App Configuration",
  keyVault: "Key Vault",
  storage: "Storage",
  registry: "Registry",
  http: "HTTP",
  more: "More",
};

/** What kind of box it is, translated. */
export const kindName = (kind: NodeKind): string => tx(KIND_NAMES[kind]);

/** "1.2k calls · 0.4% failed · p95 120 ms", or that nothing called it. */
export function callsLine(t: Totals): string {
  if (t.calls === 0) return tx("Quiet");
  const calls = compact(t.calls);
  const share = percent(t.failed / t.calls);
  const p95 = latency(t.p95);
  return t.failed > 0 ? tx`${calls} · ${share} failed · p95 ${p95}` : tx`${calls} · p95 ${p95}`;
}

/** The box's second line. */
export function nodeLine(node: MapNode, totals: Totals = node): string {
  if (node.kind === "more") return tx`${node.folded} more services`;
  if (node.kind === "registry") return node.readable ? tx("Images") : tx("Images only");
  return callsLine(totals);
}

/** Said of a service outside the project's resource groups: what is known of it comes from traces. */
export function unreadableText(node: MapNode): string | null {
  if (node.readable || node.kind === "outside" || node.kind === "more" || node.kind === "app" || node.kind === "role")
    return null;
  if (node.kind === "registry")
    return tx(
      "Not in the project's resource groups: known from the apps' images only, and not readable with this sign-in.",
    );
  if (node.kind === "http") return tx("Outside the environment: known from the calls made to it.");
  return tx("Not in the project's resource groups: known from its traces only, and not readable with this sign-in.");
}

/** The box's name as a sentence, for its tooltip and screen readers. */
export function nodeTitle(node: MapNode): string {
  if (node.kind === "outside") return tx("Who calls: tests, people and browsers");
  if (node.kind === "more") return tx`${node.folded} more services, the least called`;
  const kind = kindName(node.kind);
  const name = node.app?.name ?? node.name;
  return node.detail ? `${kind} ${name} · ${node.detail}` : `${kind} ${name}`;
}

/** "From api to Postgres: 1.2k calls, 0.4% failed, p95 120 ms". */
export function edgeTitle(edge: MapEdge, from: MapNode, to: MapNode, totals: Totals = edge): string {
  const a = from.kind === "more" ? tx("more services") : from.name;
  const b = to.kind === "more" ? tx("more services") : to.name;
  if (edge.image) return tx`${b} runs an image from ${a}`;
  const line = callsLine(totals);
  if (edge.async)
    return edge.both ? tx`Messages between ${a} and ${b}, both ways: ${line}` : tx`Messages from ${a} to ${b}: ${line}`;
  return tx`From ${a} to ${b}: ${line}`;
}

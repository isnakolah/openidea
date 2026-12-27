/**
 * The Service Bus messages the apps exchanged, as Application Insights recorded them, grouped by
 * namespace and queue or topic; and which namespaces they name that this sign-in cannot read. Pure.
 */
import type { AzBusFlow } from "@/platform/ipc";

export interface FlowGroup {
  key: string;
  namespace: string;
  /** The queue or topic. */
  entity: string;
  /** Failing first, then the busiest. */
  flows: AzBusFlow[];
  count: number;
  failed: number;
  lastAt: string;
}

const failingFirst = (a: { failed: number; count: number }, b: { failed: number; count: number }) =>
  Number(b.failed > 0) - Number(a.failed > 0) || b.count - a.count;

/** By namespace and entity: groups with failures first, then the busiest. */
export function groupFlows(flows: readonly AzBusFlow[]): FlowGroup[] {
  const groups = new Map<string, FlowGroup>();
  for (const flow of flows) {
    const key = `${flow.namespace.toLowerCase()}/${flow.entity.toLowerCase()}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, namespace: flow.namespace, entity: flow.entity, flows: [], count: 0, failed: 0, lastAt: "" };
      groups.set(key, group);
    }
    group.flows.push(flow);
    group.count += flow.count;
    group.failed += flow.failed;
    if (flow.lastAt > group.lastAt) group.lastAt = flow.lastAt;
  }
  const all = [...groups.values()];
  for (const g of all) g.flows.sort(failingFirst);
  return all.sort(failingFirst);
}

/** What a filter matches a flow by. */
export const flowText = (flow: AzBusFlow): string =>
  [flow.namespace, flow.entity, flow.subscription ?? "", flow.role, flow.name, flow.operation].join(" ");

/**
 * The namespaces the flows name that are not among `readable` (the namespaces Azure Resource Manager
 * listed for this sign-in); all of them when none could be read.
 */
export function unreadableNamespaces(flows: readonly AzBusFlow[], readable: readonly string[] | null): string[] {
  const known = new Set((readable ?? []).map((n) => n.toLowerCase()));
  const named = new Map<string, string>();
  for (const f of flows) if (f.namespace) named.set(f.namespace.toLowerCase(), f.namespace);
  return [...named.entries()]
    .filter(([lower]) => !known.has(lower))
    .map(([, name]) => name)
    .sort();
}

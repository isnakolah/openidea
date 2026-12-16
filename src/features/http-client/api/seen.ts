/** Without an OpenAPI document, the requests sent so far say which fields an endpoint takes. */
import type { HttpExchange } from "@/platform/ipc";
import type { EndpointEntry } from "@/workbench/contributions";
import { endpointOf } from "./cover";
import { jsonOf } from "./results";
import type { Run } from "./runs";

const MAX = 3;

export function seenFields(
  entry: EndpointEntry,
  runs: readonly Run[],
  exchanges: Readonly<Record<string, HttpExchange>>,
): { names: string[]; requests: number } {
  const names = new Set<string>();
  let requests = 0;
  for (const run of runs)
    for (const [i, step] of run.info.steps.entries()) {
      if (requests >= MAX) break;
      const id = run.results[i]?.exchange;
      if (!id || step.method !== entry.method || !endpointOf([entry], step.method, step.url)) continue;
      const sent = jsonOf(exchanges[id]?.request.body);
      if (typeof sent !== "object" || sent === null || Array.isArray(sent)) continue;
      requests++;
      for (const name of Object.keys(sent)) names.add(name);
    }
  return { names: [...names], requests };
}

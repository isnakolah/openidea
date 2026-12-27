/**
 * The task page's Details rows for a merged change (Pipeline, Deployed, Gates), from the same
 * delivery the card's Azure chip and the band read. None while Azure or Azure DevOps is not set up,
 * or the change is not merged.
 */
import { tx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import { clockOrDay } from "../../shared/format";
import { mergedPullRequest, type Delivery } from "../delivery";
import { useDelivery, useDeliveryReady } from "../deliveryStore";
import { openAzure, showRun } from "../open";
import { runState, worst, type AzState } from "../parts/Mark";
import { pickEnv } from "../store";
import { msOf } from "../timeline";

export type RowMark = "ok" | "bad" | "now" | "you" | "none";

export interface DeliveryRow {
  id: string;
  label: string;
  mark: RowMark;
  text: string;
  tip?: string;
  run?: () => void;
}

const MARKS: Readonly<Record<AzState, RowMark>> = {
  healthy: "ok",
  failing: "bad",
  waits: "you",
  watch: "now",
  deploying: "now",
  notYet: "none",
};

/** The rows of a delivery; none before a run on main comes from the change. */
export function deliveryRows(delivery: Delivery): DeliveryRow[] {
  const newest = delivery.runs[0]?.run;
  if (!newest) return [];
  const runName = `${newest.definitionName} #${newest.id}`;
  const failing = delivery.envs.find((e) => e.state === "failing");
  const pipeline: DeliveryRow = {
    id: "pipeline",
    label: tx("Pipeline"),
    mark: MARKS[runState(newest)],
    text: failing ? tx`${runName} · ${failing.label} failing` : runName,
    tip: delivery.runs.length > 1 ? tx`${delivery.runs.length} runs on main come from this change` : undefined,
    run: () => void showRun(newest.id),
  };
  const reached = delivery.envs.filter((e) => e.state !== "notYet");
  const furthest = reached.at(-1);
  const said = delivery.envs.map((e) => {
    const at = msOf(e.at);
    const label = e.label.toLowerCase();
    if (e.state === "notYet") return tx`${label} not yet`;
    if (e.state === "waits") return tx`${label} waits`;
    if (e.state === "deploying") return tx`${label} deploying`;
    return at === null ? label : `${label} ${clockOrDay(at)}`;
  });
  const deployed: DeliveryRow = {
    id: "deployed",
    label: tx("Deployed"),
    mark: reached.length ? MARKS[worst(reached.map((e) => e.state))] : "none",
    text: said.join(" · "),
    run: () => {
      if (furthest) pickEnv(furthest.name);
      void openAzure({ tab: "environments" });
    },
  };
  const gates = delivery.envs.flatMap((e) => e.gates.map((g) => ({ env: e, gate: g })));
  const first = gates[0];
  const gate: DeliveryRow = first
    ? {
        id: "gates",
        label: tx("Gates"),
        mark: "you",
        text:
          gates.length === 1
            ? tx`1 waiting: ${first.gate.stageName ?? first.env.label}`
            : tx`${gates.length} waiting: ${first.gate.stageName ?? first.env.label} and more`,
        run: () => void (first.gate.runId === null ? openAzure({ tab: "pipelines" }) : showRun(first.gate.runId)),
      }
    : { id: "gates", label: tx("Gates"), mark: "none", text: tx("None waiting") };
  return [pipeline, deployed, gate];
}

/** The rows of `card`'s merged change, read while the page shows. */
export function useDeliveryRows(card: Pick<TaskCard, "pullRequest" | "mirror">): DeliveryRow[] {
  const ready = useDeliveryReady();
  const read = useDelivery(ready ? mergedPullRequest(card) : null);
  return read?.delivery ? deliveryRows(read.delivery) : [];
}

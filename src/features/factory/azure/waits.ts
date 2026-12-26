/**
 * What Azure has waiting for the person, among the board's "needs you": approvals a pipeline waits
 * for, alerts that fire, and access that ends within a quarter of an hour. None of them blocks the
 * team, so each can be put off; Open goes to where it is taken care of, in the Azure view.
 */
import { tx as txNow, useI18n } from "@/platform/i18n";
import type { AdoApproval, AzAlerts, AzFiredAlert, AzPim, AzRole, AzStatus, AzureConfig } from "@/platform/ipc";
import { provideWaits, type Wait } from "../board/waits";
import { clock } from "../shared/format";
import { openAzure, showRun } from "./open";
import { envLabel, firing, useAzure, waitingApprovals } from "./store";
import { msOf } from "./timeline";

/** Access that ends within this is said. */
export const ENDS_SOON_MS = 15 * 60_000;
/** More alerts than this are said as one. */
const MOST_ALERTS = 3;

export interface AzureWaitsOf {
  config: AzureConfig | null | undefined;
  status: AzStatus | undefined;
  alerts: { value: AzAlerts | null };
  pim: { value: AzPim | null };
  approvals: { value: readonly AdoApproval[] | null };
}

type Tx = typeof txNow;

function waitOf(
  key: string,
  title: string,
  question: string,
  why: string | null,
  tip: string,
  run: () => void,
  tx: Tx,
): Wait {
  return {
    key,
    task: null,
    ref: null,
    title,
    question,
    why,
    blocking: false,
    decision: null,
    need: { key, kind: "question", text: question, sub: tx("Not blocking"), blocking: false, tip, popup: false, run },
  };
}

/** A short, stable name of a set of ids, so that putting off "4 alerts fire" lasts until another one fires. */
function hashOf(ids: readonly string[]): string {
  let h = 5381;
  for (const ch of [...ids].sort().join("\n")) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
}

/** The roles of `pim` that end within `ENDS_SOON_MS` of `now`, the soonest first. */
export function endingSoon(pim: AzPim | null | undefined, now: number): AzRole[] {
  return (pim?.active ?? [])
    .filter((r) => {
      const end = msOf(r.endAt);
      return end !== null && end > now && end - now <= ENDS_SOON_MS;
    })
    .sort((a, b) => (msOf(a.endAt) ?? 0) - (msOf(b.endAt) ?? 0));
}

function approvalWait(a: AdoApproval, tx: Tx): Wait {
  const pipeline = a.pipelineName ?? tx("A pipeline run");
  const stage = a.stageName;
  const question = stage ? tx`${pipeline} waits for approval to deploy ${stage}` : tx`${pipeline} waits for approval`;
  const { runId } = a;
  return waitOf(
    `azure:approval:${a.id}`,
    tx("Azure DevOps"),
    question,
    a.instructions,
    runId !== null ? tx("Opens the run in Pipelines, where you approve or reject it") : tx("Opens Pipelines"),
    () => void (runId !== null ? showRun(runId) : openAzure({ tab: "pipelines" })),
    tx,
  );
}

function alertWaits(alerts: readonly AzFiredAlert[], config: AzureConfig, tx: Tx): Wait[] {
  const open = () => void openAzure({ tab: "alerts" });
  const tip = tx("Opens Alerts in the Azure view");
  if (alerts.length > MOST_ALERTS) {
    const count = alerts.length;
    return [
      waitOf(
        `azure:alerts:${hashOf(alerts.map((a) => a.id))}`,
        tx("Azure"),
        tx`${count} alerts fire`,
        null,
        tip,
        open,
        tx,
      ),
    ];
  }
  return alerts.map((a) => {
    const env = a.environment ? config.environments.find((e) => e.name === a.environment) : undefined;
    const where = env ? envLabel(env) : a.environment;
    const name = a.name;
    return waitOf(
      `azure:alert:${a.id}`,
      tx("Azure"),
      where ? tx`${name} fires in ${where}` : tx`${name} fires`,
      a.description,
      tip,
      open,
      tx,
    );
  });
}

function accessWait(role: AzRole, tx: Tx): Wait {
  const end = clock(msOf(role.endAt) ?? 0);
  const name = role.roleName;
  const scope = role.scopeName;
  return waitOf(
    `azure:pim:${role.id}:${role.endAt ?? ""}`,
    tx("Azure"),
    tx`Your ${name} on ${scope} ends at ${end}`,
    tx("Extend it in Access if you still need it."),
    tx("Opens Access in the Azure view"),
    () => void openAzure({ tab: "access" }),
    tx,
  );
}

/** What Azure has waiting for the person at `now`; nothing until the project has a config and `az` is signed in. */
export function azureWaits(s: AzureWaitsOf, now: number, tx: Tx = txNow): Wait[] {
  if (!s.config || s.status?.kind !== "signedIn") return [];
  return [
    ...waitingApprovals(s.approvals.value).map((a) => approvalWait(a, tx)),
    ...alertWaits(firing(s.alerts.value), s.config, tx),
    ...endingSoon(s.pim.value, now).map((r) => accessWait(r, tx)),
  ];
}

const sayOf = (waits: readonly Wait[]) =>
  waits.map((w) => `${w.key}\u0000${w.question}\u0000${w.why ?? ""}`).join("\u0001");

/** Keeps the board's waits in step with Azure: as it is read, as the language changes, and as time passes for access. */
export function provideAzureWaits(): () => void {
  let said = "";
  const update = () => {
    const waits = azureWaits(useAzure.getState(), Date.now());
    const now = sayOf(waits);
    if (now === said) return;
    said = now;
    provideWaits("azure", waits);
  };
  update();
  const offAzure = useAzure.subscribe(update);
  const offLocale = useI18n.subscribe(update);
  const timer = setInterval(update, 60_000);
  return () => {
    offAzure();
    offLocale();
    clearInterval(timer);
    provideWaits("azure", []);
  };
}

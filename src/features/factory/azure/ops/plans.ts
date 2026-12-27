/**
 * The changes the operations pages make, as exact `az` commands: silencing alerts for a while
 * through an alert processing rule (and removing it), and creating a copy of an alert rule in
 * another environment. Pure: names, ids and times come in as arguments. Each goes through
 * `askFirst` (parts/Confirm) and runs in the terminal only after the person said yes.
 */
import { tx } from "@/platform/i18n";
import type { AzAlertRuleDetail, AzSilence } from "@/platform/ipc";
import { duration } from "../../shared/format";
import { commandLine, type AzPlan } from "../plans";

const plan = (args: string[], summary: string, undo?: string): AzPlan => ({
  program: "az",
  args,
  display: commandLine("az", args),
  summary,
  ...(undo !== undefined && { undo }),
});

const subscriptionArgs = (subscription?: string | null) => (subscription ? ["--subscription", subscription] : []);

/** `2026-12-26 10:58:00`, in UTC, as `az monitor alert-processing-rule` reads a time. */
export function scheduleTime(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(
    d.getUTCMinutes(),
  )}:${two(d.getUTCSeconds())}`;
}

/** A name Azure accepts for a processing rule: `silence-http-5xx-nonprod-202612261058`. */
export function silenceName(label: string, startMs: number): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  const stamp = scheduleTime(startMs)
    .replace(/[^0-9]/g, "")
    .slice(0, 12);
  return `silence-${slug || "alerts"}-${stamp}`;
}

export interface SilenceTarget {
  /** Where the alerts fire: the environment's resource groups. */
  scopes: string[];
  /** The alert rules to silence, by id; by name where an id is not known. */
  ruleIds: string[];
  ruleNames: string[];
  /** The resource group the processing rule is created in. */
  resourceGroup: string;
  subscription?: string | null;
  /** What is silenced, for the summary and the name: "HTTP 5xx in nonprod". */
  label: string;
  /** Written into the rule's description. */
  ticket?: string | null;
}

/** Silences the rules' alerts in the scopes from `startMs` for `minutes`: nobody is notified, the rules keep running. */
export function silence(target: SilenceTarget, startMs: number, minutes: number): AzPlan {
  if (!target.scopes.length) throw new Error("A silence needs a scope");
  if (!target.ruleIds.length && !target.ruleNames.length)
    throw new Error("A silence names the rules it silences; it never silences a whole scope");
  if (!(minutes > 0)) throw new Error("A silence lasts more than no time");
  const name = silenceName(target.label, startMs);
  const lasts = duration(minutes * 60_000);
  const filter = target.ruleIds.length
    ? ["--filter-alert-rule-id", "Equals", ...target.ruleIds]
    : ["--filter-alert-rule-name", "Equals", ...target.ruleNames];
  const description = [target.ticket, tx`Silenced from the IDE: ${target.label}`].filter(Boolean).join(" · ");
  const args = [
    "monitor",
    "alert-processing-rule",
    "create",
    "--name",
    name,
    "--resource-group",
    target.resourceGroup,
    "--rule-type",
    "RemoveAllActionGroups",
    "--scopes",
    ...target.scopes,
    ...filter,
    "--schedule-start-datetime",
    scheduleTime(startMs),
    "--schedule-end-datetime",
    scheduleTime(startMs + minutes * 60_000),
    "--schedule-time-zone",
    "UTC",
    "--description",
    description,
    ...subscriptionArgs(target.subscription),
  ];
  return plan(
    args,
    tx`Silence ${target.label} for ${lasts}`,
    commandLine("az", deleteArgs({ name, resourceGroup: target.resourceGroup, subscription: target.subscription })),
  );
}

const deleteArgs = (rule: { name: string; resourceGroup: string; subscription?: string | null }) => [
  "monitor",
  "alert-processing-rule",
  "delete",
  "--name",
  rule.name,
  "--resource-group",
  rule.resourceGroup,
  "--yes",
  ...subscriptionArgs(rule.subscription),
];

/** Removes a processing rule: the alerts it silenced notify again. */
export function unsilence(rule: Pick<AzSilence, "name" | "resourceGroup" | "subscription">): AzPlan {
  return plan(deleteArgs(rule), tx`Remove the silence ${rule.name}`);
}

export interface RuleCopy {
  name: string;
  subscription: string;
  resourceGroup: string;
  /** The new rule's scopes, in the other environment. */
  scopes: string[];
  /** The action groups it notifies; none leaves it silent until one is added. */
  actionGroups: string[];
  /** The environment's name, for the summary. */
  env: string;
}

/** The template with the copy's scopes and action groups, by the kind of rule. */
export function copyBody(detail: Pick<AzAlertRuleDetail, "kind" | "template">, copy: RuleCopy): string {
  if (!detail.template) throw new Error("This rule cannot be copied");
  const body = JSON.parse(detail.template) as { properties?: Record<string, unknown> } & Record<string, unknown>;
  const props: Record<string, unknown> = { ...(body.properties ?? {}) };
  switch (detail.kind) {
    case "log":
      props.scopes = copy.scopes;
      props.actions = { ...((props.actions as object | undefined) ?? {}), actionGroups: copy.actionGroups };
      break;
    case "metric":
      props.scopes = copy.scopes;
      props.actions = copy.actionGroups.map((actionGroupId) => ({ actionGroupId }));
      break;
    case "activity":
      props.scopes = copy.scopes;
      props.actions = { actionGroups: copy.actionGroups.map((actionGroupId) => ({ actionGroupId })) };
      break;
    case "smart":
      props.scope = copy.scopes;
      props.actionGroups = { ...((props.actionGroups as object | undefined) ?? {}), groupIds: copy.actionGroups };
      break;
    default:
      throw new Error(`Not a rule that can be copied: ${detail.kind}`);
  }
  return JSON.stringify({ ...body, properties: props });
}

/** Creates `copy.name` in another environment, like `detail`. */
export function copyRule(
  detail: Pick<AzAlertRuleDetail, "kind" | "template" | "name" | "resourceType" | "apiVersion">,
  copy: RuleCopy,
): AzPlan {
  const path = `/subscriptions/${copy.subscription}/resourceGroups/${copy.resourceGroup}/providers/${detail.resourceType}/${copy.name}`;
  const url = `https://management.azure.com${path}?api-version=${detail.apiVersion}`;
  const args = ["rest", "--method", "put", "--url", url, "--body", copyBody(detail, copy)];
  const undo = commandLine("az", ["rest", "--method", "delete", "--url", url]);
  const original = detail.name;
  return plan(args, tx`Create the alert rule ${copy.name} in ${copy.env}, like ${original}`, undo);
}

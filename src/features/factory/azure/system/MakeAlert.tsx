/**
 * "Make an alert…": an alert rule for a role of the map, from its 5xx share, its p95 or its average
 * response time, with a threshold a little above what it does now. The dialog builds the exact
 * `az monitor` command; Show the Command hands it to the asks-first dialog, which runs it.
 */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AzEnvOverview } from "@/platform/ipc";
import { Dialog, Input, Select } from "@/ui";
import { alertPlan, scopeParts, suggestedThreshold, type AlertMeasure } from "../band/plans";
import { askFirst } from "../parts/Confirm";
import { envLabel } from "../store";
import styles from "./system.module.css";

export interface AlertRole {
  /** `cloud_RoleName`. */
  role: string;
  label: string;
  /** Its last hour: share of failed requests (0–1) and p95 in ms. */
  share: number;
  p95: number;
}

/** The roles of an environment an alert can watch: its apps, with their last hour. */
export function alertRoles(env: AzEnvOverview): AlertRole[] {
  return env.apps.map((a) => {
    const hour = env.health?.byRole.find((h) => h.role.toLowerCase() === a.name.toLowerCase());
    return {
      role: a.name,
      label: a.role || a.name,
      share: hour && hour.requests > 0 ? hour.failed / hour.requests : 0,
      p95: hour?.p95Ms ?? 0,
    };
  });
}

const MEASURES: readonly { value: AlertMeasure; label: string }[] = [
  { value: "failureShare", label: "5xx share (log alert)" },
  { value: "p95", label: "p95 response time (log alert)" },
  { value: "averageDuration", label: "Average response time (metric alert)" },
];

const WINDOWS = ["5", "15", "30", "60"] as const;
const SEVERITIES = ["0", "1", "2", "3", "4"] as const;

interface MakeAlertProps {
  env: AzEnvOverview;
  /** The role to start from. */
  role?: string | null;
  onClose: () => void;
}

export function MakeAlert({ env, role, onClose }: MakeAlertProps) {
  const tx = useTx();
  const roles = alertRoles(env);
  const insights = env.resources.find((r) => r.kind === "appInsights");
  const [picked, setPicked] = useState(role && roles.some((r) => r.role === role) ? role : (roles[0]?.role ?? null));
  const [measure, setMeasure] = useState<AlertMeasure>("failureShare");
  const now = roles.find((r) => r.role === picked);
  const [threshold, setThreshold] = useState<string | null>(null);
  const [windowMinutes, setWindow] = useState<(typeof WINDOWS)[number]>("15");
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>("2");
  const shown = threshold ?? String(suggestedThreshold(measure, now ?? { share: 0, p95: 0 }));
  const value = Number(shown);
  const label = envLabel(env);
  const problem = !insights
    ? tx`${label} has no Application Insights to watch.`
    : !now
      ? tx("Pick a role.")
      : !(value > 0)
        ? tx("The threshold must be a number above 0.")
        : null;
  const show = () => {
    if (problem || !insights || !now) return;
    const { subscription, resourceGroup } = scopeParts(insights.id);
    try {
      const plan = alertPlan(
        {
          scope: insights.id,
          resourceGroup: resourceGroup ?? insights.resourceGroup,
          location: insights.location,
          subscription,
          role: now.role,
          roleLabel: now.label,
          env: env.name,
        },
        { measure, threshold: value, windowMinutes: Number(windowMinutes), severity: Number(severity) },
      );
      onClose();
      void askFirst(plan, { prod: env.prod });
    } catch {
      // The checks above keep the builder from refusing.
    }
  };
  return (
    <Dialog
      open
      title={tx`Make an alert in ${label}`}
      width={520}
      onClose={onClose}
      primaryEnter
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: "Show the Command", role: "default", disabled: !!problem, title: problem ?? undefined, onClick: show },
      ]}
    >
      <div className={styles.form}>
        <span>{tx("Role")}</span>
        <Select
          aria-label={tx("Role")}
          value={picked}
          options={roles.map((r) => ({
            value: r.role,
            label: r.label,
            detail: r.role,
            verbatim: true,
            verbatimDetail: true,
          }))}
          onChange={(v) => {
            setPicked(v);
            setThreshold(null);
          }}
        />
        <span>{tx("Watch")}</span>
        <Select
          aria-label={tx("Watch")}
          value={measure}
          options={MEASURES}
          onChange={(v) => {
            setMeasure(v);
            setThreshold(null);
          }}
        />
        <span>{tx("Fires above")}</span>
        <span className={styles.unit}>
          <Input
            className={styles.number}
            type="number"
            min={0}
            value={shown}
            aria-label={tx("Threshold")}
            onChange={(e) => setThreshold(e.target.value)}
          />
          <span>{measure === "failureShare" ? "%" : "ms"}</span>
        </span>
        <span>{tx("Over")}</span>
        <Select
          aria-label={tx("Window")}
          value={windowMinutes}
          options={WINDOWS.map((w) => ({ value: w, label: tx`${w} min` }))}
          onChange={setWindow}
        />
        <span>{tx("Severity")}</span>
        <Select
          aria-label={tx("Severity")}
          value={severity}
          options={SEVERITIES.map((s) => ({ value: s, label: "Sev" + String(s), verbatim: true }))}
          onChange={setSeverity}
        />
        <p className={styles.formNote}>
          {problem ??
            tx(
              "It asks first and shows the exact az monitor command; the rule is made in the Application Insights' resource group.",
            )}
        </p>
      </div>
    </Dialog>
  );
}

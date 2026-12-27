/**
 * The environments in the order changes reach them, as one group of toggles. The further along, the
 * more contrast its chip has: prod stands out the most, because it asks for the most care.
 */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { AzEnvOverview } from "@/platform/ipc";
import { tooltipAttrs } from "@/ui";
import { envLabel } from "../store";
import { appState, countsLine, envState, Mark, azStateWord, type AzState } from "./Mark";
import styles from "./parts.module.css";

/** `local`: the person's own machine, before the first environment. */
export type EnvTone = "local" | "first" | "middle" | "prod";

export const envTone = (index: number, prod: boolean): EnvTone => (prod ? "prod" : index === 0 ? "first" : "middle");

/** An environment's name as a chip of its tone. */
export function EnvChip({ label, tone, className }: { label: string; tone: EnvTone; className?: string }) {
  return <span className={clsx(styles.envChip, styles[`env-${tone}`], className)}>{label}</span>;
}

export interface EnvChoice {
  name: string;
  label: string;
  prod: boolean;
  state?: AzState;
  /** "9 of 9 healthy". */
  summary?: string;
}

/** An environment of the overview as the switch shows it. */
export function envChoice(env: AzEnvOverview): EnvChoice {
  return {
    name: env.name,
    label: envLabel(env),
    prod: env.prod,
    state: envState(env),
    summary: env.apps.length ? countsLine(env.apps.map(appState)) : undefined,
  };
}

interface EnvSwitchProps {
  envs: readonly EnvChoice[];
  value: string | null;
  onChange: (env: string) => void;
  /** Chips and marks only, for a narrow row. */
  compact?: boolean;
  className?: string;
}

export function EnvSwitch({ envs, value, onChange, compact, className }: EnvSwitchProps) {
  const tx = useTx();
  return (
    <div role="group" aria-label={tx("Environment")} className={clsx(styles.envSwitch, className)}>
      {envs.map((env, i) => {
        const word = env.state ? azStateWord(env.state) : null;
        const name = word
          ? env.summary
            ? tx`${env.label}: ${word}, ${env.summary}`
            : tx`${env.label}: ${word}`
          : env.label;
        return (
          <button
            key={env.name}
            type="button"
            className={styles.envButton}
            aria-pressed={env.name === value}
            aria-label={name}
            onClick={() => onChange(env.name)}
            data-tooltip-focus=""
            {...(compact ? tooltipAttrs(name, undefined, true) : {})}
          >
            <EnvChip label={env.label} tone={envTone(i, env.prod)} />
            {env.state && <Mark state={env.state} iconOnly tip={null} />}
            {!compact && env.summary && <span className={styles.envSummary}>{env.summary}</span>}
          </button>
        );
      })}
    </div>
  );
}

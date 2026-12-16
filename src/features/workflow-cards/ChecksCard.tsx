import { useTx } from "@/platform/i18n";
import { Icon, Spinner } from "@/ui";
import { ChatCardFrame } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { readChecks, type Check, type CheckStatus } from "./data";
import { TargetLink } from "./links";
import styles from "./WorkflowCards.module.css";

const STATUS_TITLES: Record<CheckStatus, string> = {
  pending: "Not run yet",
  running: "Running",
  passed: "Passed",
  failed: "Failed",
  skipped: "Skipped",
};

const STATUS_ICONS: Record<Exclude<CheckStatus, "running">, string> = {
  pending: "test-pending",
  passed: "test-passed",
  failed: "test-failed",
  skipped: "test-ignored",
};

function CheckRow({ check, cwd }: { check: Check; cwd: string }) {
  const t = useTx();
  const status = t(STATUS_TITLES[check.status]);
  return (
    <li className={clsx(styles.check, check.status === "failed" && styles.checkFailed)} title={status}>
      {check.status === "running" ? (
        <Spinner size={12} label={t("Running")} />
      ) : (
        <Icon name={STATUS_ICONS[check.status]} size={12} />
      )}
      <span className={styles.checkLabel}>{check.label}</span>
      {check.status !== "running" && <span className={styles.srOnly}>{status}</span>}
      {check.detail && <span className={styles.caption}>{check.detail}</span>}
      {check.output && (
        <TargetLink cwd={cwd} target={check.output} label={t`Open the output of ${check.label} (${status})`}>
          {t("Output")}
        </TargetLink>
      )}
    </li>
  );
}

/** The stage's checks (build, unit tests, lint…) in one line; a failure opens it. */
export function ChecksCard(props: ChatCardProps) {
  const t = useTx();
  const checks = readChecks(props.card.data)?.checks;
  if (!checks) return props.fallback;
  const count = checks.length;
  const only = count === 1 ? checks[0]! : null;
  const failed = checks.filter((c) => c.status === "failed").length;
  const passed = checks.filter((c) => c.status === "passed").length;
  const running = checks.find((c) => c.status === "running");
  const [first, second] = checks.map((c) => c.label);
  const result = failed
    ? only
      ? t`${only.label} failed`
      : t`${failed} of ${count} checks failed`
    : running
      ? t`Running ${running.label}`
      : passed === count
        ? only
          ? t`${only.label} passed`
          : count === 2
            ? t`${first} and ${second} passed`
            : t`${count} checks passed`
        : t`${passed} of ${count} checks passed`;
  return (
    <ChatCardFrame
      props={props}
      title={props.card.title ?? result}
      progress={props.card.title ? result : running ? t`${passed} of ${count}` : only?.detail}
      tone={failed ? "bad" : running ? "running" : passed > 0 ? "good" : "none"}
      defaultOpen={failed > 0}
    >
      <ul className={styles.items} aria-label={props.card.title ?? t("Checks")}>
        {checks.map((c) => (
          <CheckRow key={c.id} check={c} cwd={props.cwd} />
        ))}
      </ul>
    </ChatCardFrame>
  );
}

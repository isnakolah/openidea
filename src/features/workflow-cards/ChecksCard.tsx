import { useTx } from "@/platform/i18n";
import { Icon, Spinner } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { CardFrame } from "./CardFrame";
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

function StatusMark({ status }: { status: CheckStatus }) {
  const t = useTx();
  if (status === "running") return <Spinner size={12} label={t("Running")} className={styles.spin} />;
  const icon =
    status === "passed"
      ? "test-passed"
      : status === "failed"
        ? "test-failed"
        : status === "skipped"
          ? "test-ignored"
          : "test-pending";
  return <Icon name={icon} size={12} />;
}

function CheckChip({ check, cwd }: { check: Check; cwd: string }) {
  const t = useTx();
  const status = t(STATUS_TITLES[check.status]);
  const text = (
    <>
      <StatusMark status={check.status} />
      <span className={styles.chipLabel}>{check.label}</span>
      {check.detail && <span className={styles.chipDetail}>{check.detail}</span>}
      {check.status !== "running" && <span className={styles.srOnly}>{status}</span>}
    </>
  );
  const className = clsx(styles.check, styles[`check_${check.status}`]);
  if (!check.output)
    return (
      <span className={className} title={status}>
        {text}
      </span>
    );
  return (
    <span className={className} title={status}>
      <TargetLink cwd={cwd} target={check.output} label={t`Open the output of ${check.label} (${status})`}>
        {text}
      </TargetLink>
    </span>
  );
}

/** The results of the stage's checks (build, unit tests, lint…), one chip each. */
export function ChecksCard(props: ChatCardProps) {
  const t = useTx();
  const data = readChecks(props.card.data);
  if (!data) return props.fallback;
  const chips = (
    <div className={styles.checks} role="list" aria-label={props.card.title ?? t("Checks")}>
      {data.checks.map((c) => (
        <span role="listitem" key={c.id}>
          <CheckChip check={c} cwd={props.cwd} />
        </span>
      ))}
    </div>
  );
  // Like the mockups: bare chips in the conversation, unless the agent titled them or gave buttons.
  if (!props.card.title && !props.card.actions?.length)
    return (
      <div className={styles.bareChecks} data-workflow-card="checks">
        {chips}
        <ChatCardUpdated updatedMs={props.card.updatedMs} />
      </div>
    );
  return (
    <CardFrame props={props} title={props.card.title ?? t("Checks")}>
      {chips}
    </CardFrame>
  );
}

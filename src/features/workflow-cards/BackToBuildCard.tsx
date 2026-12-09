import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import type { ChatCardProps } from "@/workbench/contributions";
import { CardFrame } from "./CardFrame";
import { Checklist } from "./Checklist";
import { readBackToBuild } from "./data";
import { PrLinkView, slot, TicketLink, withSlots } from "./links";
import styles from "./WorkflowCards.module.css";

const REVIEW_STEP = "review";
const REVIEW_STATUS = "Review";

/**
 * Review sent the work back to build: the round, and the round's checklist the agent updates
 * live. The branch, the PR and the ticket's status stay as they are.
 */
export function BackToBuildCard(props: ChatCardProps) {
  const t = useTx();
  const data = readBackToBuild(props.card.data);
  const status = useProjectWorkflow((s) => s.workflow?.jira?.transitions?.[REVIEW_STEP]) || REVIEW_STATUS;
  if (!data) return props.fallback;
  const ticketKey = data.ticketKey ?? props.ticketKey ?? undefined;
  const pr = slot("pr");
  const key = slot("key");
  const links = {
    pr: data.pr ? <PrLinkView pr={data.pr} /> : t("PR"),
    key: ticketKey ? <TicketLink ticketKey={ticketKey} /> : null,
  };
  const badge = <span className={styles.round}>{t`Round ${data.round}`}</span>;
  return (
    <CardFrame props={props} title={props.card.title ?? t("Back to Build")} badge={badge}>
      <p className={styles.text}>
        {withSlots(
          ticketKey ? t`Same branch, same ${pr}. ${key} stays in ${status} in Jira.` : t`Same branch, same ${pr}.`,
          links,
        )}
      </p>
      {data.checklist.length > 0 && <Checklist cwd={props.cwd} items={data.checklist} />}
    </CardFrame>
  );
}

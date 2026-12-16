import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { ChatCardFrame } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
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
  const count = data.checklist.length;
  const done = data.checklist.filter((i) => i.status === "done").length;
  return (
    <ChatCardFrame
      props={props}
      title={props.card.title ?? t`Back to build, round ${data.round}`}
      progress={count > 0 ? t`${done} of ${count} done` : undefined}
      tone={count > 0 && done === count ? "good" : "none"}
      icon={count > 0 && done === count ? undefined : "undo"}
    >
      <p className={styles.note}>
        {withSlots(
          ticketKey ? t`Same branch, same ${pr}. ${key} stays in ${status} in Jira.` : t`Same branch, same ${pr}.`,
          links,
        )}
      </p>
      {count > 0 && <Checklist cwd={props.cwd} items={data.checklist} />}
    </ChatCardFrame>
  );
}

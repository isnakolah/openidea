import { getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { ChatCardFrame } from "@/workbench/ChatCard";
import { TICKET_TRANSITION_ACTION, type ChatCardProps } from "@/workbench/contributions";
import { CONFIRM_ACTION, mergedStatus, NOT_NOW_ACTION } from "./asks";
import { Checklist } from "./Checklist";
import { readCompleted } from "./data";
import { PrLinkView, slot, withSlots } from "./links";
import styles from "./WorkflowCards.module.css";

/** What the card's buttons pass to their actions: the ticket to move on. */
export interface CompletedChoice {
  ticketKey: string;
}

/**
 * The pull request is completed: asks before moving the ticket on (to Testing), and lists what to
 * check after the next deploy, which the agent ticks off.
 */
export function CompletedCard(props: ChatCardProps) {
  const t = useTx();
  const data = readCompleted(props.card.data);
  const status = useProjectWorkflow(mergedStatus);
  if (!data) return props.fallback;
  const key = data.ticketKey ?? props.ticketKey ?? undefined;
  const asking = props.card.state === "active" && !!key;
  const docked = props.surface === "dock";
  // Said plainly, so the agent doesn't take the click for a change in Jira when none was made.
  const note = getAction(TICKET_TRANSITION_ACTION)
    ? `move ${key} to ${status}`
    : `move ${key} to ${status} (the IDE has no Jira transition yet, so nothing changed in Jira)`;
  const done = data.checklist.filter((i) => i.status === "done").length;
  const count = data.checklist.length;
  const pr = slot("pr");
  return (
    <ChatCardFrame
      props={props}
      title={props.card.title ?? (data.pr ? t`Pull request ${data.pr.id} completed` : t("Pull request completed"))}
      ask={asking ? t`Move ${key} to ${status}?` : undefined}
      figure={count > 0 ? t`${done} of ${count} done` : undefined}
      tone="good"
      buttons={
        asking
          ? [
              {
                id: CONFIRM_ACTION,
                label: t`Move to ${status}`,
                kind: "main",
                run: () =>
                  props.runAction(CONFIRM_ACTION, {
                    name: `Move to ${status}`,
                    note,
                    value: { ticketKey: key } satisfies CompletedChoice,
                  }),
              },
              {
                id: NOT_NOW_ACTION,
                label: t("Not now"),
                kind: "no",
                run: () =>
                  props.runAction(NOT_NOW_ACTION, {
                    name: "Not now",
                    note: `leave ${key} where it is`,
                  }),
              },
            ]
          : []
      }
    >
      {data.pr && (
        <p className={styles.note}>
          {withSlots(data.target ? t`${pr} was completed into ${data.target}.` : t`${pr} was completed.`, {
            pr: <PrLinkView pr={data.pr} />,
          })}
        </p>
      )}
      {!docked && count > 0 && (
        <Checklist cwd={props.cwd} title={data.checklistTitle ?? t("After the next deploy")} items={data.checklist} />
      )}
    </ChatCardFrame>
  );
}

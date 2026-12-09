import { getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, Checkbox } from "@/ui";
import { TICKET_TRANSITION_ACTION, type ChatCardProps } from "@/workbench/contributions";
import { useState } from "react";
import { CardFrame } from "./CardFrame";
import { Checklist } from "./Checklist";
import { useCompletedChoice, type CompletedChoice } from "./choices";
import { readCompleted } from "./data";
import { PrLinkView, slot, TicketLink, withSlots } from "./links";
import styles from "./WorkflowCards.module.css";

/** The actions of the completed card's own buttons: `workflow.card.completed.<id>`. */
export const CONFIRM_ACTION = "confirm";
export const NOT_NOW_ACTION = "notNow";

/** The `[jira] transitions` step a merged PR moves its ticket by, and its status when the file has none. */
export const MERGED_STEP = "merged";
const MERGED_STATUS = "Testing";

/**
 * The PR is completed: asks before moving the ticket on (to Testing), then lists what to check
 * after the next deploy, which the agent ticks off.
 */
export function CompletedCard(props: ChatCardProps) {
  const t = useTx();
  const data = readCompleted(props.card.data);
  const status = useProjectWorkflow((s) => s.workflow?.jira?.transitions?.[MERGED_STEP]) || MERGED_STATUS;
  const answered = useCompletedChoice(props.task, props.card.id);
  const [move, setMove] = useState(true);
  if (!data) return props.fallback;
  const ticketKey = data.ticketKey ?? props.ticketKey ?? undefined;
  const asking = props.card.state === "active" && !!ticketKey && !answered;
  const pr = slot("pr");
  const key = slot("key");
  const links = {
    pr: data.pr ? <PrLinkView pr={data.pr} /> : null,
    key: ticketKey ? <TicketLink ticketKey={ticketKey} /> : null,
  };
  const answer = (action: string, moveTicket: boolean) => {
    const value: CompletedChoice = { moveTicket, ticketKey };
    const name = action === CONFIRM_ACTION ? "Confirm" : "Not now";
    if (!moveTicket) {
      props.runAction(action, { name, note: `leave ${ticketKey} where it is`, value });
      return;
    }
    // Said plainly, so the agent doesn't take the click for a change in Jira when none was made.
    const note = getAction(TICKET_TRANSITION_ACTION)
      ? `move ${ticketKey} to ${status}`
      : `move ${ticketKey} to ${status} (the IDE has no Jira transition yet, so nothing changed in Jira)`;
    props.runAction(action, { name, note, value });
  };
  const buttons = asking && (
    <>
      <Button size="small" onClick={() => answer(NOT_NOW_ACTION, false)}>
        {t("Not now")}
      </Button>
      <Button size="small" variant="primary" onClick={() => answer(CONFIRM_ACTION, move)}>
        {t("Confirm")}
      </Button>
    </>
  );
  return (
    <CardFrame props={props} title={props.card.title ?? t("PR completed")} buttons={buttons}>
      {data.pr && (
        <p className={styles.text}>
          {withSlots(data.target ? t`${pr} was completed into ${data.target}.` : t`${pr} was completed.`, links)}
        </p>
      )}
      {asking && (
        <Checkbox
          checked={move}
          onChange={setMove}
          label={<span>{withSlots(t`Move ${key} to ${status}`, links)}</span>}
        />
      )}
      {answered && ticketKey && (
        <p className={styles.text}>
          {withSlots(
            answered.moveTicket ? t`You chose to move ${key} to ${status}.` : t`${key} stays where it is for now.`,
            links,
          )}
        </p>
      )}
      {data.checklist.length > 0 && (
        <Checklist
          cwd={props.cwd}
          title={data.checklistTitle ?? t("After the next deploy")}
          caption={t("the agent ticks these")}
          items={data.checklist}
        />
      )}
    </CardFrame>
  );
}

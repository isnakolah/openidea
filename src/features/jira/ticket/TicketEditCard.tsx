/**
 * The `ticketEdit` card: the agent edited the ticket tab's local copy of a ticket. It asks whether
 * to update Jira, which shows the change once more before anything is sent; Show diff and Undo
 * edit run the tab's own (`workflow.card.ticketEdit.<id>`).
 */
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { ChatCardFrame, type ChatCardButton } from "@/workbench/ChatCard";
import { chatCardActionId, type ChatCardActionArgs, type ChatCardProps } from "@/workbench/contributions";
import { SHOW_DIFF_ACTION, UNDO_ACTION, UPDATE_ACTION } from "./asks";
import { OPEN_TICKET_ACTION } from "./ticketData";
import { ticketEditData } from "./ticketEdit";
import styles from "./TicketCard.module.css";

export function TicketEditCard(props: ChatCardProps) {
  const t = useTx();
  const { task, card, cwd, runAction } = props;
  const data = ticketEditData(card.data);
  if (!data) return props.fallback;
  const { key } = data;
  const active = card.state === "active";
  const showDiff = () => {
    const args: ChatCardActionArgs = {
      task,
      card,
      action: SHOW_DIFF_ACTION,
      cwd,
    };
    void executeAction(chatCardActionId("ticketEdit", SHOW_DIFF_ACTION), args);
  };
  const buttons: ChatCardButton[] = active
    ? [
        {
          id: UPDATE_ACTION,
          label: t("Update in Jira"),
          kind: "main",
          run: () =>
            runAction(UPDATE_ACTION, {
              name: "Update in Jira",
              note: `${key} is updated in Jira`,
            }),
        },
        {
          id: SHOW_DIFF_ACTION,
          label: t("Show diff"),
          kind: "link",
          run: showDiff,
        },
        ...(props.dismiss
          ? [
              {
                id: "dismiss",
                label: t("Not now"),
                kind: "no" as const,
                run: props.dismiss,
              },
            ]
          : []),
        {
          id: UNDO_ACTION,
          label: t("Undo edit"),
          kind: "no",
          run: () =>
            runAction(UNDO_ACTION, {
              name: "Undo edit",
              note: `the edit to ${key} is undone`,
            }),
        },
      ]
    : [
        {
          id: "open",
          label: t("Open ticket"),
          kind: "link",
          run: () => void executeAction(OPEN_TICKET_ACTION, { key }),
        },
      ];
  return (
    <ChatCardFrame
      props={props}
      title={card.title ?? t`Edited ${key}`}
      ask={active ? t`Update ${key} in Jira?` : undefined}
      figure={data.fields.join(", ")}
      icon="edit"
      own={[UPDATE_ACTION, UNDO_ACTION, SHOW_DIFF_ACTION]}
      buttons={buttons}
    >
      <p className={styles.text}>
        {data.summary ?? t`Claude edited your local copy of ${key}. Jira still has the old text.`}
      </p>
    </ChatCardFrame>
  );
}

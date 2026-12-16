/** What the Jira cards ask the user, for the queue above the message box. */
import { tx } from "@/platform/i18n";
import type { ChatCardAsks } from "@/workbench/contributions";
import { ticketView } from "./ticketData";
import { ticketEditData } from "./ticketEdit";

export const START_ACTION = "start";
export const UPDATE_ACTION = "update";
export const UNDO_ACTION = "undo";
export const SHOW_DIFF_ACTION = "showDiff";

export const ticketAsks: ChatCardAsks = (card) => {
  const ticket = card.state === "active" ? ticketView(card) : null;
  return (
    ticket && {
      title: tx`How do you want to work on ${ticket.key}?`,
      parts: [ticket.key],
    }
  );
};

export const ticketEditAsks: ChatCardAsks = (card) => {
  const data = card.state === "active" ? ticketEditData(card.data) : null;
  return (
    data && {
      title: tx`Update ${data.key} in Jira?`,
      parts: [`${data.key}\n${data.summary ?? ""}\n${data.fields.join()}`],
    }
  );
};

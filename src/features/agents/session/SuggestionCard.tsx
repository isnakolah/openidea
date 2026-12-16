/**
 * The agent's `suggestion` card: an offer it makes about the session, always asking first. "Group
 * it under CRT-636 as Research?" groups and tags the session; "Move this chat to its own
 * worktree?" moves it onto a worktree of its own. The buttons run `workflow.card.suggestion.<action>`.
 */
import { tx, useTx } from "@/platform/i18n";
import { ChatCardFrame, type ChatCardButton } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import { Markdown } from "../Markdown";
import { suggestionData, suggestionTitle, suggestedTag } from "../requests/cardAsks";
import { TAG_LABEL, ticketKeyOf } from "../sessions/workflowModel";

/** The buttons of a suggestion card without its own, from what it suggests. */
function suggestionButtons({ card, runAction }: Pick<ChatCardProps, "card" | "runAction">): ChatCardButton[] {
  const data = suggestionData(card);
  if (card.actions?.length || !ticketKeyOf(typeof data.ticketKey === "string" ? data.ticketKey : null)) return [];
  const tag = suggestedTag(card);
  const name = tag ? `Group as ${TAG_LABEL[tag]}` : "Move to worktree";
  return [
    {
      id: tag ? "group" : "moveToWorktree",
      label: tag ? tx`Group as ${tx(TAG_LABEL[tag])}` : tx("Move to worktree"),
      kind: "main",
      run: () => runAction(tag ? "group" : "moveToWorktree", { name }),
    },
    { id: "dismiss", label: tx("Not now"), kind: "no", run: () => runAction("dismiss", { name: "Not now" }) },
  ];
}

export function SuggestionCard(props: ChatCardProps) {
  const t = useTx();
  const { card, cwd } = props;
  const { text } = suggestionData(card);
  if (typeof text !== "string" && !card.title) return props.fallback;
  return (
    <ChatCardFrame
      props={props}
      title={card.title ?? t("Suggestion")}
      ask={suggestionTitle(card)}
      buttons={card.state === "active" ? suggestionButtons(props) : []}
    >
      {typeof text === "string" && text ? <Markdown text={text} cwd={cwd} /> : null}
    </ChatCardFrame>
  );
}

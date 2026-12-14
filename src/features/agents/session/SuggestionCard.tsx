/**
 * The agent's `suggestion` card: a one-click offer it makes about the session, always asking
 * first. "This chat runs on feature/CRT-636-… and mentions CRT-636. Group it there as
 * Research?" groups and tags the session; "Move to a worktree for CRT-636?" moves it onto a
 * worktree of its own. The buttons run `workflow.card.suggestion.<action>`.
 */
import { useState } from "react";
import type { SessionTag, WorkflowCard } from "@/bindings";
import { tx, useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import { Markdown } from "../Markdown";
import { useAgents } from "../store";
import { isWorktreeSuggestion } from "../sessions/workflowActions";
import { SESSION_TAGS, TAG_LABEL, ticketKeyOf } from "../sessions/workflowModel";
import styles from "./WorkflowCard.module.css";

interface Choice {
  id: string;
  label: string;
  /** What the agent is told the user chose, in English; the label when left out. */
  name?: string;
  primary?: boolean;
}

type SuggestionData = { text?: unknown; ticketKey?: unknown; tag?: unknown };

const dataOf = (card: WorkflowCard): SuggestionData =>
  typeof card.data === "object" && card.data !== null ? (card.data as SuggestionData) : {};

/** The buttons a suggestion card without its own shows, from what it suggests. */
export function defaultChoices(card: WorkflowCard): Choice[] {
  const data = dataOf(card);
  const key = ticketKeyOf(typeof data.ticketKey === "string" ? data.ticketKey : null);
  if (!key) return [];
  const tag = SESSION_TAGS.find((t) => t === data.tag) as SessionTag | undefined;
  if (tag)
    return [
      { id: "dismiss", label: tx("Dismiss"), name: "Dismiss" },
      {
        id: "group",
        label: tx`Group as ${tx(TAG_LABEL[tag])}`,
        name: `Group as ${TAG_LABEL[tag]}`,
        primary: true,
      },
    ];
  return [
    { id: "dismiss", label: tx("Not Now"), name: "Not Now" },
    {
      id: "moveToWorktree",
      label: tx("Move to Worktree"),
      name: "Move to Worktree",
      primary: true,
    },
  ];
}

export function SuggestionCard({ task, cwd, card, runAction, fallback }: ChatCardProps) {
  const t = useTx();
  const data = dataOf(card);
  const asked = useAgents((s) => s.tasks.get(task)?.workflow?.worktreeSuggested ?? false);
  const [chosen, setChosen] = useState<string | null>(null);
  const own = card.actions?.length ? card.actions : null;
  const choices: Choice[] = own ?? defaultChoices(card);
  // "Move to a worktree?" is asked once: an answer from an earlier card stands.
  const answered = chosen !== null || (asked && isWorktreeSuggestion(data as Record<string, unknown>));
  const text = typeof data.text === "string" ? data.text : (card.title ?? "");
  const choose = (choice: Choice) => {
    setChosen(choice.label);
    if (own) runAction(choice.id);
    else runAction(choice.id, { name: choice.name ?? choice.label });
  };
  if (!text) return fallback;
  return (
    <div className={clsx(styles.card, card.state === "dismissed" && styles.dismissed)} data-workflow-card="suggestion">
      <div className={styles.head}>
        <span className={styles.title}>{card.title ?? t("Suggestion")}</span>
        <ChatCardUpdated updatedMs={card.updatedMs} />
      </div>
      <div className={styles.suggestionText}>
        <Markdown text={text} cwd={cwd} />
      </div>
      {card.state === "active" && !answered && choices.length > 0 && (
        <div className={styles.actions}>
          {choices.map((c) => (
            <Button key={c.id} size="small" variant={c.primary ? "primary" : "secondary"} onClick={() => choose(c)}>
              {c.label}
            </Button>
          ))}
        </div>
      )}
      {chosen && <span className={styles.state}>{t`Chose ${chosen}`}</span>}
    </div>
  );
}

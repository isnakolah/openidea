/**
 * The agent's `suggestion` card: a one-click offer it makes about the session, always asking
 * first. "This chat runs on feature/CRT-636-… and mentions CRT-636. Group it there as
 * Research?" groups and tags the session; "Move to a worktree for CRT-636?" moves it onto a
 * worktree of its own. The buttons run `workflow.card.suggestion.<action>`.
 */
import { useState } from "react";
import type { SessionTag, WorkflowCard } from "@/bindings";
import { executeAction, getAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { Button } from "@/ui";
import {
  chatCardActionId,
  notifications,
  type ChatCardActionArgs,
  type ChatCardProps,
} from "@/workbench/contributions";
import clsx from "clsx";
import { Markdown } from "../Markdown";
import { useAgents } from "../store";
import { isWorktreeSuggestion } from "../sessions/workflowActions";
import { SESSION_TAGS, TAG_LABEL, ticketKeyOf } from "../sessions/workflowModel";
import { cardActionMessage } from "./WorkflowCardEntry";
import styles from "./WorkflowCard.module.css";

interface Choice {
  id: string;
  label: string;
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
      { id: "dismiss", label: tx("Dismiss") },
      { id: "group", label: tx`Group as ${tx(TAG_LABEL[tag])}`, primary: true },
    ];
  return [
    { id: "dismiss", label: tx("Not Now") },
    { id: "moveToWorktree", label: tx("Move to Worktree"), primary: true },
  ];
}

/** A default button: its IDE action, then the agent hears which one the user chose, as for the card's own. */
async function runChoice(task: string, card: WorkflowCard, choice: Choice): Promise<void> {
  try {
    const id = chatCardActionId(card.kind, choice.id);
    if (getAction(id)) await executeAction(id, { task, card, action: choice.id } satisfies ChatCardActionArgs);
    await call(
      commands.agentPrompt(task, { text: cardActionMessage(card, choice.label), files: [], images: [] }, false),
    );
  } catch (e) {
    notifications().notify({
      level: "error",
      title: tx("Couldn't run the card's action"),
      body: e instanceof Error ? e.message : String(e),
    });
  }
}

export function SuggestionCard({ task, cwd, card, runAction }: ChatCardProps) {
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
    else void runChoice(task, card, choice);
  };
  return (
    <div className={clsx(styles.card, card.state === "dismissed" && styles.dismissed)} data-workflow-card="suggestion">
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

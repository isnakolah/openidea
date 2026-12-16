/** What the agents feature's own cards ask the user, for the queue above the message box. */
import type { CardCommand, SessionTag, WorkflowCard } from "@/bindings";
import { tx } from "@/platform/i18n";
import type { ChatCardAsks } from "@/workbench/contributions";
import { isWorktreeSuggestion } from "../sessions/workflowActions";
import { SESSION_TAGS, ticketKeyOf } from "../sessions/workflowModel";
import { useAgents } from "../store";

const dataOf = (card: WorkflowCard): Record<string, unknown> =>
  typeof card.data === "object" && card.data !== null ? (card.data as Record<string, unknown>) : {};

export const suggestionData = dataOf;

export const suggestedTag = (card: WorkflowCard): SessionTag | undefined =>
  SESSION_TAGS.find((t) => t === dataOf(card).tag);

export function suggestionTitle(card: WorkflowCard): string {
  if (card.title) return card.title;
  const { ticketKey } = dataOf(card);
  const key = ticketKeyOf(typeof ticketKey === "string" ? ticketKey : null);
  if (!key) return tx("Suggestion");
  return suggestedTag(card) ? tx`Group this chat under ${key}?` : tx("Move this chat to its own worktree?");
}

export const suggestionAsks: ChatCardAsks = (card, { task }) => {
  const data = dataOf(card);
  if (card.state !== "active" || card.actions?.length) return null;
  if (!ticketKeyOf(typeof data.ticketKey === "string" ? data.ticketKey : null)) return null;
  // "Move to a worktree?" is asked once: an answer to an earlier card stands.
  if (isWorktreeSuggestion(data) && useAgents.getState().tasks.get(task)?.workflow?.worktreeSuggested) return null;
  return {
    title: suggestionTitle(card),
    parts: [`${String(data.tag ?? "")}\n${String(data.ticketKey)}`],
  };
};

/** The card's commands; those that aren't text are left out. */
export function cardCommands(card: WorkflowCard): CardCommand[] {
  const { commands } = dataOf(card);
  if (!Array.isArray(commands)) return [];
  return commands.flatMap((c: unknown): CardCommand[] => {
    const o = typeof c === "string" ? { command: c } : ((c ?? {}) as Record<string, unknown>);
    if (typeof o.command !== "string" || !o.command.trim()) return [];
    const note = "note" in o && typeof o.note === "string" && o.note.trim() ? o.note.trim() : null;
    return [
      {
        command: o.command.trim(),
        note,
        interactive: "interactive" in o && o.interactive === true,
      },
    ];
  });
}

export const commandsTitle = (count: number) =>
  count === 1 ? tx("A command for you to run") : tx("Commands for you to run");

export const commandsAsks: ChatCardAsks = (card) => {
  const commands = card.state === "active" ? cardCommands(card) : [];
  if (!commands.length) return null;
  return {
    title: card.title ?? commandsTitle(commands.length),
    parts: commands.map((c) => c.command),
  };
};

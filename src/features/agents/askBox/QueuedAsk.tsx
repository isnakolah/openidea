import { useState } from "react";
import clsx from "clsx";
import type { AgentQueued, AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { isErrorKind } from "@/platform/ipc";
import { Icon, IconButton } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { chipStyles } from "../ReferenceChip";
import { removeQueued, useAgents } from "../store";
import type { QueuedAsk } from "./enqueue";
import styles from "./AskBox.module.css";

/** A question from a context menu (or a comment) waiting in the task's queue, with what it is about. */
export function QueuedAskRow({ task, item, ask }: { task: AgentTask; item: AgentQueued; ask: QueuedAsk }) {
  const tx = useTx();
  const [pending, setPending] = useState(false);
  const recipient = item.prompt.targetProvider ?? task.provider;
  const agent = useAgents((s) => s.providers.find((p) => p.id === recipient)?.name ?? recipient);
  const remove = async () => {
    if (pending) return;
    setPending(true);
    try {
      await removeQueued(task.id, item.id);
    } catch (e) {
      // The backend already published the current queue when it found the item gone.
      if (!isErrorKind(e, "outOfSync"))
        notifications().notify({ level: "error", title: "Couldn't update the queue", body: String(e) });
    } finally {
      setPending(false);
    }
  };
  return (
    <div className={styles.queued}>
      <div className={styles.status}>
        <Icon name="clock" size={12} />
        <span className={styles.statusText}>{tx`Queued · sends when ${agent} finishes this step`}</span>
        <IconButton
          icon="close"
          size="small"
          title="Remove from queue"
          disabled={pending}
          onClick={() => void remove()}
        />
      </div>
      {ask.label && (
        <span className={clsx(chipStyles.chip, styles.label)} title={ask.label}>
          <span className={chipStyles.name}>{ask.label}</span>
        </span>
      )}
      <span className={styles.question} title={ask.question}>
        {ask.question}
      </span>
    </div>
  );
}

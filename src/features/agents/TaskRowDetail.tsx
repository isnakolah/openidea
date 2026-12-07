/**
 * The Agents task list's rows beyond their first line: what a running task is doing and its
 * plan, a ready task's diff, and for tasks waiting on the user a small card with the request
 * and the one or two actions that answer it (Allow Once / Decline, Answer, Resume / Dismiss).
 */
import { useEffect, useState, type ReactNode, type SyntheticEvent } from "react";
import clsx from "clsx";
import type { AgentChange, AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Button, ProgressBar } from "@/ui";
import { showError } from "@/workbench/messages";
import { currentStep, diffSize, pendingRequest, planProgress, type PendingRequest } from "./agentWidget";
import { interruptionBannerText, isInterrupted, isWaitingForNetwork, taskGroupStatus } from "./model";
import { asksInCard, permissionDetails } from "./permission";
import { loadEntries, refreshChanges, respond, useAgents } from "./store";
import { waitsForUser } from "./taskListOptions";
import styles from "./TaskRow.module.css";

/** How a task row lays out: its line only, a second line under it, or a card with actions. */
export type TaskRowShape = "plain" | "detail" | "card";

/** Second line: 16px of text and 2px under it. */
const DETAIL_HEIGHT = 18;
/** A card adds its second line, its 24px buttons and its frame to the row. */
const CARD_EXTRA = 56;
/** Rows whose conversation or diff the list reads, per kind, so a long list stays cheap. */
const LOAD_MAX = 8;

export function taskRowShape(task: AgentTask, changes: readonly AgentChange[] | undefined): TaskRowShape {
  if (task.status === "archived") return "plain";
  if (waitsForUser(task)) return "card";
  const group = taskGroupStatus(task);
  if (group === "running") return "detail";
  if (group === "ready" && changes?.length) return "detail";
  return "plain";
}

/** The tree row height of a row of `shape`, given the tree's own row height. */
export function taskRowHeight(shape: TaskRowShape, rowHeight: number): number {
  return shape === "card" ? rowHeight + CARD_EXTRA : shape === "detail" ? rowHeight + DETAIL_HEIGHT : rowHeight;
}

/**
 * Loads what the rows show: the requests of waiting tasks and the steps of running ones, and
 * the diffs of finished tasks the user hasn't looked at yet.
 */
export function useTaskRowData(tasks: ReadonlyMap<string, AgentTask>, unread: ReadonlySet<string>) {
  const list = [...tasks.values()];
  const conversations = [
    ...list.filter((t) => t.status === "needsInput").slice(0, LOAD_MAX),
    ...list.filter((t) => taskGroupStatus(t) === "running").slice(0, LOAD_MAX),
  ]
    .map((t) => t.id)
    .join("\n");
  const diffs = list
    .filter((t) => taskGroupStatus(t) === "ready" && unread.has(t.id))
    .slice(0, LOAD_MAX)
    .map((t) => t.id)
    .join("\n");
  useEffect(() => {
    const s = useAgents.getState();
    for (const id of conversations ? conversations.split("\n") : []) {
      if (!s.entries.has(id) && !s.entryLoads.has(id)) void loadEntries(id).catch(() => {});
    }
  }, [conversations]);
  useEffect(() => {
    const s = useAgents.getState();
    for (const id of diffs ? diffs.split("\n") : []) {
      if (!s.changes.has(id)) void refreshChanges(id).catch(() => {});
    }
  }, [diffs]);
}

/** A permission the row can answer itself: not a question or form, which need the conversation. */
const answerable = (request: PendingRequest | null) =>
  request?.type === "permission" && !asksInCard(request) ? request : null;

/** Keeps a press on a row's button from selecting, dragging or opening the row. */
const stop = (e: SyntheticEvent) => e.stopPropagation();

/** The first line of a task row with what goes under it, framed as a card while it waits on the user. */
export function TaskRowBlock({
  task,
  shape,
  agentName,
  onAnswered,
  children,
}: {
  task: AgentTask;
  shape: TaskRowShape;
  agentName: string;
  /** After an inline action: the card goes, so the focus goes back to the list. */
  onAnswered: () => void;
  children: ReactNode;
}) {
  const entries = useAgents((s) => (shape === "plain" ? undefined : s.entries.get(task.id)));
  if (shape === "plain") return <>{children}</>;
  const request = task.status === "needsInput" ? pendingRequest(entries) : null;
  const permission = answerable(request);
  return (
    <span
      className={clsx(styles.block, shape === "card" && styles.card, permission && styles.cardWarning)}
      data-shape={shape}
    >
      {children}
      {shape === "card" ? (
        <WaitingDetail task={task} request={request} agentName={agentName} onAnswered={onAnswered} />
      ) : (
        <ProgressLine task={task} />
      )}
    </span>
  );
}

/** A running task's step and plan, or a ready task's diff. */
function ProgressLine({ task }: { task: AgentTask }) {
  const tx = useTx();
  const entries = useAgents((s) => s.entries.get(task.id));
  const changes = useAgents((s) => s.changes.get(task.id));
  if (taskGroupStatus(task) === "ready") {
    const size = diffSize(changes);
    const count = changes?.length ?? 0;
    if (!size || !count) return null;
    return (
      <span className={styles.detail}>
        <span className={styles.detailText}>
          {count === 1 ? tx("1 file") : tx`${count} files`} <span className={styles.added}>+{size.added}</span>{" "}
          <span className={styles.removed}>−{size.removed}</span>
        </span>
      </span>
    );
  }
  const step = isWaitingForNetwork(task) ? null : currentStep(entries);
  const text = isWaitingForNetwork(task)
    ? tx("Waiting for network")
    : step
      ? "title" in step
        ? step.title
        : tx(step.status)
      : tx("Working…");
  const plan = planProgress(entries);
  return (
    <span className={styles.detail}>
      <span className={styles.detailText} title={text}>
        {text}
      </span>
      {plan && (
        <span className={styles.plan}>
          {tx`Plan ${plan.done}/${plan.total}`}
          <ProgressBar
            className={styles.planBar}
            value={plan.done / plan.total}
            aria-label={tx`Plan ${plan.done}/${plan.total}`}
          />
        </span>
      )}
    </span>
  );
}

/** What a waiting task asks, or why it stopped, and the actions that answer it. */
function WaitingDetail({
  task,
  request,
  agentName,
  onAnswered,
}: {
  task: AgentTask;
  request: PendingRequest | null;
  agentName: string;
  onAnswered: () => void;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const permission = answerable(request);
  const details = permission ? permissionDetails(permission, agentName) : null;
  const open = () => void executeAction("agents.openTask", task.id);
  const answer = (option: string) => {
    if (!permission || busy) return;
    setBusy(true);
    respond(task.id, permission.id, option)
      .then(onAnswered)
      .catch((e: unknown) => showError(tx("Couldn't answer the agent"), e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  const run = (action: string) => {
    onAnswered();
    void executeAction(action, [task.id]);
  };

  let text: string;
  let mono = false;
  let actions: ReactNode;
  if (isInterrupted(task)) {
    text = tx(interruptionBannerText(task.interrupted!.reason, task.interrupted!.wasWaitingForInput));
    actions = (
      <>
        <Button size="small" variant="primary" onClick={() => run("agents.resumeTasks")}>
          {tx("Resume")}
        </Button>
        <Button size="small" variant="ghost" onClick={() => run("agents.dismissInterrupted")}>
          {tx("Dismiss")}
        </Button>
      </>
    );
  } else if (task.status === "failed" || task.status === "limited") {
    text = task.error?.trim() || (task.status === "failed" ? tx("Failed") : tx("Usage limit"));
    actions = (
      <Button size="small" onClick={open}>
        {tx("Open")}
      </Button>
    );
  } else if (permission) {
    const allow = permission.options.find((o) => o.kind === "allow_once");
    const decline = permission.options.find((o) => o.kind === "reject_once" && o.id !== "cancel");
    text = details?.detail ?? "";
    mono = !!details?.command;
    actions = (
      <>
        {allow && (
          <Button size="small" variant="primary" disabled={busy} title={allow.name} onClick={() => answer(allow.id)}>
            {tx("Allow Once")}
          </Button>
        )}
        {decline && (
          <Button size="small" disabled={busy} title={decline.name} onClick={() => answer(decline.id)}>
            {tx("Decline")}
          </Button>
        )}
        <Button size="small" variant={allow || decline ? "ghost" : "primary"} onClick={open}>
          {tx("Open")}
        </Button>
      </>
    );
  } else {
    // A question or form, or a request whose conversation hasn't loaded yet: answered in the chat.
    text =
      request?.type === "question"
        ? request.title || (request.questions[0]?.question ?? "")
        : request?.questions?.[0]?.question || request?.title || tx("Waiting for your answer");
    actions = (
      <Button size="small" variant="primary" onClick={open}>
        {tx("Answer")}
      </Button>
    );
  }
  return (
    <>
      <span className={styles.detail}>
        <span className={clsx(styles.detailText, mono && styles.command)} title={text}>
          {text}
        </span>
      </span>
      <span
        className={styles.actions}
        role="group"
        aria-label={tx("Task actions")}
        onPointerDown={stop}
        onMouseDown={stop}
        onDoubleClick={stop}
        onClick={stop}
        onKeyDown={stop}
      >
        {actions}
      </span>
    </>
  );
}

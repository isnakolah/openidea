/**
 * The agent widget's activity card: needs you / running / ready in one bar, the first waiting
 * request with its answers, each running task's live step and plan, ready tasks with their
 * diff, then usage limits and today's spend. ↑ ↓ move, ↩ opens, ⌥↩ opens the chat only.
 */
import clsx from "clsx";
import { useEffect, useMemo, useState, type KeyboardEvent, type RefObject } from "react";
import type { AgentEntry, AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { Button, Icon, Kbd, Popup } from "@/ui";
import {
  costToday,
  currentStep,
  diffSize,
  hasChangesToReview,
  limitRows,
  pendingRequest,
  planProgress,
  readyTasks,
  runningTasks,
  turnStartedMs,
  waitKind,
  waitingTasks,
  workItemKey,
  type PendingRequest,
} from "./agentWidget";
import { costLabel, limitParts } from "./composerModel";
import { age, taskDisplayTitle } from "./model";
import { asksInCard, permissionDetails, permissionOption } from "./permission";
import { useNow } from "./session/shared";
import { agentIcon, loadEntries, refreshChanges, respond, useAgents } from "./store";
import { newTask, useWidgetPopups } from "./widgetPopups";
import { openChat, openRequest, openReview } from "./widgetActions";
import styles from "./ActivityCard.module.css";

const LIST_MAX = 6;
const agentName = (id: string) => useAgents.getState().providers.find((p) => p.id === id)?.name ?? id;

/** Loads the conversations and diffs the card shows while it is open. */
function useCardData(waiting: readonly AgentTask[], running: readonly AgentTask[], ready: readonly AgentTask[]) {
  const conversations = [...waiting.slice(0, 1), ...running.slice(0, LIST_MAX)].map((t) => t.id).join("\n");
  const diffs = ready
    .slice(0, LIST_MAX)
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

/** ↩ on a row does what the row says; ⌥↩ opens the conversation only. */
function rowKeys(task: string, close: () => void) {
  return (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "Enter" || !e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    close();
    openChat(task);
  };
}

function Request({
  task,
  entry,
  commit,
  push,
  onAnswered,
  close,
  now,
}: {
  task: AgentTask;
  entry: PendingRequest | null;
  /** It waits for the user to make the commit it prepared. */
  commit: boolean;
  /** It waits for the user to push in the Push dialog it filled in. */
  push?: boolean;
  onAnswered: () => void;
  close: () => void;
  now: number;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agent = agentName(task.provider);
  const permission = entry?.type === "permission" && !asksInCard(entry) ? entry : null;
  const details = permission ? permissionDetails(permission, agent) : null;
  const title = details
    ? details.title
    : entry?.type === "question"
      ? entry.title || (entry.questions[0]?.question ?? "")
      : entry?.questions?.[0]?.question ||
        entry?.title ||
        (commit
          ? tx`${agent} is waiting for you to commit`
          : push
            ? tx`${agent} is waiting for you to push`
            : tx`${agent} is waiting for you`);
  const answer = (option: string) => {
    if (!permission || busy) return;
    setBusy(true);
    setError(null);
    respond(task.id, permission.id, option)
      .then(onAnswered)
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setBusy(false));
  };
  const asked = task.updatedMs ?? task.createdMs;
  const ago = asked == null ? null : age(asked, now);
  return (
    <section className={styles.request} aria-label={tx("Waiting on you")}>
      <div className={styles.requestTitle}>
        <Icon name="warning" size={14} className={styles.warningIcon} />
        <span className={styles.ellipsis} title={title}>
          {title}
        </span>
      </div>
      <div className={styles.requestMeta}>
        <span className={styles.key}>{workItemKey(task)}</span>
        <span className={styles.ellipsis}>{taskDisplayTitle(task)}</span>
        {ago && <span className={styles.faint}>{ago === "now" ? tx("asked just now") : tx`asked ${ago} ago`}</span>}
      </div>
      {details?.command && (
        <pre className={styles.command}>
          <code>{details.command}</code>
        </pre>
      )}
      {!details?.command && permission && (
        <span className={clsx(styles.requestDetail, styles.ellipsis)}>{details?.detail}</span>
      )}
      <div className={styles.answers}>
        {permission?.options.map((o, i) => {
          const { label, variant } = permissionOption(o, !!details?.command);
          return (
            <Button
              key={o.id}
              size="small"
              variant={variant}
              disabled={busy}
              title={o.name}
              data-card-nav=""
              data-autofocus={i === 0 ? "" : undefined}
              onClick={() => answer(o.id)}
            >
              {label}
            </Button>
          );
        })}
        {commit && (
          <Button
            size="small"
            variant="primary"
            data-card-nav=""
            data-autofocus=""
            onClick={() => {
              close();
              void executeAction("vcs.commit");
            }}
          >
            Commit
          </Button>
        )}
        <Button
          size="small"
          variant={permission || commit ? "ghost" : "secondary"}
          data-card-nav=""
          data-autofocus={permission || commit ? undefined : ""}
          onClick={() => {
            close();
            openRequest(task.id);
          }}
        >
          Open Chat
        </Button>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function RunningRow({
  task,
  entries,
  now,
  close,
}: {
  task: AgentTask;
  entries: readonly AgentEntry[] | undefined;
  now: number;
  close: () => void;
}) {
  const tx = useTx();
  const step = currentStep(entries);
  const plan = planProgress(entries);
  const started = turnStartedMs(task, entries);
  const stepText = step ? ("title" in step ? step.title : tx(step.status)) : tx("Working…");
  return (
    <button
      type="button"
      className={styles.row}
      data-card-nav=""
      onKeyDown={rowKeys(task.id, close)}
      onClick={() => {
        close();
        openChat(task.id);
      }}
    >
      <span className={styles.rowLine}>
        <span className={styles.key}>{workItemKey(task)}</span>
        <span className={clsx(styles.rowTitle, styles.ellipsis)}>{taskDisplayTitle(task)}</span>
        <span className={styles.agent}>
          <Icon name={agentIcon(task.provider)} size={12} />
          {agentName(task.provider)}
        </span>
        {started != null && <span className={styles.faint}>{age(started, now)}</span>}
      </span>
      <span className={styles.rowLine}>
        <span className={clsx(styles.step, styles.ellipsis)}>{stepText}</span>
        {plan ? (
          <span className={styles.plan} title={tx`Plan ${plan.done}/${plan.total}`}>
            <span className={styles.planTrack} aria-hidden="true">
              <span className={styles.planFill} style={{ inlineSize: `${(plan.done / plan.total) * 100}%` }} />
            </span>
            {plan.done}/{plan.total}
          </span>
        ) : (
          <span className={styles.faint}>{tx("no plan")}</span>
        )}
      </span>
    </button>
  );
}

function ReadyRow({ task, close }: { task: AgentTask; close: () => void }) {
  const tx = useTx();
  const changes = useAgents((s) => s.changes.get(task.id));
  const size = hasChangesToReview(changes) ? diffSize(changes) : null;
  return (
    <button
      type="button"
      className={styles.row}
      data-card-nav=""
      onKeyDown={rowKeys(task.id, close)}
      onClick={() => {
        close();
        // Without changes there is nothing to review: the row opens its answer.
        if (hasChangesToReview(changes)) openReview(task.id);
        else openChat(task.id);
      }}
    >
      <span className={styles.rowLine}>
        <Icon name="success" size={13} className={styles.successIcon} />
        <span className={styles.key}>{workItemKey(task)}</span>
        <span className={clsx(styles.rowTitle, styles.ellipsis)}>{taskDisplayTitle(task)}</span>
        {size ? (
          <span className={styles.diff}>
            <span className={styles.added}>+{size.added}</span> <span className={styles.removed}>−{size.removed}</span>
          </span>
        ) : (
          <span className={styles.faint}>{tx("Ready")}</span>
        )}
      </span>
    </button>
  );
}

export function ActivityCard({
  anchor,
  focus,
  onHover,
  onClose,
}: {
  anchor: RefObject<HTMLElement | null>;
  /** Opened from the keyboard or a click: the first row takes the focus. */
  focus: boolean;
  onHover: (inside: boolean) => void;
  onClose: (reason: "escape" | "outside" | "action") => void;
}) {
  const tx = useTx();
  const now = useNow(15_000);
  const tasks = useAgents((s) => s.tasks);
  const unread = useAgents((s) => s.unread);
  const entries = useAgents((s) => s.entries);
  const awaitingCommit = useAgents((s) => s.awaitingCommit);
  const awaitingPush = useAgents((s) => s.awaitingPush);
  const limits = useAgents((s) => s.limits);
  const project = useProject((s) => s.project?.name ?? null);
  const live = useMemo(() => [...tasks.values()].filter((t) => t.status !== "archived"), [tasks]);
  const waiting = useMemo(
    () => waitingTasks({ tasks: live, entries, awaitingCommit, awaitingPush }),
    [live, entries, awaitingCommit, awaitingPush],
  );
  const waitingIds = new Set(waiting.map((t) => t.id));
  const running = runningTasks(live).filter((t) => !waitingIds.has(t.id));
  const ready = readyTasks({ tasks: live, unread });
  useCardData(waiting, running, ready);
  const [answered, setAnswered] = useState(false);
  const close = () => onClose("action");
  // Answered in the card, it moves on to the next request, or closes when none remain.
  useEffect(() => {
    if (answered && waiting.length === 0) onClose("action");
  }, [answered, waiting.length, onClose]);

  const first = waiting[0];
  const total = waiting.length + running.length + ready.length;
  const startOfDay = new Date(now).setHours(0, 0, 0, 0);
  const today = live.filter((t) => (t.createdMs ?? 0) >= startOfDay).length;
  const cost = costToday(live, now);
  const rows = limitRows(limits);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-card-nav]:not(:disabled)")];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (at + 1) % items.length : at <= 0 ? items.length - 1 : (at - 1) % items.length;
    items[next]?.focus();
  };

  return (
    <Popup
      open
      anchor={anchor}
      placement="bottom-end"
      offset={4}
      role="dialog"
      aria-label={tx("Agent Activity")}
      autoFocus={focus}
      restoreFocus={focus}
      className={styles.card}
      onClose={onClose}
    >
      {/* Pointer events of the popup: resting on it keeps a hover card open; a click pins it. */}
      <div
        className={styles.body}
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
        onPointerDown={() => {
          if (useWidgetPopups.getState().card === "hover") useWidgetPopups.setState({ card: "click" });
        }}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <span className={styles.title}>{tx("Agents")}</span>
          {project && <span className={clsx(styles.faint, styles.ellipsis)}>{project}</span>}
          <Button
            size="small"
            variant="ghost"
            icon="plus"
            className={styles.newTask}
            data-card-nav=""
            onClick={() => {
              onClose("action");
              newTask();
            }}
          >
            {tx("New Task")}
            <Kbd>{shortcutLabel("agents.newTask")}</Kbd>
          </Button>
        </header>
        <div className={styles.summary}>
          <span className={styles.counts}>
            {waiting.length > 0 && <span className={styles.waitingText}>{tx`${waiting.length} needs you`}</span>}
            {running.length > 0 && <span>{tx`${running.length} running`}</span>}
            {ready.length > 0 && <span className={styles.readyText}>{tx`${ready.length} ready`}</span>}
            {total === 0 && <span className={styles.faint}>{tx("No agents at work")}</span>}
          </span>
          <span className={styles.faint}>{tx`Sessions today: ${today}`}</span>
        </div>
        {total > 0 && (
          <div className={styles.bar} aria-hidden="true">
            {waiting.length > 0 && <span className={styles.barWaiting} style={{ flexGrow: waiting.length }} />}
            {running.length > 0 && <span className={styles.barRunning} style={{ flexGrow: running.length }} />}
            {ready.length > 0 && <span className={styles.barReady} style={{ flexGrow: ready.length }} />}
          </div>
        )}
        {first && (
          <Request
            key={first.id}
            task={first}
            entry={pendingRequest(entries.get(first.id))}
            commit={waitKind(first, { entries, awaitingCommit, awaitingPush }) === "commit"}
            push={waitKind(first, { entries, awaitingCommit, awaitingPush }) === "push"}
            onAnswered={() => setAnswered(true)}
            close={close}
            now={now}
          />
        )}
        {running.length > 0 && (
          <section className={styles.section} aria-label={tx("Running")}>
            <h3 className={styles.sectionTitle}>{tx("Running")}</h3>
            {running.slice(0, LIST_MAX).map((t) => (
              <RunningRow key={t.id} task={t} entries={entries.get(t.id)} now={now} close={close} />
            ))}
          </section>
        )}
        {ready.length > 0 && (
          <section className={styles.section} aria-label={tx("Finished")}>
            <h3 className={styles.sectionTitle}>{tx("Finished")}</h3>
            {ready.slice(0, LIST_MAX).map((t) => (
              <ReadyRow key={t.id} task={t} close={close} />
            ))}
          </section>
        )}
        {(rows.length > 0 || cost) && (
          <footer className={styles.usage}>
            {rows.map(({ provider, limit }) => {
              const parts = limitParts(limit, now);
              return (
                <span
                  key={provider}
                  className={clsx(
                    styles.limit,
                    parts.percent >= 95 ? styles.danger : parts.percent >= 80 ? styles.warning : null,
                  )}
                  title={parts.detail}
                >
                  {agentName(provider)} · {parts.windowShort} {parts.percent}%
                  {parts.resetIn && <span className={styles.faint}> · {tx`resets in ${parts.resetIn}`}</span>}
                </span>
              );
            })}
            {cost && <span className={styles.limit}>{tx`Spent today ${costLabel(cost)}`}</span>}
          </footer>
        )}
        <div className={styles.hints} aria-hidden="true">
          <span>
            <kbd>↑↓</kbd> {tx("move")}
          </span>
          <span>
            <kbd>↩</kbd> {tx("open")}
          </span>
          <span>
            <kbd>⌥↩</kbd> {tx("chat only")}
          </span>
        </div>
      </div>
    </Popup>
  );
}

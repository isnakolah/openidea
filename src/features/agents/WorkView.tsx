/**
 * The Agent panel's Work view: sessions grouped by work item, what waits on the user on top
 * ("Needs you"), and a work item's page. Clicking a session opens its chat where the window
 * is; Alt-click or Switch to also moves the window to its item (§14).
 */
import { useCallback, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import clsx from "clsx";
import type { AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { editorService } from "@/workbench/contributions";
import { Button, Icon, SearchField, Spinner, T, showContextMenu } from "@/ui";
import { CHANGES_KIND, age, changesKey, isInterrupted, isWaitingForNetwork } from "./model";
import { agentIcon, openHome, pinTasks, showImportSessions, updateDraft, useAgents } from "./store";
import { canArchive, taskMenu } from "./taskActions";
import { automatedTaskVisible, latestAutomatedTaskIds, useAutomations } from "./automationsModel";
import { switchToWorkItem } from "./workItemSwitch";
import { openWorkItemPage, useWorkItemUi, useWorkItems } from "./workItemState";
import { itemOfTask, matchWorkItem, pendingRequest, sessionState, type SessionState, type WorkItem } from "./workItems";
import agentStyles from "./Agents.module.css";
import styles from "./WorkView.module.css";

const STATE_LABELS: Record<SessionState, string> = {
  needsInput: "Needs you",
  running: "Running",
  ready: "Ready",
  failed: "Failed",
  limited: "Usage limit",
  interrupted: "Interrupted",
  merged: "Merged",
  archived: "Archived",
};

/** A session's state: its mark, and its name unless `compact`. */
export function SessionStateMark({ state, compact = false }: { state: SessionState; compact?: boolean }) {
  const tx = useTx();
  const label = tx(STATE_LABELS[state]);
  const mark = (() => {
    switch (state) {
      case "needsInput":
        return <Icon name="warning" size={13} />;
      case "running":
        return <Spinner size={11} label={label} />;
      case "ready":
        return <Icon name="check" size={13} />;
      case "failed":
        return <Icon name="close" size={13} />;
      case "limited":
        return <Icon name="clock" size={13} />;
      case "interrupted":
        return <Icon name="pause" size={13} />;
      case "merged":
        return <Icon name="github-pr-merged" size={13} />;
      case "archived":
        return <Icon name="minus" size={13} />;
    }
  })();
  return (
    <span className={clsx(styles.state, styles[`state-${state}`])} title={label}>
      {mark}
      {compact ? <span className={styles.srOnly}>{label}</span> : <span className={styles.stateLabel}>{label}</span>}
    </span>
  );
}

/** What an item is called in buttons and notices: its key, else its title. */
export const itemLabel = (item: Pick<WorkItem, "key" | "title">) => item.key || item.title;

/** The item's key column: the key, a branch mark for branch items, nothing when not linked. */
function ItemKey({ item }: { item: WorkItem }) {
  const tx = useTx();
  if (item.source === "branch") return <Icon name="branch" size={14} className={styles.keyIcon} label={tx("Branch")} />;
  if (item.source === "group") return <Icon name="folder" size={14} className={styles.keyIcon} label={tx("Group")} />;
  if (!item.key) return null;
  return <span className={styles.key}>{item.key}</span>;
}

export type OpenSession = (item: WorkItem, task: AgentTask, e: MouseEvent | KeyboardEvent | null) => void;

/**
 * Click: the conversation, where the window is; Alt-click: the window moves to the item too.
 * Moving reopens the window on another folder, which redraws everything: not for a click.
 */
export const openSession: OpenSession = (item, task, e) =>
  void switchToWorkItem(item, e?.altKey ? "workspace" : "chat", task);

/** The session an item's title opens: one that is working or waiting on you, else the latest. */
function sessionToOpen(item: WorkItem): AgentTask | undefined {
  const live = (t: AgentTask) => ["running", "needsInput"].includes(sessionState(t, item));
  return item.tasks.find(live) ?? item.tasks[0];
}

function rowAction(label: string, icon: "pin" | "archive" | "agent-resume", run: () => void) {
  return (
    <button
      type="button"
      className={agentStyles.rowAction}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        run();
      }}
    >
      <Icon name={icon} size={14} />
    </button>
  );
}

/** One session under its work item: agent, title, state and age; Pin and Archive on hover. */
export function SessionRow({
  item,
  task,
  onOpen = openSession,
}: {
  item: WorkItem;
  task: AgentTask;
  onOpen?: OpenSession;
}) {
  const tx = useTx();
  const providers = useAgents((s) => s.providers);
  const unread = useAgents((s) => s.unread.has(task.id));
  const pinned = useAgents((s) => s.organize.pinned.includes(task.id));
  const state = sessionState(task, item);
  const provider = providers.find((p) => p.id === task.provider)?.name ?? task.provider;
  return (
    <li
      className={styles.session}
      onContextMenu={(e) => {
        e.preventDefault();
        showContextMenu(e, taskMenu([task], []));
      }}
    >
      <button type="button" className={styles.sessionMain} title={task.title} onClick={(e) => onOpen(item, task, e)}>
        <Icon name={agentIcon(task.provider, providers)} size={16} label={provider} />
        <span className={styles.sessionTitle} data-unread={unread || undefined}>
          {task.title}
        </span>
        {unread && <span className={agentStyles.unreadDot} role="img" aria-label={tx("Unread")} />}
      </button>
      <span className={styles.sessionActions}>
        {(isInterrupted(task) || isWaitingForNetwork(task)) &&
          rowAction(tx("Resume"), "agent-resume", () => void executeAction("agents.resumeTasks", [task.id]))}
        {pinned
          ? rowAction(tx("Unpin"), "pin", () => pinTasks([task.id], false))
          : rowAction(tx("Pin"), "pin", () => pinTasks([task.id], true))}
        {canArchive(task) &&
          rowAction(tx("Archive"), "archive", () => void executeAction("agents.archiveTasks", [task.id]))}
      </span>
      <SessionStateMark state={state} />
      <span className={styles.age}>{age(task.updatedMs ?? 0)}</span>
    </li>
  );
}

/** Branch and pull request of an item, under its title. */
function ItemMeta({ item }: { item: WorkItem }) {
  const tx = useTx();
  const parts: ReactNode[] = [];
  if (item.branch) parts.push(<span key="branch">{item.branch}</span>);
  if (item.worktree) parts.push(<span key="where">{tx("Worktree")}</span>);
  if (item.pr) {
    const state = prStateLabel(item.pr.state);
    parts.push(<span key="pr">{state ? `${item.pr.key} · ${tx(state)}` : item.pr.key}</span>);
  }
  if (!parts.length) return null;
  return <span className={styles.itemMeta}>{parts}</span>;
}

/** The badge of an issue or PR state; none while open, the usual state. */
export function prStateLabel(state: string | null): string | null {
  switch (state) {
    case "draft":
      return "Draft";
    case "merged":
      return "Merged";
    case "closed":
      return "Closed";
    default:
      return null;
  }
}

function StateBadge({ state }: { state: string | null }) {
  const tx = useTx();
  const label = prStateLabel(state);
  return label ? <span className={styles.badge}>{tx(label)}</span> : null;
}

/** Requests waiting on the user, each with the one action that answers it. */
export function NeedsYouStrip({ items }: { items: readonly WorkItem[] }) {
  const tx = useTx();
  const tasks = useAgents((s) => s.tasks);
  const entries = useAgents((s) => s.entries);
  const waiting = useMemo(() => [...tasks.values()].filter((t) => t.status === "needsInput"), [tasks]);
  if (!waiting.length) return null;
  return (
    <div className={styles.needsYou} role="region" aria-label={tx("Needs you")}>
      {waiting.map((task) => {
        const request = pendingRequest(entries.get(task.id));
        const item = itemOfTask(items, task.id);
        const text = request?.text ?? tx("Waiting for your answer");
        const prefix = item?.key ? `${item.key} · ` : "";
        return (
          <div key={task.id} className={styles.request}>
            <Icon name="warning" size={13} className={styles.requestMark} />
            <span className={styles.requestText} title={`${task.title}\n${text}`}>
              {prefix}
              {text}
            </span>
            <Button size="small" onClick={() => void executeAction("agents.openTask", task.id)}>
              {request?.kind === "permission" ? tx("Review") : tx("Answer")}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

/** The Work view: search, then each work item with its sessions; an item's page replaces the list. */
export function WorkView() {
  const tx = useTx();
  const unread = useAgents((s) => s.unread);
  const tasks = useAgents((s) => s.tasks);
  const automatedRunFilter = useAutomations((s) => s.automatedRunFilter);
  const latestAutomated = useMemo(() => latestAutomatedTaskIds(tasks.values()), [tasks]);
  const [query, setQuery] = useState("");
  const include = useCallback(
    (t: AgentTask) =>
      query.trim()
        ? true
        : t.status !== "archived" && automatedTaskVisible(t, unread, automatedRunFilter, latestAutomated),
    [query, unread, automatedRunFilter, latestAutomated],
  );
  const items = useWorkItems(include);
  const page = useWorkItemUi((s) => s.page);
  const pageItem = page ? items.find((i) => i.id === page) : undefined;
  if (pageItem) return <WorkItemPage item={pageItem} />;
  const shown = items.filter((i) => matchWorkItem(i, query));
  return (
    <div className={styles.work}>
      {tasks.size > 0 && (
        <SearchField
          className={agentStyles.taskSearch}
          variant="bare"
          value={query}
          onChange={setQuery}
          clearable
          placeholder={tx("Search work and tasks")}
          aria-label={tx("Search work and tasks")}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery("");
            }
          }}
        />
      )}
      <NeedsYouStrip items={items} />
      <div className={styles.items} role="list" aria-label={tx("Work items")}>
        {shown.map((item) => (
          <section key={item.id} className={styles.item} role="listitem" aria-label={itemLabel(item)}>
            <button
              type="button"
              className={styles.itemHeader}
              onClick={(e) => {
                const task = sessionToOpen(item);
                if (task) openSession(item, task, e);
                else openWorkItemPage(item.id);
              }}
              title={sessionToOpen(item) ? tx("Open session") : tx("Open work item")}
            >
              <span className={styles.itemLine}>
                <ItemKey item={item} />
                <span className={styles.itemTitle}>{item.id === "none" ? tx("Not linked yet") : item.title}</span>
                <span className={styles.count}>{item.tasks.length}</span>
              </span>
              <ItemMeta item={item} />
            </button>
            <button
              type="button"
              className={clsx(agentStyles.rowAction, styles.itemDetails)}
              aria-label={tx("Work item details")}
              title={tx("Work item details")}
              onClick={() => openWorkItemPage(item.id)}
            >
              <Icon name="chevron-right" size={14} />
            </button>
            <ul className={styles.sessions}>
              {item.tasks.map((task) => (
                <SessionRow key={task.id} item={item} task={task} />
              ))}
            </ul>
          </section>
        ))}
        {!shown.length && (
          <div className={agentStyles.empty}>
            {query ? (
              <T>No matching work items</T>
            ) : (
              <>
                <T>No agent tasks yet</T>
                <button type="button" className={agentStyles.link} onClick={() => openHome()}>
                  <T>New Task…</T>
                </button>
                <button type="button" className={agentStyles.link} onClick={showImportSessions}>
                  <T>Import Sessions…</T>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Starts a session in `item`: in its worktree when it has one, with its key in the prompt. */
export function newSessionFor(item: WorkItem) {
  if (item.worktree)
    updateDraft({ isolation: "worktree", isolationChosen: true, worktreePath: item.worktree, base: null });
  const linked = item.source === "issue" || item.source === "pr" || item.source === "branchKey";
  openHome(linked ? `${item.key} ` : undefined);
}

/** Shows the Changes tab of the item's most recent session. */
function reviewChanges(item: WorkItem) {
  const task = item.tasks.find((t) => t.isolation === "worktree") ?? item.tasks[0];
  if (task)
    void editorService().openInput(
      { kind: CHANGES_KIND, key: changesKey(task.id), data: { task: task.id } },
      { focus: true },
    );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A work item's page: its issue and PR, sessions, branch and worktree, and what to do next. */
export function WorkItemPage({ item }: { item: WorkItem }) {
  const tx = useTx();
  const label = itemLabel(item);
  const live = item.tasks.find((t) => ["running", "needsInput"].includes(sessionState(t, item)));
  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <button
          type="button"
          className={agentStyles.rowAction}
          aria-label={tx("Back")}
          title={tx("Back")}
          onClick={() => openWorkItemPage(null)}
        >
          <Icon name="chevron-left" size={14} />
        </button>
        <ItemKey item={item} />
        <span className={styles.pageTitle} title={item.title}>
          {item.id === "none" ? tx("Not linked yet") : item.title}
        </span>
      </div>
      <div className={styles.pageBody}>
        {item.url && (
          <div className={styles.links}>
            <StateBadge state={item.state} />
            <button
              type="button"
              className={agentStyles.link}
              onClick={() => item.url && void openExternalUrl(item.url)}
            >
              <T>Open in Browser</T>
            </button>
          </div>
        )}
        <div className={styles.sectionTitle}>
          <T>Sessions</T>
        </div>
        <ul className={styles.sessions}>
          {item.tasks.map((task) => (
            <SessionRow key={task.id} item={item} task={task} />
          ))}
        </ul>
        <dl className={styles.fields}>
          {item.branch && <Field label={tx("Branch")}>{item.branch}</Field>}
          {item.worktree && (
            <Field label={tx("Worktree")}>
              <span title={item.worktree}>{item.worktree}</span>
            </Field>
          )}
          {item.pr && (
            <Field label={tx("Pull request")}>
              <button
                type="button"
                className={agentStyles.link}
                onClick={() => item.pr && void openExternalUrl(item.pr.url)}
              >
                {item.pr.title ? `${item.pr.key} ${item.pr.title}` : item.pr.key}
              </button>
              <StateBadge state={item.pr.state} />
            </Field>
          )}
        </dl>
        <div className={styles.actions}>
          {live && (
            <Button variant="primary" onClick={(e) => openSession(item, live, e)}>
              {tx("Open Session")}
            </Button>
          )}
          <Button variant={live ? undefined : "primary"} onClick={() => newSessionFor(item)}>
            {item.key ? tx`New Session for ${label}` : tx("New Session")}
          </Button>
          <Button onClick={() => reviewChanges(item)}>{tx("Review Changes")}</Button>
          <Button onClick={() => void switchToWorkItem(item, "workspace")}>
            {item.key ? tx`Switch to ${label}` : tx("Switch to Work Item")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Agents tool window: the sessions in the groups and rows of Sessions (⌥⇧N): what needs the
 * user, what runs, what is ready, sessions whose worktree was removed, the project's sessions
 * other apps recorded (opening one imports it), then the archived ones.
 * A docked session or the New Task page takes the window's place.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import clsx from "clsx";
import type { AgentTask } from "@/bindings";
import { EDITOR_TAB_MIME, maybeEditorService, type EditorInput } from "@/workbench/contributions";
import {
  EmptyState,
  HighlightedText,
  Icon,
  IconButton,
  SearchField,
  Spinner,
  T,
  Tree,
  registerDropTarget,
  showContextMenu,
  startPointerDrag,
  type TreeHandle,
} from "@/ui";
import { REGISTRY_PAGE, SESSION_KIND, TASK_DRAG, sessionKey } from "./model";
import { openComparison, openHome, showImportSessions, showTaskList, useAgents } from "./store";
import { useListedTasks } from "./storeState";
import { swarmListTasks, useSwarms } from "./swarm";
import { attemptDisplayLabel, comparisonBatchIdFromKey, comparisonRowKey, summarizeBatchCounts } from "./compareModel";
import { taskMenu } from "./taskActions";
import { notifyTaskListSelectionChanged, setFocusedTaskList } from "./taskListFocus";
import { membersByCoordinator } from "./useTaskList";
import { SessionEditor } from "./SessionEditor";
import { HomeEditor } from "./HomeEditor";
import { automatedTaskVisible, latestAutomatedTaskIds, useAutomations, useAutomationsSync } from "./automationsModel";
import { PanelHeader } from "./PanelHeader";
import { useWorkItemUi, useWorkItems } from "./workItemState";
import { pendingRequest } from "./workItems";
import { worksElsewhere } from "./sessionArrival";
import { awaitingMap, useAttention } from "./sessions/attention";
import { activateExternalSession, externalMenu, useExternalRows } from "./sessions/externalSessions";
import { hasRowLine, SessionRowBody } from "./sessions/SessionRow";
import { AgentsPhone } from "./AgentsPhone";
import { useFormFactor } from "@/platform/formFactor";
import {
  matchesSession,
  sessionGroups,
  taskRow,
  type ListInput,
  type SessionGroup,
  type SessionRow,
} from "./sessions/sessionsModel";
import { useWorkStatusSync, useSessionsUi } from "./sessions/sessionsState";
import styles from "./Agents.module.css";
import { useTx } from "@/platform/i18n";
import { executeAction } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { ToolWindowHeader, useInToolWindow, useOwnToolWindowHeader } from "@/workbench/toolwindows/ToolWindows";

/** The docked session's header, in the tool window's header row (in place of its title). */
function DockedHeader({ children }: { children: ReactNode }) {
  return useInToolWindow() ? <ToolWindowHeader title={false}>{children}</ToolWindowHeader> : children;
}

export function AgentsHeaderActions() {
  // Over a docked conversation, New Session is the title bar's session widget's +.
  const conversationShown = useAgents((s) => s.docked !== null && !s.homeOpen);
  return (
    <>
      {!conversationShown && <IconButton icon="plus" action="agents.newTask" />}
      <IconButton icon="settings" title="Agent Settings" action="file.settings" actionArg={REGISTRY_PAGE} />
    </>
  );
}

type PanelGroup =
  | Exclude<SessionGroup, "suggestions" | "new" | "matching" | "ticket" | "noTicket" | "reviewGroup">
  | "archived";

const GROUP_LABEL: Record<PanelGroup, string> = {
  needs: "Needs you",
  running: "Running",
  ready: "Ready",
  removed: "Worktree removed",
  external: "Not imported",
  archived: "Archived",
  today: "Today",
  week: "Earlier this week",
  older: "Older",
};

// A model comparison is a row kind of the Sessions groups, its attempts nested under it.
type Node =
  | { kind: "group"; group: PanelGroup; rows: SessionRow[] }
  | {
      kind: "comparison";
      key: string;
      batchId: string;
      title: string;
      rows: SessionRow[];
    }
  | { kind: "row"; row: SessionRow };

const groupKey = (group: PanelGroup) => `sg:${group}`;
const nodeKey = (n: Node) => (n.kind === "group" ? groupKey(n.group) : n.kind === "comparison" ? n.key : n.row.id);

/** An attempt's or the judge's name inside its comparison. */
function comparisonMemberTitle(task: AgentTask, tx: (s: string) => string): string {
  if (task.batch?.role !== "judge") return attemptDisplayLabel(task);
  return task.batch.label ? `${tx("Judge")} · ${task.batch.label}` : tx("Judge");
}

/** A group's rows, with the sessions of one model comparison (two or more) gathered into one row. */
function groupChildren(group: PanelGroup, rows: SessionRow[], tx: (s: string) => string): Node[] {
  const byBatch = new Map<string, SessionRow[]>();
  for (const row of rows) {
    const id = row.task?.batch?.id;
    if (id) byBatch.set(id, [...(byBatch.get(id) ?? []), row]);
  }
  const emitted = new Set<string>();
  const out: Node[] = [];
  for (const row of rows) {
    const batchId = row.task?.batch?.id;
    const members = batchId ? byBatch.get(batchId) : undefined;
    if (!batchId || !members || members.length < 2) {
      out.push({ kind: "row", row });
      continue;
    }
    if (emitted.has(batchId)) continue;
    emitted.add(batchId);
    const order = (r: SessionRow) =>
      r.task?.batch?.role === "judge" ? Number.MAX_SAFE_INTEGER : (r.task?.batch?.index ?? 0);
    const sorted = [...members].sort((a, b) => order(a) - order(b));
    const first = sorted.find((r) => r.task?.batch?.role !== "judge") ?? sorted[0]!;
    out.push({
      kind: "comparison",
      key: comparisonRowKey(groupKey(group), batchId),
      batchId,
      title: first.task?.batch?.role === "judge" ? first.title.replace(/^Judge:\s*/, "") : first.title,
      rows: sorted.map((r) => (r.task ? { ...r, title: comparisonMemberTitle(r.task, tx) } : r)),
    });
  }
  return out;
}

const nodeTasks = (n: Node): AgentTask[] =>
  n.kind === "row" ? (n.row.task ? [n.row.task] : []) : n.rows.flatMap((r) => (r.task ? [r.task] : []));

/** A group header row inside the session tree. */
function GroupRow({ label, count }: { label: ReactNode; count: number }) {
  return (
    <span className={styles.row}>
      <span className={styles.groupLabel}>{label}</span>
      <span className={styles.count}>{count}</span>
    </span>
  );
}

/** A model comparison's row: its title and how far its attempts are. */
function ComparisonRow({ title, tasks }: { title: string; tasks: AgentTask[] }) {
  const tx = useTx();
  const attempts = tasks.filter((t) => t.batch?.role !== "judge");
  const judge = tasks.find((t) => t.batch?.role === "judge") ?? null;
  const summary = summarizeBatchCounts(attempts, judge);
  const detail =
    summary.needsInput > 0
      ? tx`${summary.needsInput} needs input`
      : summary.working > 0
        ? tx`${summary.working} running`
        : summary.judgeBusy
          ? tx("Judging attempts…")
          : tx("Review ready");
  return (
    <span className={styles.row} title={`${title} · ${detail}`}>
      <Icon name="scale" size={15} label={tx("Model Comparison")} />
      <span className={styles.title}>{title}</span>
      <span className={styles.detail}>{detail}</span>
    </span>
  );
}

const sessionTask = (input: EditorInput | null | undefined) =>
  input?.kind === SESSION_KIND ? (input.data as { task?: string } | undefined)?.task : undefined;

/** The task of an editor tab drag payload (session tabs only), null for anything else. */
const sessionPayloadTask = (payload: string): string | null => {
  try {
    const p = JSON.parse(payload) as { paneId?: unknown; tabId?: unknown };
    if (typeof p.paneId !== "string" || typeof p.tabId !== "string") return null;
    const input = maybeEditorService()?.tabInput?.(p.paneId, p.tabId);
    return input?.kind === SESSION_KIND ? ((input.data as { task?: string }).task ?? null) : null;
  } catch {
    return null;
  }
};

/** Where the words of `query` sit in `text`, for highlighting a matching title. */
function highlights(text: string, query: string): number[] {
  const lower = text.toLowerCase();
  const out = new Set<number>();
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const at = lower.indexOf(word);
    if (at >= 0) for (let i = at; i < at + word.length; i++) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

/** Two lines, as in Sessions: the name, then where it works and its unlanded work. */
const sessionRowHeight = (rowHeight: number) => rowHeight * 2 - 2;

/** The tool window's content: on a phone a page layout of its own (`AgentsPhone`). */
export function AgentsView() {
  const phone = useFormFactor((s) => s.formFactor === "phone");
  return phone ? <AgentsPhone /> : <AgentsDesktopView />;
}

function AgentsDesktopView() {
  useAutomationsSync();
  useWorkStatusSync();
  const tx = useTx();
  const loaded = useAgents((s) => s.loaded);
  const error = useAgents((s) => s.error);
  const taskRecords = useListedTasks();
  const swarms = useSwarms((s) => s.swarms);
  const tasks = useMemo(() => swarmListTasks(taskRecords, swarms), [taskRecords, swarms]);
  const unread = useAgents((s) => s.unread);
  const entries = useAgents((s) => s.entries);
  const awaitingCommit = useAgents((s) => s.awaitingCommit);
  const awaitingPush = useAgents((s) => s.awaitingPush);
  const docked = useAgents((s) => s.docked);
  const homeOpen = useAgents((s) => s.homeOpen);
  const status = useSessionsUi((s) => s.status);
  const items = useWorkItems();
  const previous = useWorkItemUi((s) => s.previous?.task ?? null);
  const { ids: dotted, current } = useAttention();
  const automatedRunFilter = useAutomations((s) => s.automatedRunFilter);
  const inline = docked !== null || homeOpen;
  // A docked session or the New Task page names itself in the tool window's header, in place of "Agents".
  useOwnToolWindowHeader(inline);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set([groupKey("archived")]));
  const [selected, setSelected] = useState<Set<string>>(() => {
    const task = sessionTask(maybeEditorService()?.activeInput?.());
    return new Set(task ? [task] : []);
  });
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  const [query, setQuery] = useState("");
  const treeRef = useRef<TreeHandle>(null);
  // Follow the active session tab, opening the archived group when it holds it.
  useEffect(
    () =>
      maybeEditorService()?.onActiveInputChange?.((input) => {
        const task = sessionTask(input);
        if (!task) return;
        setSelected((cur) => (cur.has(task) ? cur : new Set([task])));
        const all = useAgents.getState().tasks;
        const keys: string[] = all.get(task)?.status === "archived" ? [groupKey("archived")] : [];
        for (const [coordinator, members] of membersByCoordinator(all.values()).byCoordinator)
          if (members.some((m) => m.id === task)) keys.push(coordinator);
        if (keys.length)
          setCollapsed((c) => (keys.some((k) => c.has(k)) ? new Set([...c].filter((k) => !keys.includes(k))) : c));
      }),
    [],
  );
  const latestAutomated = useMemo(() => latestAutomatedTaskIds(tasks.values()), [tasks]);
  const searching = query.trim() !== "";
  const root = useProject((s) => s.project?.root);
  const external = useExternalRows(query);
  const externalById = useMemo(() => new Map(external.map((r) => [r.id, r])), [external]);
  // Swarm members list under their coordinator, not on their own.
  const swarmMembers = useMemo(() => membersByCoordinator(tasks.values()), [tasks]);
  const { roots, memberRows } = useMemo(() => {
    const waiting = new Set([...tasks.values()].filter((t) => pendingRequest(entries.get(t.id))).map((t) => t.id));
    const awaiting = awaitingMap({ awaitingCommit, awaitingPush });
    const shown = [...tasks.values()].filter((t) =>
      searching
        ? matchesSession(t, items, query)
        : automatedTaskVisible(t, unread, automatedRunFilter, latestAutomated) && !swarmMembers.nested.has(t.id),
    );
    const input: ListInput = {
      tasks: shown,
      status,
      items,
      waiting,
      awaiting,
      current,
      previous,
      query: "",
      suggestions: [],
      newPlace: "",
    };
    const groups: Node[] = sessionGroups(input).map((g) => ({
      kind: "group",
      group: g.group as PanelGroup,
      rows: g.rows,
    }));
    const archived = shown
      .filter((t) => t.status === "archived")
      .sort((a, b) => (b.updatedMs ?? 0) - (a.updatedMs ?? 0))
      .map((t) => taskRow(t, input));
    if (external.length) groups.push({ kind: "group", group: "external", rows: external });
    if (archived.length) groups.push({ kind: "group", group: "archived", rows: archived });
    // Members nest under their coordinator's row, named by their seat.
    const members = new Map<string, SessionRow[]>();
    if (!searching)
      for (const [coordinator, list] of swarmMembers.byCoordinator)
        members.set(
          coordinator,
          list.map((t) => {
            const row = taskRow(t, input);
            return t.swarm ? { ...row, title: t.swarm.member } : row;
          }),
        );
    return { roots: groups, memberRows: members };
  }, [
    external,
    tasks,
    entries,
    awaitingCommit,
    awaitingPush,
    items,
    status,
    current,
    previous,
    query,
    searching,
    unread,
    automatedRunFilter,
    latestAutomated,
    swarmMembers,
  ]);
  const nested = useMemo(() => new Set([...memberRows.values()].flat().map((r) => r.id)), [memberRows]);
  const expanded = useMemo(() => {
    const keys = roots.flatMap((r) => [
      nodeKey(r),
      ...(r.kind === "group" ? groupChildren(r.group, r.rows, tx).filter((c) => c.kind === "comparison") : []).map(
        nodeKey,
      ),
    ]);
    return new Set([...keys, ...memberRows.keys()].filter((k) => searching || !collapsed.has(k)));
  }, [roots, memberRows, collapsed, searching, tx]);
  const cancelDragRef = useRef<(() => void) | undefined>(undefined);
  const [tasksEl, setTasksEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!tasksEl) return;
    // A focused element that React removes gets no blur: a row's button, or the list behind a docked session.
    const onFocusIn = (e: FocusEvent) => {
      if (!(e.target instanceof Element && tasksEl.contains(e.target))) setFocusedTaskList(null);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      setFocusedTaskList(null);
    };
  }, [tasksEl]);
  useEffect(() => () => cancelDragRef.current?.(), []);
  const suppressClickRef = useRef(false);
  const mouseSelectingRef = useRef(false);
  const mouseSelectTimerRef = useRef<number | undefined>(undefined);
  const resetMouseSelecting = () => {
    mouseSelectingRef.current = false;
    if (mouseSelectTimerRef.current !== undefined) {
      window.clearTimeout(mouseSelectTimerRef.current);
      mouseSelectTimerRef.current = undefined;
    }
  };
  useEffect(() => resetMouseSelecting, []);
  // Dropping a session editor tab anywhere on the tool window docks it.
  const viewRef = useRef<HTMLDivElement>(null);
  const [tabOver, setTabOver] = useState(false);
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    return registerDropTarget(el, {
      accepts: (type) => type === EDITOR_TAB_MIME,
      over: (data) => setTabOver(sessionPayloadTask(data.payload) != null),
      leave: () => setTabOver(false),
      drop: (data) => {
        setTabOver(false);
        const task = sessionPayloadTask(data.payload);
        if (task) void executeAction("agents.dockTask", task);
      },
    });
  }, [loaded, error]);
  if (!loaded)
    return (
      <div className={styles.loading}>
        <Spinner />
      </div>
    );
  if (error) return <EmptyState title="Cannot load agent tasks">{error}</EmptyState>;
  // Opening any session follows the global placement preference; an external one is imported first.
  const showTask = (id: string) => {
    const ext = externalById.get(id);
    if (ext) void activateExternalSession(ext, root);
    else void executeAction("agents.openTask", id);
  };
  // A session that works in another checkout of the project: opening it goes there.
  const elsewhere = (id: string) => {
    const task = tasks.get(id);
    return !!task && worksElsewhere(task);
  };
  // Enter or double-click switches to the session: the window moves to its worktree or branch.
  const activateTask = (id: string) => {
    if (externalById.has(id)) showTask(id);
    else void executeAction("agents.switchToSession", id);
  };
  // A click or arrow key in the list opens the session but keeps focus in the list, so its
  // shortcuts (Delete) still act on the selection; Enter and double-click focus the session.
  // A session of another checkout is only selected: opening it moves the frame there, which
  // arrow keys through the list must not do. A click or Enter goes to it.
  const previewTask = (task: string) => {
    if (elsewhere(task)) return;
    if (inline) showTask(task);
    else void executeAction("agents.openTask", { task, focus: false });
  };
  const dockedTask = docked ? tasks.get(docked) : undefined;
  const dockedTitle = docked ? (dockedTask?.title ?? docked) : null;
  // Dragging a row (or the docked session's title) onto the editor opens it there.
  const dragTask = (e: ReactPointerEvent<HTMLElement>, task: string, source: HTMLElement = e.currentTarget) => {
    suppressClickRef.current = false;
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    cancelDragRef.current?.();
    cancelDragRef.current = startPointerDrag(
      e,
      source,
      { type: TASK_DRAG, payload: task },
      {
        onEnd: (dragged) => {
          suppressClickRef.current = dragged;
          cancelDragRef.current = undefined;
        },
      },
    );
  };
  // The sessions under `task` in its group, for Archive All Below.
  const tasksBelow = (task: string): AgentTask[] => {
    for (const root of roots) {
      if (root.kind !== "group") continue;
      const at = root.rows.findIndex((r) => r.id === task);
      if (at >= 0) return root.rows.slice(at + 1).flatMap((r) => (r.task ? [r.task] : []));
    }
    return [];
  };

  const sessionList = (
    <div
      ref={setTasksEl}
      className={styles.tasks}
      onPointerDownCapture={() => {
        suppressClickRef.current = false;
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if ((e.target as Element).closest("button, input, textarea, [data-tree-toggle]")) return;
        const rowEl = (e.target as Element).closest<HTMLElement>("[data-tree-key]");
        const key = rowEl?.dataset.treeKey;
        if (rowEl && key && tasks.has(key)) dragTask(e, key, rowEl);
      }}
      onMouseDownCapture={(e) => {
        if (e.button !== 0 || (e.target as Element).closest("button, input, textarea, [data-tree-toggle]")) return;
        // Macrotask fallback (not microtask): browsers flush microtasks between React's capture
        // and bubble root listeners on real user clicks, which would clear this flag too early.
        mouseSelectingRef.current = true;
        if (mouseSelectTimerRef.current !== undefined) window.clearTimeout(mouseSelectTimerRef.current);
        mouseSelectTimerRef.current = window.setTimeout(resetMouseSelecting, 0);
      }}
      onMouseDown={resetMouseSelecting}
      onKeyDownCapture={resetMouseSelecting}
      // The context-menu key / Shift+F10 opens the menu of the row the tree is on.
      onKeyDown={(e) => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
        // The search field and the row buttons keep their own menu.
        if ((e.target as Element).closest("button, input, textarea")) return;
        const lead = treeRef.current?.leadKey();
        const row = lead && e.currentTarget.querySelector(`[data-tree-key="${CSS.escape(lead)}"]`);
        if (!row) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.left + 24, clientY: r.bottom }));
      }}
      onClick={(e) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        if ((e.target as Element).closest("button, input, textarea, [data-tree-toggle]")) return;
        const key = (e.target as Element).closest<HTMLElement>("[data-tree-key]")?.dataset.treeKey;
        // A click on a session of another checkout goes to it, as a click on a tab would;
        // with Alt it only opens the chat here. Arrow keys never leave the checkout shown.
        if (key && tasks.has(key) && e.altKey && elsewhere(key))
          void executeAction("agents.openTask", { task: key, focus: false, here: true });
        else if (key && tasks.has(key) && elsewhere(key)) activateTask(key);
        else if (key && tasks.has(key)) previewTask(key);
        else if (key && externalById.has(key)) showTask(key);
        else if (key) {
          const batchId = comparisonBatchIdFromKey(key);
          if (batchId) openComparison(batchId, { focus: false });
        }
      }}
      onFocus={() =>
        setFocusedTaskList(() =>
          [...selectedRef.current].filter((id) => tasks.has(id) || comparisonBatchIdFromKey(id) !== null),
        )
      }
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Element && e.currentTarget.contains(e.relatedTarget)))
          setFocusedTaskList(null);
      }}
    >
      {(tasks.size > 0 || external.length > 0 || searching) && (
        <SearchField
          className={styles.taskSearch}
          variant="bare"
          value={query}
          onChange={setQuery}
          clearable
          placeholder={tx("Search sessions")}
          aria-label={tx("Search sessions")}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              treeRef.current?.moveSelection(e.key === "ArrowDown" ? 1 : -1);
            } else if (e.key === "Enter") {
              const lead = treeRef.current?.leadKey();
              if (lead && (tasks.has(lead) || externalById.has(lead))) {
                e.preventDefault();
                showTask(lead);
              }
            } else if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery("");
            }
          }}
        />
      )}
      <Tree<Node>
        aria-label="Agent tasks"
        handleRef={treeRef}
        roots={roots}
        getKey={nodeKey}
        getLabel={(n) => (n.kind === "group" ? tx(GROUP_LABEL[n.group]) : n.kind === "row" ? n.row.title : n.title)}
        getChildren={(n) =>
          n.kind === "group"
            ? groupChildren(n.group, n.rows, tx)
            : (n.kind === "row" ? memberRows.get(n.row.id) : n.rows)?.map((row) => ({ kind: "row", row }) as Node)
        }
        isExpandable={(n) => n.kind !== "row" || memberRows.has(n.row.id)}
        getRowHeight={(n, height) => (n.kind === "row" && hasRowLine(n.row) ? sessionRowHeight(height) : height)}
        indent={0}
        expanded={expanded}
        onExpandedChange={(_next, node, open) =>
          setCollapsed((c) => {
            const s = new Set(c);
            if (open) s.delete(nodeKey(node));
            else s.add(nodeKey(node));
            return s;
          })
        }
        selected={selected}
        onSelectionChange={(sel, lead, reason) => {
          setSelected(sel);
          notifyTaskListSelectionChanged();
          // Mouse clicks open on release (`onClick`) so starting a drag never opens the session.
          if (
            reason !== "contextMenu" &&
            !mouseSelectingRef.current &&
            !inline &&
            sel.size === 1 &&
            lead?.kind === "row" &&
            lead.row.task &&
            sel.has(lead.row.id)
          )
            previewTask(lead.row.id);
        }}
        onActivate={(n) => {
          if (n.kind === "row") activateTask(n.row.id);
          else if (n.kind === "comparison") openComparison(n.batchId);
        }}
        onContextMenu={(n, sel, e) => {
          if (n?.kind === "comparison") {
            showContextMenu(e, taskMenu(nodeTasks(n), [], { comparisonBatchId: n.batchId }));
            return;
          }
          if (n?.kind !== "row") return;
          if (n.row.external) {
            showContextMenu(e, externalMenu(n.row, root));
            return;
          }
          const selection = [...sel].flatMap((id) => {
            const task = tasks.get(id);
            return task ? [task] : [];
          });
          showContextMenu(e, taskMenu(selection, selection.length === 1 ? tasksBelow(n.row.id) : []));
        }}
        renderNode={(n) =>
          n.kind === "group" ? (
            <GroupRow label={tx(GROUP_LABEL[n.group])} count={n.rows.length} />
          ) : n.kind === "comparison" ? (
            <ComparisonRow title={n.title} tasks={nodeTasks(n)} />
          ) : (
            <span
              className={clsx(styles.sessionRow, nested.has(n.row.id) && styles.memberRow)}
              title={n.row.task?.error ?? (n.row.external?.cwd ? `${n.row.title}\n${n.row.external.cwd}` : n.row.title)}
            >
              <SessionRowBody
                row={n.row}
                dot={dotted.has(n.row.id)}
                title={
                  searching ? (
                    <HighlightedText text={n.row.title} indices={highlights(n.row.title, query)} />
                  ) : undefined
                }
              />
            </span>
          )
        }
        empty={
          searching ? (
            <div className={styles.empty}>
              <T>No matching sessions</T>
            </div>
          ) : (
            <div className={styles.empty}>
              <T>No agent tasks yet</T>
              <button type="button" className={styles.link} onClick={() => openHome()}>
                <T>New Task…</T>
              </button>
              <button type="button" className={styles.link} onClick={showImportSessions}>
                <T>Import Sessions…</T>
              </button>
            </div>
          )
        }
      />
    </div>
  );

  return (
    <div ref={viewRef} className={clsx(styles.view, tabOver && styles.dropTarget)}>
      <div className={styles.content}>
        {inline && (
          <div className={styles.docked}>
            <DockedHeader>
              {!homeOpen && docked && dockedTask ? (
                <PanelHeader task={dockedTask} onTitlePointerDown={(e) => dragTask(e, docked)} />
              ) : (
                <div className={styles.dockedBar}>
                  <IconButton icon="chevron-left" title="Back" onClick={showTaskList} />
                  <span
                    className={styles.dockedTitle}
                    title={dockedTitle ?? undefined}
                    onPointerDown={(e) => docked && dragTask(e, docked)}
                  >
                    {homeOpen ? <T>New Agent Task</T> : dockedTitle}
                  </span>
                </div>
              )}
            </DockedHeader>
            <div className={styles.dockedSession}>
              {homeOpen ? (
                <HomeEditor docked />
              ) : (
                docked && (
                  <SessionEditor
                    docked
                    input={{
                      kind: SESSION_KIND,
                      key: sessionKey(docked),
                      data: { task: docked, title: tasks.get(docked)?.title },
                    }}
                  />
                )
              )}
            </div>
          </div>
        )}
        {!inline && <div className={styles.list}>{sessionList}</div>}
      </div>
    </div>
  );
}

/**
 * Sessions (⇧⌘I, ⌥⇧N, the session widget, +): starting a session and switching to one in one
 * window. The box at the top finds a session and, with ⌘↩, starts a new one from its text. The
 * list is ordered by when each session was last worked on; click selects a row and shows its chat
 * on the right, the same chat the side chat shows, where ↩ replies. ⇧↩, ↩ in the list or a double
 * click opens the session; ⌥↩ opens only its chat; ⇥ moves to the chat. A right click or ⇧F10
 * shows the row's session menu, the Agents panel's own (`taskMenu`), and the panel's keys for
 * Rename…, Archive and Delete… act on the selected row. The window resizes from its edges, never
 * below its minimum, and opens at the size it was left at.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { AgentTask } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useGitEnabled } from "@/platform/gitEnabled";
import { useTx } from "@/platform/i18n";
import {
  bindingsFor,
  formatBinding,
  isMacHost,
  normalizeBinding,
  registerKeyClaim,
  shortcutLabel,
  strokeOf,
} from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Dialog, Icon, Select, showContextMenu, type MenuItem } from "@/ui";
import { maybeEditorService } from "@/workbench/contributions";
import { AgentBranchPicker } from "../AgentBranchPicker";
import { Composer } from "../Composer";
import { ConfigPickers } from "../ConfigPickers";
import { SubmitButton } from "../SubmitButton";
import { useAgentSettings } from "@/platform/agentSettings";
import { canSend, emptyDraft } from "../composerModel";
import { defaultTaskProject } from "../project";
import { ProviderPicker } from "../ProviderPicker";
import {
  HOME,
  NO_COMMANDS,
  draftConfig,
  refreshModels,
  refreshProviders,
  setDraftOption,
  startTask,
  updateComposer,
  updateDraft,
  useAgentCommands,
  useAgents,
} from "../store";
import { canArchive, taskMenu } from "../taskActions";
import { useProbe } from "../useProbe";
import { switchToSession } from "../sessionEnvironmentSwitch";
import { swarmListTasks, useSwarms } from "../swarm";
import { switchToWorkItem } from "../workItemSwitch";
import { useWorkItemUi, useWorkItems } from "../workItemState";
import { currentWorkItem, itemOfTask, pendingRequest } from "../workItems";
import composerStyles from "../Composer.module.css";
import { SessionDetails } from "./SessionDetails";
import { awaitingMap, useAttention } from "./attention";
import { activateExternalSession, externalMenu, useExternalRows } from "./externalSessions";
import { SessionCard } from "./SessionCard";
import { SessionChatPane } from "./SessionChatPane";
import { suggestionsFor, useBranches } from "./sessionSources";
import {
  initialRow,
  rowKind,
  sessionGroups,
  similarSession,
  type RowGroup,
  type SessionGroup,
  type SessionRow,
} from "./sessionsModel";
import {
  SESSIONS_MIN,
  clampListWidth,
  saveSessionsListWidth,
  saveSessionsWindowSize,
  sessionsListWidth,
  sessionsWindowSize,
} from "./sessionsWindow";
import { TicketPickerPopup } from "./TicketPicker";
import type { GroupUnderTicketArgs, SetTagArgs } from "./workflowActions";
import {
  branchTicket,
  recentTicketKeys,
  SESSION_TAGS,
  TAG_DETAIL,
  TAG_LABEL,
  tagOf,
  ticketOf,
  type SessionsGrouping,
  type TagFilter,
} from "./workflowModel";
import { closeSessions, useSessionsUi, useWorkStatusSync } from "./sessionsState";
import { refreshPrThreads } from "./prThreads";
import styles from "./Sessions.module.css";

const GROUP_TITLE: Record<SessionGroup, string> = {
  needs: "Needs you",
  running: "Running",
  ready: "Ready",
  ticket: "Ticket",
  noTicket: "No ticket",
  reviewGroup: "Reviews",
  suggestions: "Start from what the IDE sees",
  removed: "Worktree removed",
  external: "Not imported",
  new: "New",
  matching: "Matching sessions",
  today: "Today",
  week: "Earlier this week",
  older: "Older",
};

/** A group's title: its ticket's key and title, or what its sessions have in common. */
function groupTitle(g: RowGroup, tx: (text: string) => string): string {
  if (g.ticket) return g.ticket.title ? `${g.ticket.key} · ${g.ticket.title}` : g.ticket.key;
  if (g.name) return g.name;
  return tx(GROUP_TITLE[g.group]);
}

const GROUPING_OPTIONS: { value: SessionsGrouping; label: string }[] = [
  { value: "ticket", label: "Ticket" },
  { value: "status", label: "Recent" },
];

const TAG_FILTER_OPTIONS: { value: TagFilter; label: string }[] = [
  { value: "all", label: "All" },
  ...SESSION_TAGS.map((tag) => ({ value: tag, label: TAG_LABEL[tag] })),
];

/** Sessions' rows, in a project with a workflow: the session's tag and the ticket it is grouped under. */
function workflowMenu(task: AgentTask, tasks: Iterable<AgentTask>, pickTicket: () => void): MenuItem[] {
  const tag = tagOf(task);
  const ticket = ticketOf(task);
  const suggested = branchTicket(task);
  const keys = [...new Set([ticket, suggested, ...recentTicketKeys(tasks, task.id, 5)].filter((k) => k !== null))];
  const setTag = (next: typeof tag) => () =>
    void executeAction("agents.setSessionTag", { task: task.id, tag: next } satisfies SetTagArgs);
  const group = (key: string | null) => () =>
    void executeAction("agents.groupUnderTicket", { task: task.id, key } satisfies GroupUnderTicketArgs);
  return [
    {
      kind: "item",
      id: "tag",
      label: "Tag",
      submenu: [
        ...SESSION_TAGS.map((t): MenuItem => ({
          kind: "item",
          id: `tag:${t}`,
          label: TAG_LABEL[t],
          hint: TAG_DETAIL[t],
          checked: tag === t,
          run: setTag(t),
        })),
        { kind: "separator" },
        { kind: "item", id: "tag:none", label: "No tag", checked: tag === null, run: setTag(null) },
      ],
    },
    {
      kind: "item",
      id: "ticket",
      label: "Group under Ticket…",
      submenu: [
        ...keys.map((key): MenuItem => ({
          kind: "item",
          id: `ticket:${key}`,
          label: key,
          verbatim: true,
          hint: key === suggested ? (task.branch ?? undefined) : undefined,
          checked: key === ticket,
          run: group(key),
        })),
        ...(keys.length ? ([{ kind: "separator" }] satisfies MenuItem[]) : []),
        { kind: "item", id: "ticket:other", label: "Other Ticket…", run: pickTicket },
        ...(ticket
          ? ([{ kind: "item", id: "ticket:none", label: "Remove from Ticket", run: group(null) }] satisfies MenuItem[])
          : []),
      ],
    },
  ];
}

/** The session actions a key runs on Sessions' selected row, as the Agents panel binds them. */
const ROW_KEY_ACTIONS = ["agents.renameTask", "agents.archiveTasks", "agents.deleteTasks"] as const;
type RowKeyAction = (typeof ROW_KEY_ACTIONS)[number];

function rowKeyAction(stroke: string): RowKeyAction | undefined {
  return ROW_KEY_ACTIONS.find((id) => bindingsFor(id).some((b) => normalizeBinding(b) === stroke));
}

/** ⌘⌫, Delete: in the prompt they edit its text while there is any. */
const isDeletionStroke = (stroke: string) => /(^|\+)(Backspace|Delete)$/.test(stroke);

export function SessionsOverlay() {
  const open = useSessionsUi((s) => s.open);
  return open ? <SessionsPopup /> : null;
}

function SessionsPopup() {
  const tx = useTx();
  useWorkStatusSync();
  const promptRef = useRef<HTMLDivElement>(null);
  const draft = useAgents((s) => s.draft);
  const providers = useAgents((s) => s.providers);
  const history = useAgents((s) => s.history);
  const composer = useAgents((s) => s.composers.get(HOME)) ?? emptyDraft();
  const tasks = useAgents((s) => s.tasks);
  const unread = useAgents((s) => s.unread);
  const swarms = useSwarms((s) => s.swarms);
  // Coordinators carry their team's status, as in the Agents panel.
  const listed = useMemo(() => swarmListTasks(tasks, swarms), [tasks, swarms]);
  const entries = useAgents((s) => s.entries);
  const docked = useAgents((s) => s.docked);
  const project = useProject((s) => s.project);
  const status = useSessionsUi((s) => s.status);
  const workflowOn = useProjectWorkflow((s) => s.workflow !== null);
  const grouping = useSessionsUi((s) => s.grouping);
  const tagFilter = useSessionsUi((s) => s.tag);
  const reviewGroup = useProjectWorkflow((s) => s.workflow?.review?.group?.trim() || null);
  const [ticketFor, setTicketFor] = useState<{ task: AgentTask; anchor: Element } | null>(null);
  const wanted = useSessionsUi((s) => s.select);
  const previousItem = useWorkItemUi((s) => s.previous);
  const items = useWorkItems();
  const [root] = useState(
    () =>
      defaultTaskProject(project, maybeEditorService()?.activePath() ?? null, draft.projectRoot) ?? project?.root ?? "",
  );
  const provider = providers.find((p) => p.id === draft.provider) ?? providers[0];
  const { defaults, newTaskApprovals } = useAgentSettings();
  const config = draftConfig(provider, draft, (provider && defaults[provider.id]) || {}, newTaskApprovals);
  const selectedModel = config.find((o) => o.category === "model")?.current ?? null;
  const unavailableModel = config.some(
    (o) =>
      o.category === "model" &&
      draft.config[o.id] !== undefined &&
      !o.values.some((v) => v.value === draft.config[o.id]),
  );
  const agentCommands = useAgentCommands(provider?.id, null, provider?.commands ?? NO_COMMANDS);
  const gitOn = useGitEnabled();
  const isGit = gitOn && !project?.workspace && (project?.isGit ?? false);
  const isolation = isGit ? draft.isolation : "local";
  const branchState = useBranches(project?.workspace ? root : null, isGit);
  const base = draft.base ?? branchState?.current ?? null;
  const [suggestions] = useState(() => suggestionsFor(root, project?.workspace?.projects, tx));
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startingRef = useRef(false);

  useEffect(() => {
    void refreshProviders();
    // The PR chips' thread counts, read again each time Sessions opens.
    void refreshPrThreads(useAgents.getState().tasks.values());
  }, []);
  useEffect(() => {
    if (provider?.installed) void refreshModels(provider.id, false, selectedModel);
    // Once per agent picked, as the New Task page does on focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider?.id, provider?.installed]);

  const current = currentWorkItem(items, project?.root, docked);
  const currentTask = (docked && tasks.has(docked) ? docked : current?.tasks[0]?.id) ?? null;
  const shownBefore = useAgents((s) => s.previousTask);
  const previousTask = (shownBefore && shownBefore !== currentTask ? shownBefore : previousItem?.task) ?? null;
  const waiting = useMemo(
    () => new Set([...tasks.values()].filter((t) => pendingRequest(entries.get(t.id))).map((t) => t.id)),
    [tasks, entries],
  );
  const awaitingCommit = useAgents((s) => s.awaitingCommit);
  const awaitingPush = useAgents((s) => s.awaitingPush);
  const awaiting = useMemo(() => awaitingMap({ awaitingCommit, awaitingPush }), [awaitingCommit, awaitingPush]);
  const newPlace =
    isolation === "worktree" ? (base ? tx`new worktree from ${base}` : tx("new worktree")) : tx("main checkout");
  const external = useExternalRows(composer.text);
  const groups = useMemo(
    () => [
      ...sessionGroups({
        tasks: [...listed.values()],
        status,
        items,
        waiting,
        awaiting,
        current: currentTask,
        previous: previousTask,
        query: composer.text,
        suggestions,
        newPlace,
        grouping: workflowOn ? grouping : "status",
        tag: workflowOn ? tagFilter : "all",
        reviewGroup: workflowOn ? reviewGroup : null,
      }),
      // After the sessions of the IDE, or the ones matching the typed text.
      ...(external.length && (!workflowOn || tagFilter === "all")
        ? [{ group: "external" as const, rows: external }]
        : []),
    ],
    [
      listed,
      status,
      items,
      waiting,
      awaiting,
      currentTask,
      previousTask,
      composer.text,
      suggestions,
      newPlace,
      external,
      workflowOn,
      grouping,
      tagFilter,
      reviewGroup,
    ],
  );
  const typing = composer.text.trim() !== "";
  const [picked, setPicked] = useState<string | null>(() => initialRow(groups, wanted, previousTask));
  // Older sessions stay folded under their count, unless the one shown first is among them.
  const [olderOpen, setOlderOpen] = useState(
    () => !!picked && !!groups.find((g) => g.group === "older")?.rows.some((r) => r.id === picked),
  );
  const rows = useMemo(
    () => groups.flatMap((g) => (g.group === "older" && !olderOpen ? [] : g.rows)),
    [groups, olderOpen],
  );
  // What the header counts: sessions that need the user, running ones, and finished ones not read yet.
  const counts = useMemo(() => {
    let needs = 0;
    let running = 0;
    let finished = 0;
    for (const t of listed.values()) {
      if (t.status === "archived") continue;
      const kind = rowKind(t, status.get(t.id), waiting.has(t.id) || awaiting.has(t.id));
      if (kind === "waiting" || kind === "failed") needs++;
      else if (kind === "running") running++;
      else if (kind === "ready" && unread.has(t.id)) finished++;
    }
    return { needs, running, finished };
  }, [listed, status, waiting, awaiting, unread]);
  const [windowSize] = useState(sessionsWindowSize);
  const mainRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const [listWidth, setListWidth] = useState(sessionsListWidth);
  const listWidthRef = useRef(listWidth);
  listWidthRef.current = listWidth;
  const fitListWidth = (width: number) => clampListWidth(width, mainRef.current?.clientWidth ?? windowSize.w);
  const dragSplit = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = listWidthRef.current;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const onMove = (ev: globalThis.PointerEvent) => setListWidth(fitListWidth(start + ev.clientX - startX));
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      saveSessionsListWidth(listWidthRef.current);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };
  const splitKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    const next = fitListWidth(listWidthRef.current + (e.key === "ArrowRight" ? 16 : -16));
    setListWidth(next);
    saveSessionsListWidth(next);
  };
  // Typing selects the new session; clearing the text goes back to the default row.
  const wasTyping = useRef(typing);
  useEffect(() => {
    if (wasTyping.current === typing) return;
    wasTyping.current = typing;
    setPicked(initialRow(groups, null, previousTask));
  }, [typing, groups, previousTask]);
  // Asked for a row while open (the session widget, the status bar): select it.
  const wasWanted = useRef(wanted);
  useEffect(() => {
    if (wasWanted.current === wanted) return;
    wasWanted.current = wanted;
    if (wanted) setPicked(wanted);
    if (wanted && groups.find((g) => g.group === "older")?.rows.some((r) => r.id === wanted)) setOlderOpen(true);
  }, [wanted, groups]);
  const dotted = useAttention().ids;
  const selected = rows.find((r) => r.id === picked) ?? rows[0] ?? null;
  const similar = typing ? similarSession(groups, status) : null;
  const bodyRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  // The selected session went (deleted, archived, gone elsewhere): select the row after it, and
  // keep the focus in Sessions for the next key.
  const lastRows = useRef(rows);
  useEffect(() => {
    const before = lastRows.current;
    lastRows.current = rows;
    if (!picked || rows.some((r) => r.id === picked)) return;
    const at = before.findIndex((r) => r.id === picked);
    if (at < 0) return;
    const ids = new Set(rows.map((r) => r.id));
    const next = before.slice(at + 1).find((r) => ids.has(r.id)) ?? before.slice(0, at).findLast((r) => ids.has(r.id));
    setPicked(next?.id ?? rows[0]?.id ?? null);
    const body = bodyRef.current;
    if (body && !body.contains(document.activeElement))
      promptRef.current?.querySelector<HTMLElement>("[contenteditable]")?.focus({ preventScroll: true });
  }, [rows, picked]);

  const canStart = canSend(composer) && !!provider?.installed && !unavailableModel && !starting;
  const start = (prompt?: string) => {
    if (prompt !== undefined) updateComposer(HOME, { text: prompt });
    if (startingRef.current || !provider?.installed || unavailableModel) return;
    if (prompt === undefined && !canSend(composer)) return;
    startingRef.current = true;
    setStarting(true);
    setError(null);
    startTask(isolation, project?.workspace ? root : null, null)
      .then(closeSessions)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        startingRef.current = false;
        setStarting(false);
      });
  };
  const open = (row: SessionRow | null, chatOnly = false) => {
    if (!row) return;
    if (row.kind === "new") return start();
    if (row.kind === "suggestion") return start(row.suggestion!.prompt);
    if (row.external) {
      // It opens once imported; the Agents tool window shows it importing meanwhile.
      closeSessions();
      void activateExternalSession(row, project?.root);
      return;
    }
    const task = row.task!;
    const item = itemOfTask(items, task.id);
    closeSessions();
    // Switching sets up the session's environment (its worktree or branch, pulled); Open Chat Only doesn't.
    if (!chatOnly) void switchToSession(task.id);
    else if (item) void switchToWorkItem(item, "chat", task);
    else void executeAction("agents.openTask", { task: task.id, here: true });
  };
  const rowMenu = (row: SessionRow, at: { clientX: number; clientY: number }) => {
    setPicked(row.id);
    if (row.external) return showContextMenu(at, externalMenu(row, project?.root));
    const task = row.task;
    if (!task) return;
    const groupRows = groups.find((g) => g.rows.includes(row))?.rows ?? [];
    const below = groupRows.slice(groupRows.indexOf(row) + 1).flatMap((r) => (r.task ? [r.task] : []));
    const pickTicket = () => {
      const anchor = document.getElementById(`session-row-${row.id}`);
      if (anchor) setTicketFor({ task, anchor });
    };
    showContextMenu(
      at,
      taskMenu([task], below, {
        open: [
          { kind: "item", id: "switch", label: "Switch to Session", run: () => open(row) },
          {
            kind: "item",
            id: "chat",
            label: "Open Chat Only",
            shortcut: formatBinding("Alt+Enter"),
            run: () => open(row, true),
          },
        ],
        organize: workflowOn ? workflowMenu(task, tasks.values(), pickTicket) : undefined,
        status: status.get(task.id),
      }),
    );
  };
  /** Shift+F10 or the menu key: the selected row's menu, under it. */
  const selectedRowMenu = () => {
    const el = selected && document.getElementById(`session-row-${selected.id}`);
    if (!el || !selected) return;
    const r = el.getBoundingClientRect();
    rowMenu(selected, { clientX: r.left + 24, clientY: r.bottom });
  };
  const move = (step: number) => {
    if (!rows.length) return;
    const at = Math.max(
      0,
      rows.findIndex((r) => r.id === selected?.id),
    );
    setPicked(rows[(at + step + rows.length) % rows.length]!.id);
  };
  const completionsOpen = () => !!document.querySelector(`.${composerStyles.popup}`);
  /**
   * The Agents panel's Rename…, Archive and Delete… keys, on the selected session: in the list,
   * and in the prompt too, where ⌘⌫ and Delete edit the text while there is any.
   */
  const rowKey = (
    e: Pick<
      globalThis.KeyboardEvent,
      "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat" | "target"
    >,
  ) => {
    const task = selectedRef.current?.task;
    const stroke = strokeOf(e);
    const id = task && stroke ? rowKeyAction(stroke) : undefined;
    if (!task || !stroke || !id || !(e.target instanceof Node) || !bodyRef.current?.contains(e.target)) return null;
    // The chat beside the list keeps its own keys: ⌘⌫ there edits the reply.
    if (chatRef.current?.contains(e.target)) return null;
    if (completionsOpen()) return null;
    const inPrompt = !!promptRef.current?.contains(e.target);
    if (inPrompt && isDeletionStroke(stroke) && useAgents.getState().composers.get(HOME)?.text) return null;
    return { id, task };
  };
  const rowKeyRef = useRef(rowKey);
  rowKeyRef.current = rowKey;
  // The keymap would give these keys to other actions (⇧⌘E Recent Locations): Sessions keeps them.
  useEffect(() => registerKeyClaim((e) => !!rowKeyRef.current(e)), []);
  const runRowKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const hit = rowKey(e.nativeEvent);
    if (!hit) return false;
    e.preventDefault();
    e.stopPropagation();
    // A held key would act on each row the selection moves to.
    if (e.repeat) return true;
    const { id, task } = hit;
    if (id === "agents.renameTask") void executeAction(id, task.id);
    else if (id === "agents.archiveTasks" ? canArchive(task) : true) void executeAction(id, [task.id]);
    return true;
  };
  /** ⇥ from the box or the list: into the selected session's message box. */
  const focusChat = () => {
    const input = chatRef.current?.querySelector<HTMLElement>('[contenteditable="true"], textarea');
    if (!input) return false;
    input.focus();
    return true;
  };
  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    if (runRowKey(e)) return;
    if (!(e.target instanceof Node) || chatRef.current?.contains(e.target)) return;
    const inPrompt = !!promptRef.current?.contains(e.target);
    const inList = e.target instanceof Element && !!e.target.closest(`.${styles.list}`);
    if ((inPrompt || inList) && !completionsOpen() && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.key === "Tab" && !e.shiftKey && focusChat()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === "Enter" && e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        open(selected);
        return;
      }
    }
    if (!inPrompt || completionsOpen()) return;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      open(selected, true);
    }
  };
  // Outside the prompt (the list has the focus): the same keys.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || !(e.target instanceof Node)) return;
    if (promptRef.current?.contains(e.target) || chatRef.current?.contains(e.target)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && (e.target as HTMLElement).closest(`.${styles.list}`)) {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) start();
      else open(selected, e.altKey);
    } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      selectedRowMenu();
    }
  };
  const probe = useProbe(provider?.installed ? provider.id : null, provider?.command, true);
  const agentTitle = [provider?.name ?? tx("Agent"), probe?.version].filter(Boolean).join(" ");
  const startKey = formatBinding(isMacHost() ? "Meta+Enter" : "Ctrl+Enter");
  const shortcuts = [shortcutLabel("agents.newTask"), shortcutLabel("agents.switchWorkItem")].filter(Boolean);
  const olderCount = groups.find((g) => g.group === "older")?.rows.length ?? 0;
  const hasChat = !!selected?.task && selected.kind !== "removed";

  return (
    <Dialog
      open
      onClose={closeSessions}
      width={windowSize.w}
      resizable="both"
      minWidth={SESSIONS_MIN.w}
      minHeight={SESSIONS_MIN.h}
      initialSize={windowSize}
      onResized={(size) => {
        saveSessionsWindowSize(size);
        setListWidth((w) => fitListWidth(w));
      }}
      position="top"
      aria-label={tx("Sessions")}
      className={styles.dialog}
    >
      <div ref={bodyRef} className={styles.body} onKeyDownCapture={onKeyDownCapture} onKeyDown={onKeyDown}>
        <div className={styles.top}>
          <header className={styles.header} data-dialog-drag="">
            <span className={styles.title}>{tx("Sessions")}</span>
            <span className={styles.counts} aria-live="polite">
              {counts.needs > 0 && (
                <span className={`${styles.countChip} ${styles.countNeeds}`}>{tx`${counts.needs} need you`}</span>
              )}
              {counts.running > 0 && (
                <span className={`${styles.countChip} ${styles.countRunning}`}>{tx`${counts.running} running`}</span>
              )}
              {counts.finished > 0 && (
                <span className={`${styles.countChip} ${styles.countFinished}`}>
                  {tx`${counts.finished} finished, unread`}
                </span>
              )}
            </span>
            <span className={styles.spacer} />
            {shortcuts.length > 0 && <span className={styles.subtitle}>{shortcuts.join(" · ")}</span>}
          </header>
          <div ref={promptRef}>
            <Composer
              id={HOME}
              className={styles.composer}
              autoFocus
              placeholder={tx`Find a session, or describe a new task (${startKey} starts it)`}
              root={root}
              projectRoot={root}
              commands={agentCommands}
              history={history}
              config={config}
              onConfig={setDraftOption}
              sendWithOverride="enter"
              onSubmit={(now) => (now ? start() : open(selected))}
              onEscape={closeSessions}
              toolbar={
                <>
                  <ProviderPicker
                    className={styles.agentPicker}
                    providers={providers}
                    provider={provider}
                    title={agentTitle}
                    onChange={(id) => updateDraft({ provider: id, config: {} })}
                  />
                  <ConfigPickers key={provider?.id} config={config} onChange={setDraftOption} />
                  {isGit && (
                    <>
                      <Select
                        variant="ghost"
                        aria-label="Where it runs"
                        value={isolation}
                        options={[
                          {
                            value: "local",
                            label: tx("Main checkout"),
                            icon: "folder",
                            detail: tx("edits your files directly"),
                          },
                          {
                            value: "worktree",
                            label: tx("New worktree"),
                            icon: "branch",
                            detail: tx("away from your changes"),
                          },
                        ]}
                        renderValue={(o) => (
                          <span className={styles.whereValue}>
                            {o?.value === "worktree" ? tx("New worktree") : tx("Main checkout")}
                          </span>
                        )}
                        onChange={(next) =>
                          updateDraft({
                            isolation: next as "local" | "worktree",
                            isolationChosen: true,
                            worktreePath: null,
                          })
                        }
                      />
                      {isolation === "worktree" && branchState && branchState.branches.length > 0 && (
                        <>
                          <span className={styles.faint}>{tx("from")}</span>
                          <AgentBranchPicker
                            mode="base"
                            branches={branchState.branches}
                            value={base}
                            onSelectBase={(b) => updateDraft({ base: b === branchState.current ? null : b })}
                          />
                        </>
                      )}
                    </>
                  )}
                </>
              }
              actions={
                <SubmitButton
                  label={starting ? "Starting…" : "Start"}
                  tooltip={tx`Start (${startKey})`}
                  pending={starting}
                  disabled={!canStart}
                  onClick={() => start()}
                />
              }
            />
          </div>
          {workflowOn && (
            <div className={styles.where}>
              <span className={styles.spacer} />
              <span className={styles.faint}>{tx("Group:")}</span>
              <Select
                variant="ghost"
                aria-label="Group sessions by"
                value={grouping}
                options={GROUPING_OPTIONS}
                onChange={(next) => useSessionsUi.setState({ grouping: next })}
              />
              <span className={styles.faint}>{tx("Show:")}</span>
              <Select
                variant="ghost"
                aria-label="Show sessions tagged"
                value={tagFilter}
                options={TAG_FILTER_OPTIONS}
                onChange={(next) => useSessionsUi.setState({ tag: next })}
              />
            </div>
          )}
          {(error || (provider && !provider.installed) || unavailableModel) && (
            <p className={styles.warning} role={error ? "alert" : undefined}>
              {error ??
                (unavailableModel
                  ? tx("Choose another model before starting.")
                  : tx`${provider?.command ?? ""} was not found on PATH`)}
            </p>
          )}
        </div>
        <div ref={mainRef} className={styles.main}>
          <div
            className={styles.list}
            style={{ flexBasis: listWidth }}
            role="listbox"
            aria-label={tx("Sessions")}
            aria-activedescendant={selected ? `session-row-${selected.id}` : undefined}
            tabIndex={-1}
          >
            {groups.map((g) => {
              const folded = g.group === "older" && !olderOpen;
              return (
                <div key={`${g.group}:${g.ticket?.key ?? g.name ?? ""}`} role="group" aria-label={groupTitle(g, tx)}>
                  {g.group === "older" ? (
                    <button
                      type="button"
                      className={styles.groupFold}
                      aria-expanded={!folded}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setOlderOpen((v) => !v)}
                    >
                      <Icon name={folded ? "chevron-right" : "chevron-down"} size={12} />
                      {olderCount === 1 ? tx("Older · 1 session") : tx`Older · ${olderCount} sessions`}
                    </button>
                  ) : (
                    <div className={styles.groupTitle} aria-hidden="true" title={groupTitle(g, tx)}>
                      {groupTitle(g, tx)}
                    </div>
                  )}
                  {!folded &&
                    g.rows.map((row) => (
                      <SessionCard
                        key={row.id}
                        row={row}
                        dot={dotted.has(row.id)}
                        selected={row.id === selected?.id}
                        onSelect={() => setPicked(row.id)}
                        onOpen={(e) => open(row, e.altKey)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          rowMenu(row, e);
                        }}
                      />
                    ))}
                </div>
              );
            })}
            {!groups.length && <div className={styles.empty}>{tx("No sessions yet")}</div>}
          </div>
          <div
            className={styles.split}
            role="separator"
            aria-orientation="vertical"
            aria-label={tx("Resize the list")}
            aria-valuenow={listWidth}
            tabIndex={0}
            onPointerDown={dragSplit}
            onKeyDown={splitKey}
          />
          <div className={styles.details}>
            {selected && hasChat ? (
              <SessionChatPane
                key={selected.id}
                row={selected}
                item={itemOfTask(items, selected.task!.id)}
                paneRef={chatRef}
                onOpen={() => open(selected)}
              />
            ) : (
              selected && (
                <SessionDetails
                  key={selected.id}
                  row={selected}
                  status={selected.task ? status.get(selected.task.id) : undefined}
                  item={selected.task ? itemOfTask(items, selected.task.id) : null}
                  provider={provider}
                  config={config}
                  runsIn={isolation === "worktree" ? base : null}
                  context={maybeEditorService()?.activePath() ?? null}
                  similar={selected.kind === "new" ? similar : null}
                  starting={starting}
                  onStart={() => open(selected)}
                  onOpen={(chatOnly) => open(selected, chatOnly)}
                  onContinue={(row) => open(row)}
                />
              )
            )}
          </div>
        </div>
        <div className={styles.footer} aria-hidden="true">
          <span>
            <kbd className={styles.key}>↑↓</kbd> {tx("Select")}
          </span>
          <span>
            <kbd className={styles.key}>⇥</kbd> {tx("To the chat")}
          </span>
          <span>
            <kbd className={styles.key}>{formatBinding("Enter")}</kbd> {tx("Send or answer")}
          </span>
          <span>
            <kbd className={styles.key}>{formatBinding("Shift+Enter")}</kbd> {tx("Open session")}
          </span>
          <span>
            <kbd className={styles.key}>{startKey}</kbd> {tx("Start new task")}
          </span>
        </div>
      </div>
      {ticketFor && (
        <TicketPickerPopup
          task={ticketFor.task}
          anchor={ticketFor.anchor}
          onChoose={(key) =>
            void executeAction("agents.groupUnderTicket", {
              task: ticketFor.task.id,
              key,
            } satisfies GroupUnderTicketArgs)
          }
          onClose={() => setTicketFor(null)}
        />
      )}
    </Dialog>
  );
}

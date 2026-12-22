/**
 * The project's own sessions in the agents' list: their rows, the views the one tab has of them,
 * and who a new message of your own goes to. Kept in step with the store both ways, as the rest
 * of the feature asks it which session is shown (`docked`) and whether a new one is written.
 */
import { createElement } from "react";
import type { AgentTask } from "@/bindings";
import { useFormFactor } from "@/platform/formFactor";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { lazyComponent, type MenuItem } from "@/ui";
import {
  agentChangesInput,
  agentLiveInput,
  agentRows,
  agentSourceOf,
  registerAgentSource,
  useAgentPlace,
  type AgentRecipient,
  type AgentRow,
  type AgentSource,
  type AgentView,
  type EditorInput,
} from "@/workbench/contributions";
import { automatedTaskVisible, latestAutomatedTaskIds, useAutomations } from "../automationsModel";
import { collectBatchTasks } from "../compareModel";
import {
  AUTOMATIONS_KIND,
  CHANGES_KIND,
  COMPARE_KIND,
  OBSERVABILITY_KIND,
  STEP_KIND,
  SWARM_KIND,
  USAGE_KIND,
  compareKey,
  swarmKey,
  taskDisplayTitle,
} from "../model";
import { isPaused, usePause } from "../pause";
import { hasOwnFiles } from "../sessionArrival";
import { externalMenu } from "../sessions/externalSessions";
import { externalRows, isRemoved, type SessionRow } from "../sessions/sessionsModel";
import { useSessionsUi } from "../sessions/sessionsState";
import { dockTask, prepareHome, releaseClosedTaskCache, useAgents } from "../store";
import { useSwarms } from "../swarm";
import { taskMenu } from "../taskActions";
import {
  OWN_COPY,
  OWN_FILES,
  batchOfRow,
  compareRow,
  isExternalRow,
  isOwnRecipient,
  isOwnRow,
  sessionOfRow,
  sessionRow,
} from "./keys";
import { ownRows, sameRows } from "./ownRows";

const taskOf = (id: string | null): AgentTask | undefined =>
  id === null ? undefined : useAgents.getState().tasks.get(id);

/** Whether the factory's own rows show `task`: it works on one of its tasks, or is its Lead. */
const elsewhereListed = (task: AgentTask | undefined) => !!task?.factory && !!agentSourceOf("lead");

/** The sessions other apps recorded, as rows; the same array until what they are made of changes. */
let external: { from: readonly unknown[]; rows: SessionRow[] } | null = null;
export function externalNow(): SessionRow[] {
  const s = useAgents.getState();
  const root = useProject.getState().project?.root;
  const from = [s.external, s.importing, s.providers, root];
  if (!external || external.from.some((v, i) => v !== from[i]))
    external = {
      from,
      rows: externalRows({
        external: Array.isArray(s.external) ? s.external : [],
        importing: s.importing,
        query: "",
        root,
        providerName: (id) => s.providers.find((p) => p.id === id)?.name ?? id,
      }),
    };
  return external.rows;
}

function compute(): AgentRow[] {
  const s = useAgents.getState();
  if (!s.loaded) return [];
  const { automatedRunFilter } = useAutomations.getState();
  const latest = latestAutomatedTaskIds(s.tasks.values());
  const tasks = [...s.tasks.values()].filter(
    (t) =>
      !s.quietTasks.has(t.id) &&
      !elsewhereListed(t) &&
      (t.id === s.docked || automatedTaskVisible(t, s.unread, automatedRunFilter, latest)),
  );
  return ownRows({
    tasks,
    entries: s.entries,
    unread: s.unread,
    awaitingCommit: s.awaitingCommit,
    awaitingPush: s.awaitingPush,
    status: useSessionsUi.getState().status,
    current: s.docked,
    paused: isPaused,
    external: externalNow(),
    now: Date.now(),
  });
}

let rows: readonly AgentRow[] = [];
let stale = true;
let stopFollowing: (() => void) | null = null;
const listeners = new Set<() => void>();

function rowsNow(): readonly AgentRow[] {
  // Nobody listens: nothing says when the rows change, so they are read again each time.
  if (stale || !stopFollowing) {
    const next = compute();
    if (!sameRows(rows, next)) rows = next;
    stale = false;
  }
  return rows;
}

function changed() {
  const before = rows;
  stale = true;
  if (rowsNow() !== before) listeners.forEach((listener) => listener());
}

/** How often "12 min" and what counts as today are looked at again. */
const TICK_MS = 60_000;

const ROW_STATE = [
  "loaded",
  "tasks",
  "quietTasks",
  "entries",
  "unread",
  "awaitingCommit",
  "awaitingPush",
  "docked",
  "external",
  "importing",
  "providers",
] as const;

function follow(): () => void {
  stale = true;
  const timer = setInterval(changed, TICK_MS);
  const stops = [
    // A streamed chunk grows its entry in place and changes none of these.
    useAgents.subscribe((s, before) => {
      if (ROW_STATE.some((field) => s[field] !== before[field])) changed();
    }),
    useSessionsUi.subscribe((s, before) => {
      if (s.status !== before.status) changed();
    }),
    useAutomations.subscribe((s, before) => {
      if (s.automatedRunFilter !== before.automatedRunFilter) changed();
    }),
    usePause.subscribe(changed),
    useProject.subscribe((s, before) => {
      if (s.project !== before.project) changed();
    }),
    useAgentPlace.subscribe((s, before) => {
      if (s.sources !== before.sources) changed();
    }),
    () => clearInterval(timer),
  ];
  return () => stops.forEach((stop) => stop());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  stopFollowing ??= follow();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    stopFollowing?.();
    stopFollowing = null;
  };
}

const KINDS: ReadonlySet<string> = new Set([
  agentLiveInput("").kind,
  STEP_KIND,
  CHANGES_KIND,
  SWARM_KIND,
  COMPARE_KIND,
  USAGE_KIND,
  OBSERVABILITY_KIND,
  AUTOMATIONS_KIND,
]);

interface PageData {
  task?: string | null;
  session?: string;
  swarmId?: string;
  batchId?: string;
}

function rowOf(input: EditorInput): string | null {
  if (!KINDS.has(input.kind)) return null;
  const data = (input.data ?? {}) as PageData;
  if (input.kind === COMPARE_KIND) return data.batchId ? compareRow(data.batchId) : null;
  const session =
    input.kind === SWARM_KIND
      ? (useSwarms.getState().swarms.get(data.swarmId ?? "")?.coordinator ?? data.task)
      : (data.session ?? data.task);
  return session && !elsewhereListed(taskOf(session)) ? sessionRow(session) : null;
}

/** Whether session `task` has files of its own to look at: another checkout, still there. */
export const hasLive = (task: AgentTask | undefined): boolean =>
  !!task && hasOwnFiles(task) && !isRemoved(task, useSessionsUi.getState().status.get(task.id));

function views(key: string): AgentView[] {
  const batch = batchOfRow(key);
  if (batch !== null) {
    const title = tabTitle(key);
    return [
      {
        id: "compare",
        title: tx("Compare"),
        input: { kind: COMPARE_KIND, key: compareKey(batch), data: { batchId: batch, title } },
      },
    ];
  }
  const id = sessionOfRow(key);
  if (id === null) return [];
  const task = taskOf(id);
  const swarm = task?.swarm?.member === "coordinator" ? task.swarm.swarmId : null;
  return [
    ...(hasLive(task)
      ? [
          {
            id: "live",
            title: tx("Live"),
            input: agentLiveInput(id),
            covers: (input: EditorInput) =>
              input.kind === STEP_KIND && (input.data as PageData | undefined)?.task === id,
          },
        ]
      : []),
    { id: "changes", title: tx("Changes"), input: agentChangesInput(id) },
    ...(swarm
      ? [
          {
            id: "swarm",
            title: tx("Swarm"),
            input: {
              kind: SWARM_KIND,
              key: swarmKey(swarm),
              data: { swarmId: swarm, member: "coordinator", task: id },
            },
          },
        ]
      : []),
  ];
}

/** What a session in your own files changes is in your own files: the middle stays yours. */
function first(key: string): string | null {
  if (batchOfRow(key) !== null) return "compare";
  return hasLive(taskOf(sessionOfRow(key))) ? "live" : null;
}

function tabTitle(key: string): string {
  const batch = batchOfRow(key);
  if (batch !== null)
    return collectBatchTasks(useAgents.getState().tasks.values(), batch, true).title || tx("Model Comparison");
  if (isExternalRow(key)) return externalNow().find((r) => r.id === key)?.title ?? tx("Not imported");
  const task = taskOf(sessionOfRow(key));
  return task ? taskDisplayTitle(task) : tx("Agent Task");
}

/** The sessions listed under `id` in its group, for Archive All Below. */
function below(key: string): AgentTask[] {
  const all = agentRows();
  const at = all.findIndex((r) => r.key === key);
  if (at < 0) return [];
  return all.slice(at + 1).flatMap((r) => {
    const task = r.group === all[at]!.group && !r.parent ? taskOf(sessionOfRow(r.key)) : undefined;
    return task ? [task] : [];
  });
}

/** Going to where a session works, to edit there yourself: the one thing that moves the window. */
export const editThere = (task: AgentTask): MenuItem[] =>
  hasLive(task)
    ? [{ kind: "action", action: "agents.switchToSession", label: "Edit There", icon: "edit", arg: task.id }]
    : [];

function menu(key: string): MenuItem[] {
  const batch = batchOfRow(key);
  if (batch !== null) {
    const { attempts, judge } = collectBatchTasks(useAgents.getState().tasks.values(), batch, true);
    return taskMenu(judge ? [...attempts, judge] : attempts, [], { comparisonBatchId: batch });
  }
  if (isExternalRow(key)) {
    const row = externalNow().find((r) => r.id === key);
    return row ? externalMenu(row, useProject.getState().project?.root) : [];
  }
  const task = taskOf(sessionOfRow(key));
  return task
    ? taskMenu([task], below(key), { open: editThere(task), status: useSessionsUi.getState().status.get(task.id) })
    : [];
}

const Conversation = lazyComponent<{ row: string }>(() => import("./OwnConversation").then((m) => m.OwnConversation), {
  prefetch: true,
});
const Tools = lazyComponent<{ row: string }>(() => import("./OwnConversation").then((m) => m.OwnTools));
const ViewTools = lazyComponent<{ row: string; input: EditorInput }>(() =>
  import("./OwnConversation").then((m) => m.OwnViewTools),
);
const Badge = lazyComponent(() => import("./OwnCompose").then((m) => m.OwnBadge));
const Compose = lazyComponent(() => import("./OwnCompose").then((m) => m.OwnCompose), { prefetch: true });

/** The agent a new message goes to, as the person set it last. */
function agentName(): string {
  const { providers, draft } = useAgents.getState();
  return (providers.find((p) => p.id === draft.provider) ?? providers[0])?.name ?? tx("An agent");
}

function recipients(): AgentRecipient[] {
  const project = useProject.getState().project;
  const git = !!project && (project.isGit || !!project.workspace);
  const name = agentName();
  const own = { group: tx("On your own"), badge: createElement(Badge), Compose };
  return [
    {
      ...own,
      id: OWN_FILES,
      title: tx`${name}, in your own files`,
      detail: agentSourceOf("lead") ? tx("A chat of yours. It is not on the board.") : tx("A chat of yours."),
    },
    ...(git
      ? [
          {
            ...own,
            id: OWN_COPY,
            title: tx`${name}, in a copy of the project`,
            detail: tx("Works beside you in a worktree of its own"),
          },
        ]
      : []),
  ];
}

export const ownSource: AgentSource = {
  id: "agents",
  order: 100,
  rows: rowsNow,
  subscribe,
  owns: isOwnRow,
  home: () => null,
  takes: (input) => useFormFactor.getState().formFactor !== "phone" && KINDS.has(input.kind),
  rowOf,
  views,
  first,
  tabTitle,
  tabIcon: (key) => (batchOfRow(key) !== null ? "scale" : "toolwindow-agents"),
  onPick: (key) => {
    const id = sessionOfRow(key);
    if (id !== null) dockTask(id);
  },
  Conversation,
  Tools,
  ViewTools,
  menu,
  recipients,
};

/** The session shown for what is picked, and whether a message of your own is being written. */
function shownBy({ picked, writing }: { picked: string | null; writing: string | null }) {
  return {
    session: writing === null ? sessionOfRow(picked) : null,
    home: isOwnRecipient(writing),
  };
}

/** The pick decides what the store calls docked; a session that goes away gives up the pick. */
function keepInStep(): () => void {
  const phone = () => useFormFactor.getState().formFactor === "phone";
  const stops = [
    useAgentPlace.subscribe((place, before) => {
      if (phone() || (place.picked === before.picked && place.writing === before.writing)) return;
      const { session, home } = shownBy(place);
      const { docked, homeOpen } = useAgents.getState();
      if (session !== null) return dockTask(session);
      if (docked === null && homeOpen === home) return;
      if (home && !homeOpen) prepareHome();
      useAgents.setState({ docked: null, homeOpen: home });
      if (docked) releaseClosedTaskCache(docked);
    }),
    useAgents.subscribe((s, before) => {
      if (phone() || (s.docked === before.docked && s.homeOpen === before.homeOpen)) return;
      const place = useAgentPlace.getState();
      if (before.homeOpen && !s.homeOpen && isOwnRecipient(place.writing)) {
        useAgentPlace.setState({ writing: null });
      } else if (before.docked && !s.docked && !s.homeOpen && shownBy(place).session === before.docked) {
        useAgentPlace.setState({ picked: null });
      }
    }),
  ];
  return () => stops.forEach((stop) => stop());
}

export function activateOwnSource(): () => void {
  const stops = [registerAgentSource(ownSource), keepInStep()];
  return () => stops.forEach((stop) => stop());
}

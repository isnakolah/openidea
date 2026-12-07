/**
 * Follow mode's driver: watches the followed task's conversation and shows its work in the
 * editor (reads in the preview tab with a band, edits in a real tab, never taking focus),
 * publishes who edits which file for the editor marks, and marks the files agents changed
 * in the Project view and the editor tabs.
 */
import type { AgentEntry, AgentTask } from "@/bindings";
import { activeEditor } from "@/editor/api";
import { tx } from "@/platform/i18n";
import { maybeEditorService, setFileDecorations, type FileDecoration } from "@/workbench/contributions";
import { SESSION_KIND, isBusy } from "../model";
import { loadEntries, useAgents } from "../store";
import { isFollowing } from "./followState";
import {
  clearTasks,
  noteUserInput,
  resetFollow,
  showReadBand,
  tickFollow,
  useFollow,
  type TaskStyle,
} from "./followStore";
import {
  agentColor,
  editTargets,
  isEditTool,
  knownTools,
  lastLocation,
  newToolEvents,
  pickFollowedTask,
  readLines,
  toolPaths,
  toolRunning,
  toolTarget,
  type EditTarget,
  type ToolEvent,
} from "./model";
import { ReadBatcher } from "./readBatch";

/** How long the lines just read stay banded. */
const READ_BAND_MS = 2_000;
/** An active-tab change this soon after Follow opened a file is Follow's own. */
const NAVIGATION_SETTLE_MS = 1_500;

interface Read {
  task: string;
  path: string;
  lines: { line: number; endLine: number } | null;
}

const sameTargets = (a: ReadonlyMap<string, EditTarget>, b: ReadonlyMap<string, EditTarget>) =>
  a.size === b.size &&
  [...a].every(([path, t]) => {
    const o = b.get(path);
    return !!o && o.task === t.task && o.running === t.running && o.endedAt === t.endedAt;
  });

const sameStyles = (a: ReadonlyMap<string, TaskStyle>, b: ReadonlyMap<string, TaskStyle>) =>
  a.size === b.size && [...a].every(([id, s]) => b.get(id)?.label === s.label && b.get(id)?.color === s.color);

/** The Project view and tab marks: the agent's name after files it changed, a dot on their tabs. */
function fileMarks(
  tasks: readonly AgentTask[],
  entries: ReadonlyMap<string, AgentEntry[]>,
  changes: ReadonlyMap<string, { path: string }[]>,
  styles: ReadonlyMap<string, TaskStyle>,
): Map<string, FileDecoration> {
  const editing = new Map<string, string>();
  const changed = new Map<string, string>();
  for (const t of tasks) {
    for (const c of changes.get(t.id) ?? []) changed.set(c.path, t.id);
    for (const e of entries.get(t.id) ?? []) {
      if (e.type !== "tool" || !isEditTool(e) || e.status === "failed") continue;
      for (const path of toolPaths(e)) {
        if (toolRunning(e) && isBusy(t.status)) editing.set(path, t.id);
        else changed.set(path, t.id);
      }
    }
  }
  const out = new Map<string, FileDecoration>();
  const mark = (path: string, task: string, now: boolean) => {
    const style = styles.get(task);
    if (!style) return;
    const tooltip = now ? tx`${style.label} is editing` : tx`Changed by ${style.label}`;
    out.set(path, {
      suffix: [{ text: now ? tx`${style.label} · editing` : style.label, color: style.color }],
      tooltip,
      dot: style.color,
    });
  };
  for (const [path, task] of changed) mark(path, task, false);
  for (const [path, task] of editing) mark(path, task, true);
  return out;
}

const marksKey = (m: ReadonlyMap<string, FileDecoration>) =>
  [...m].map(([p, d]) => `${p}\u0000${d.tooltip}\u0000${d.dot}`).join("\u0001");

export function activateFollowController(): () => void {
  /** Tool calls already handled, by task. */
  const known = new Map<string, Set<string>>();
  /** When finished edit calls without an end time were first seen finished. */
  const observedEnd = new Map<string, number>();
  /** Tasks seen working while followed: the bar says Done when they stop. */
  const sawRunning = new Set<string>();
  let navigating: { path: string; until: number } | null = null;
  let lastShown: "read" | "edit" = "edit";
  let marks = "";
  let unwatchTabs: (() => void) | null = null;
  let last: {
    tasks: unknown;
    entries: unknown;
    changes: unknown;
    providers: unknown;
    docked: unknown;
  } | null = null;

  /** Opens `path` without taking focus; never moves the caret of a file the user is typing in. */
  const open = (path: string, line: number | null, preview: boolean) => {
    const editors = maybeEditorService();
    if (!editors) return;
    // The followed conversation is on screen in this tab: don't replace it.
    if (editors.activeInput?.()?.kind === SESSION_KIND) return;
    const active = activeEditor();
    const typing = active?.ctx.path === path && active.view.hasFocus;
    navigating = { path, until: Date.now() + NAVIGATION_SETTLE_MS };
    const selection = line !== null && !typing ? { selection: { line, col: 0 }, scroll: "center" as const } : {};
    void editors
      .openFile(path, { preview, focus: false, ...selection })
      .catch((e: unknown) => console.warn("follow: could not open", path, e))
      .finally(() => {
        if (navigating?.path === path) navigating.until = Date.now() + 300;
      });
  };

  const showRead = (r: Read) => {
    const f = useFollow.getState();
    if (!isFollowing(f.follow) || f.task !== r.task) return;
    lastShown = "read";
    open(r.path, r.lines?.line ?? null, true);
    if (r.lines)
      showReadBand(r.path, {
        task: r.task,
        fromLine: r.lines.line,
        toLine: r.lines.endLine,
        until: Date.now() + READ_BAND_MS,
      });
  };
  const reads = new ReadBatcher<Read>(showRead);

  const handle = (ev: ToolEvent) => {
    const target = toolTarget(ev.entry);
    if (!target) return;
    if (ev.kind === "read") {
      reads.push({ task: ev.task, path: target.path, lines: readLines(ev.entry) });
      return;
    }
    reads.cancel();
    lastShown = "edit";
    open(target.path, target.line, false);
  };

  /** Resume Following: jump to where the agent is now. */
  const jump = () => {
    const { task } = useFollow.getState();
    const s = useAgents.getState();
    const t = task ? s.tasks.get(task) : undefined;
    const entries = task ? s.entries.get(task) : undefined;
    if (!t || !entries || !isBusy(t.status)) return;
    const where = lastLocation(entries);
    if (where) open(where.path, where.line, lastShown === "read");
  };

  const watchTabs = () => {
    const editors = maybeEditorService();
    if (unwatchTabs || !editors?.onActiveInputChange) return;
    unwatchTabs = editors.onActiveInputChange((input) => {
      const now = Date.now();
      if (!input || input.kind !== "file") return;
      if (navigating && now <= navigating.until && input.path === navigating.path) return;
      noteUserInput(now);
    });
  };

  const sync = () => {
    watchTabs();
    const s = useAgents.getState();
    const f = useFollow.getState();
    const task = pickFollowedTask(s.tasks.values(), s.docked, f.task);
    if (task !== f.task) reads.cancel();
    const followed = task ? s.tasks.get(task) : undefined;
    const busy = !!followed && isBusy(followed.status);
    if (task && busy) sawRunning.add(task);
    const entries = task ? s.entries.get(task) : undefined;
    if (task && !entries && !s.entryLoads.has(task)) void loadEntries(task);
    if (task && entries && !known.has(task)) known.set(task, knownTools(entries));

    const patch: Partial<ReturnType<typeof useFollow.getState>> = {};
    if (task !== f.task) patch.task = task;
    if (busy !== f.active) patch.active = busy;
    const worked = !!task && sawRunning.has(task);
    if (worked !== f.worked) patch.worked = worked;

    const changed =
      !last ||
      last.tasks !== s.tasks ||
      last.entries !== s.entries ||
      last.changes !== s.changes ||
      last.providers !== s.providers ||
      last.docked !== s.docked;
    if (changed) {
      last = { tasks: s.tasks, entries: s.entries, changes: s.changes, providers: s.providers, docked: s.docked };
      const live = [...s.tasks.values()].filter((t) => t.status !== "archived");
      const archived = [...s.tasks.values()].filter((t) => t.status === "archived" && !f.cleared.has(t.id));
      if (archived.length) clearTasks(archived.map((t) => t.id));

      const styles = new Map<string, TaskStyle>();
      for (const t of live)
        styles.set(t.id, {
          label: s.providers.find((p) => p.id === t.provider)?.name ?? t.provider,
          color: agentColor(t.provider),
        });
      if (!sameStyles(styles, f.styles)) patch.styles = styles;

      const now = Date.now();
      const withEntries = live.flatMap((t) => {
        const list = s.entries.get(t.id);
        return list ? [{ id: t.id, entries: list }] : [];
      });
      for (const { id, entries: list } of withEntries)
        for (const e of list)
          if (e.type === "tool" && isEditTool(e) && e.status === "completed" && e.endedMs == null) {
            const key = `${id}/${e.id}`;
            if (!observedEnd.has(key)) observedEnd.set(key, now);
          }
      const targets = editTargets(withEntries, (id, tool) => observedEnd.get(`${id}/${tool}`));
      if (!sameTargets(targets, f.targets)) patch.targets = targets;

      const files = fileMarks(live, s.entries, s.changes, styles);
      const key = marksKey(files);
      if (key !== marks) {
        marks = key;
        setFileDecorations("agents", files);
      }
    }
    if (Object.keys(patch).length) useFollow.setState(patch);

    if (task && entries) {
      const set = known.get(task)!;
      const events = newToolEvents(task, entries, set);
      if (busy && isFollowing(useFollow.getState().follow)) for (const ev of events) handle(ev);
    }
  };

  let idle: ReturnType<typeof setInterval> | null = null;
  const onFollow = (next: ReturnType<typeof useFollow.getState>, prev: ReturnType<typeof useFollow.getState>) => {
    if (next.follow === prev.follow) return;
    const idlePause = next.follow.mode === "paused" && next.follow.by === "input";
    if (idlePause && idle === null) idle = setInterval(() => tickFollow(), 1_000);
    else if (!idlePause && idle !== null) {
      clearInterval(idle);
      idle = null;
    }
    if (next.follow.mode === "paused") reads.cancel();
    else if (prev.follow.mode === "paused") jump();
  };

  const unsubscribeAgents = useAgents.subscribe(sync);
  const unsubscribeFollow = useFollow.subscribe(onFollow);
  sync();
  return () => {
    unsubscribeAgents();
    unsubscribeFollow();
    unwatchTabs?.();
    reads.cancel();
    if (idle !== null) clearInterval(idle);
    setFileDecorations("agents", new Map());
    resetFollow();
  };
}

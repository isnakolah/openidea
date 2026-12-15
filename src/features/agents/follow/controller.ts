/**
 * Follow mode's driver: watches the followed task's conversation and shows what it changes in
 * the editor (each file it edits in a real tab, never taking focus, the changed lines marked
 * once the edit is done; what it reads opens nothing, but is banded in the active editor),
 * publishes who edits which file for the editor marks, and marks the files agents changed
 * in the Project view and the editor tabs.
 */
import type { AgentEntry, AgentTask } from "@/bindings";
import { commands } from "@/bindings";
import { activeEditor } from "@/editor/api";
import { call } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { tx } from "@/platform/i18n";
import {
  AGENT_FILE_DECORATIONS,
  maybeEditorService,
  setFileDecorations,
  toolWindowService,
  type FileDecoration,
} from "@/workbench/contributions";
import { SESSION_KIND, TOOL_WINDOW, isBusy } from "../model";
import { agentIcon, loadEntries, useAgents } from "../store";
import { markEdit as markInEditor } from "./editor";
import { editLine, type EditText } from "./ranges";
import { isFollowing } from "./followState";
import { clearTasks, noteUserInput, resetFollow, showReadBand, useFollow, type TaskStyle } from "./followStore";
import {
  agentColor,
  commandToolWindow,
  editTargets,
  editTexts,
  fileName,
  isEditTool,
  knownTools,
  lastEditLocation,
  newToolEvents,
  pickFollowedTask,
  readLines,
  recentEditPlaces,
  removesFile,
  runningCommand,
  toolPaths,
  toolRunning,
  toolTarget,
  type EditTarget,
  type ToolEntry,
  type ToolEvent,
} from "./model";
import { canOpen, firstOpenable } from "./navigate";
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
  a.size === b.size &&
  [...a].every(([id, s]) => b.get(id)?.label === s.label && b.get(id)?.color === s.color && b.get(id)?.icon === s.icon);

/** The Project view and tab marks: the agent's logo after files it changed, and on their tabs. */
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
      suffix: [{ text: "", icon: style.icon, label: tooltip }],
      tooltip,
      mark: style.icon,
    });
  };
  for (const [path, task] of changed) mark(path, task, false);
  for (const [path, task] of editing) mark(path, task, true);
  return out;
}

const marksKey = (m: ReadonlyMap<string, FileDecoration>) =>
  [...m].map(([p, d]) => `${p}\u0000${d.tooltip}\u0000${d.mark}`).join("\u0001");

/** The file the followed agent changed last in this turn while it works and is followed: its caret rests there. */
function caretPathOf(task: string | null, busy: boolean, entries: readonly AgentEntry[] | undefined): string | null {
  if (!task || !busy || !entries || !isFollowing(useFollow.getState().follow)) return null;
  return lastEditLocation(entries)?.path ?? null;
}

/** Reveals where the followed task's edit lands before it lands (`McpUiRequest::StageCall`); set while active. */
let revealStaged: ((task: string, path: string, line: number | null) => Promise<void>) | null = null;

/** The window follows `task` in the editor: open `path` at `line` (0-based) without focus, and settle once shown. */
export function revealStagedEdit(task: string, path: string, line: number | null): Promise<void> {
  return revealStaged?.(task, path, line) ?? Promise.resolve();
}

/** The task whose edits this window reveals before they land: followed, in the editor view, on screen. */
export function revealingTask(): string | null {
  const f = useFollow.getState();
  const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
  return f.task && isFollowing(f.follow) && f.view === "editor" && visible ? f.task : null;
}

export function activateFollowController(): () => void {
  /** Tool calls already handled, by task. */
  const known = new Map<string, Set<string>>();
  /** When finished edit calls without an end time were first seen finished. */
  const observedEnd = new Map<string, number>();
  /** Tasks seen working while followed: the bar says Done when they stop. */
  const sawRunning = new Set<string>();
  let navigating: { path: string; until: number } | null = null;
  /** Counts Follow's navigations: a later one supersedes one still checking whether its file opens. */
  let navigation = 0;
  /**
   * Edit calls of the followed task shown while they ran: their lines are marked once they finish.
   * `retry`: the navigation that couldn't open the file yet (the edit creates it); it opens once
   * the edit is done, unless Follow has gone elsewhere since.
   */
  const pendingEdits = new Map<string, { task: string; path: string; line: number | null; retry: number | null }>();
  let marks = "";
  let unwatchTabs: (() => void) | null = null;
  let last: {
    tasks: unknown;
    entries: unknown;
    changes: unknown;
    providers: unknown;
    docked: unknown;
  } | null = null;

  /**
   * Opens `path` without taking focus, only if it can be opened (see `canOpen`): Follow skips what
   * it can't show and keeps following. Never moves the caret of a file the user is typing in.
   * Resolves whether it opened; not when a later navigation or the user took over meanwhile.
   */
  const open = async (path: string, line: number | null, preview: boolean): Promise<boolean> => {
    const editors = maybeEditorService();
    // The followed conversation is on screen in this tab: don't replace it.
    if (!editors || editors.activeInput?.()?.kind === SESSION_KIND) return false;
    const ticket = ++navigation;
    if (!(await canOpen(path)) || ticket !== navigation || !isFollowing(useFollow.getState().follow)) return false;
    const active = activeEditor();
    const typing = active?.ctx.path === path && active.view.hasFocus;
    navigating = { path, until: Date.now() + NAVIGATION_SETTLE_MS };
    // Centred when off screen, left where it is when already in view.
    const selection = line !== null && !typing ? { selection: { line, col: 0 }, scroll: "visible" as const } : {};
    try {
      await editors.openFile(path, { preview, focus: false, external: false, ...selection });
      return true;
    } catch (e) {
      console.warn("follow: could not open", path, e);
      return false;
    } finally {
      if (navigating?.path === path) navigating.until = Date.now() + 300;
    }
  };
  // Stage before execute: the edit the followed agent is about to make, shown before it lands.
  revealStaged = async (task, path, line) => {
    const f = useFollow.getState();
    if (!isFollowing(f.follow) || f.task !== task || f.view !== "editor") return;
    reads.cancel();
    await open(path, line, false);
  };

  /** A read opens nothing: only the file already in front of the user bands the lines read. */
  const showRead = (r: Read) => {
    const f = useFollow.getState();
    if (!isFollowing(f.follow) || f.task !== r.task || activeEditor()?.ctx.path !== r.path) return;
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
    const { entry } = ev;
    // As a diff, an edit shows once it is done; in the editor, from its start. A file being
    // deleted isn't opened: there will be nothing to show.
    const shows = useFollow.getState().view === "editor" && !removesFile(entry);
    const opening = shows ? open(target.path, target.line, false) : null;
    if (entry.status === "completed") {
      void markEdit(ev.task, target.path, entry);
      return;
    }
    const pending = { task: ev.task, path: target.path, line: target.line, retry: opening ? navigation : null };
    pendingEdits.set(entry.id, pending);
    void opening?.then((opened) => {
      if (opened) pending.retry = null;
    });
  };

  /**
   * The file as a unified diff against the turn's start, in the preview tab, scrolled to the
   * edit just made; never taking focus.
   */
  const showDiff = async (task: string, path: string, edits: readonly EditText[]) => {
    const editors = maybeEditorService();
    if (!editors) return;
    const [base, now] = await Promise.all([
      call(commands.agentBaseText(task, path, "lastTurn")).catch(() => undefined),
      call(commands.fsReadText(path)).catch(() => null),
    ]);
    const f = useFollow.getState();
    // `now` null: deleted, a folder or unreadable, nothing to show.
    if (base === undefined || now === null || !isFollowing(f.follow) || f.task !== task) return;
    // The followed conversation is on screen in this tab: don't replace it.
    if (editors.activeInput?.()?.kind === SESSION_KIND) return;
    const line = editLine(now, edits);
    const name = fileName(path);
    void editors
      .openInput(
        {
          kind: "diff",
          key: `agent-follow:${path}`,
          path,
          data: {
            path,
            // `null`: the turn created the file.
            left: { type: "text", text: base ?? "", label: tx("Before this turn"), absent: base === null },
            right: { type: "file", path, label: tx("Now") },
            mode: "unified",
            ...(line === null ? {} : { line }),
            title: tx`${name}: agent changes`,
          },
        },
        { preview: true, focus: false },
      )
      .catch((e: unknown) => console.warn("follow: could not show the diff of", path, e));
  };

  /**
   * The edit to `path` is done: its editor marks exactly the lines it wrote (from the texts
   * the agent's tool call carries), or without them every line the turn changed so far.
   */
  const markEdit = async (task: string, path: string, entry: ToolEntry) => {
    const edits = editTexts(entry, path);
    if (useFollow.getState().view === "diff") void showDiff(task, path, edits);
    if (edits.length) return markInEditor(path, task, { edits });
    const base = await call(commands.agentBaseText(task, path, "lastTurn")).catch(() => undefined);
    // `null`: the turn created the file, so all of it is new.
    if (base !== undefined) markInEditor(path, task, { base: base ?? "" });
  };

  /** Marks the edits shown while running that have finished since. */
  const finishEdits = (entries: readonly AgentEntry[]) => {
    if (!pendingEdits.size) return;
    for (const e of entries) {
      const pending = e.type === "tool" ? pendingEdits.get(e.id) : undefined;
      if (!pending || e.type !== "tool" || toolRunning(e)) continue;
      pendingEdits.delete(e.id);
      if (e.status !== "completed") continue;
      void markEdit(pending.task, pending.path, e);
      // The file it created opens now, if Follow hasn't moved on.
      if (pending.retry === navigation && useFollow.getState().view === "editor")
        void open(pending.path, pending.line, false);
    }
  };

  /**
   * Follow Again: where the agent is now. The tool window of the command it runs, or the file
   * it changed last in this turn that still opens, if any.
   */
  const jump = () => {
    const { task } = useFollow.getState();
    const s = useAgents.getState();
    const t = task ? s.tasks.get(task) : undefined;
    const entries = task ? s.entries.get(task) : undefined;
    if (!t || !entries || !isBusy(t.status)) return;
    const command = runningCommand(entries);
    if (command) {
      toolWindowService().show(commandToolWindow(command), false);
      return;
    }
    const places = recentEditPlaces(entries);
    if (!places.length) return;
    const at = navigation;
    void firstOpenable(places.map((p) => p.path)).then((path) => {
      const where = places.find((p) => p.path === path);
      // Nothing opens, or the agent's next edit got there first.
      if (!where || at !== navigation || !isFollowing(useFollow.getState().follow)) return;
      if (useFollow.getState().view === "diff") void showDiff(task!, where.path, []);
      else void open(where.path, where.line, false);
    });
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
    const task = pickFollowedTask(s.tasks.values(), s.docked, f.task, useProject.getState().project?.root ?? null);
    if (task !== f.task) {
      reads.cancel();
      pendingEdits.clear();
    }
    const followed = task ? s.tasks.get(task) : undefined;
    const busy = !!followed && isBusy(followed.status);
    if (task && busy) sawRunning.add(task);
    const entries = task ? s.entries.get(task) : undefined;
    if (task && !entries && !s.entryLoads.has(task)) void loadEntries(task);
    if (task && entries && !known.has(task)) known.set(task, knownTools(entries));

    const patch: Partial<ReturnType<typeof useFollow.getState>> = {};
    if (task !== f.task) {
      patch.task = task;
      patch.changeAt = null;
    }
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
          icon: agentIcon(t.provider, s.providers),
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
        setFileDecorations(AGENT_FILE_DECORATIONS, files);
      }
    }
    const caretPath = caretPathOf(task, busy, entries);
    if (caretPath !== f.caretPath) patch.caretPath = caretPath;
    if (Object.keys(patch).length) useFollow.setState(patch);

    if (task && entries) {
      const set = known.get(task)!;
      const events = newToolEvents(task, entries, set);
      if (busy && isFollowing(useFollow.getState().follow)) for (const ev of events) handle(ev);
      finishEdits(entries);
    }
  };

  const onFollow = (next: ReturnType<typeof useFollow.getState>, prev: ReturnType<typeof useFollow.getState>) => {
    if (next.follow === prev.follow) return;
    const s = useAgents.getState();
    const followed = next.task ? s.tasks.get(next.task) : undefined;
    const caretPath = caretPathOf(next.task, !!followed && isBusy(followed.status), s.entries.get(next.task ?? ""));
    if (caretPath !== next.caretPath) useFollow.setState({ caretPath });
    if (next.follow.mode === "paused") reads.cancel();
    else if (prev.follow.mode === "paused") {
      if (next.changeAt !== null) useFollow.setState({ changeAt: null });
      jump();
    }
  };

  /** A click, or a key typed without a shortcut modifier, in a tool window other than Agents takes over. */
  const onToolWindowInput = (event: Event) => {
    if (!event.isTrusted) return;
    if (event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey || event.altKey)) return;
    const target = event.target instanceof Element ? event.target : null;
    const id = target?.closest("[data-toolwindow]")?.getAttribute("data-toolwindow");
    if (id && id !== TOOL_WINDOW) noteUserInput();
  };
  const inputEvents = ["pointerdown", "keydown"] as const;
  for (const type of inputEvents)
    document.addEventListener(type, onToolWindowInput, {
      capture: true,
      passive: true,
    });

  // The host waits briefly for this window to reveal an edit only while it follows that task.
  let reported: string | null | undefined;
  const report = () => {
    const task = revealingTask();
    if (task === reported) return;
    reported = task;
    void call(commands.agentRevealEdits(task)).catch(() => undefined);
  };
  const unsubscribeReveal = useFollow.subscribe(report);
  document.addEventListener("visibilitychange", report);
  report();

  const unsubscribeAgents = useAgents.subscribe(sync);
  const unsubscribeFollow = useFollow.subscribe(onFollow);
  sync();
  return () => {
    revealStaged = null;
    unsubscribeReveal();
    document.removeEventListener("visibilitychange", report);
    if (reported) void call(commands.agentRevealEdits(null)).catch(() => undefined);
    unsubscribeAgents();
    unsubscribeFollow();
    unwatchTabs?.();
    reads.cancel();
    for (const type of inputEvents) document.removeEventListener(type, onToolWindowInput, { capture: true });
    setFileDecorations(AGENT_FILE_DECORATIONS, new Map());
    resetFollow();
  };
}

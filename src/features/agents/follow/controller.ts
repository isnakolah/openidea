/**
 * Follow mode's driver: turns the followed task's conversation into steps for the pacer, keeps
 * each step's file as it left it, notices when the user looks away or works in a file, publishes
 * who edits which file for the editor marks, and marks the files agents changed in the Project
 * view and the editor tabs.
 */
import type { AgentEntry, AgentTask } from "@/bindings";
import { commands } from "@/bindings";
import { activeEditor } from "@/editor/api";
import { setAgentGuide } from "@/platform/agentReveal";
import { call } from "@/platform/ipc";
import { isSameOrInside } from "@/platform/paths";
import { useProject } from "@/platform/project";
import { useYours } from "@/platform/yours";
import { tx } from "@/platform/i18n";
import {
  AGENT_FILE_DECORATIONS,
  maybeEditorService,
  setFileDecorations,
  setStageFrame,
  useStage,
  type FileDecoration,
} from "@/workbench/contributions";
import { claimFile, giveBackAll, isYours, noteLedFile, shareYours } from "../lead";
import { TOOL_WINDOW, isBusy } from "../model";
import { canPause, isPaused, usePause } from "../pause";
import { agentIcon, loadEntries, useAgents } from "../store";
import { markEdit as markInEditor, setTypingWatch } from "./editor";
import { AWAY, FOLLOWING, isFollowing } from "./followState";
import {
  atLatest,
  clearTasks,
  goesAlong,
  holdStep,
  isInPlace,
  lookAway,
  resetFollow,
  showReadBand,
  useFollow,
  type Reading,
  type TaskStyle,
} from "./followStore";
import {
  agentColor,
  editTargets,
  editTexts,
  fileName,
  isEditTool,
  knownTools,
  lastEditLocation,
  newToolEvents,
  pickFollowedTask,
  readLines,
  removesFile,
  toolPaths,
  toolRunning,
  toolTarget,
  type EditTarget,
  type ToolEntry,
  type ToolEvent,
} from "./model";
import { currentStep, goToStep, readyForNext, setLeading, stopPacer, tick } from "./pacer";
import { ReadBatcher } from "./readBatch";
import { followTheTeam } from "./who";
import { frameStep, isOwnMove, openQuietly, resetShowing, showStep } from "./showStep";
import { sessionSteps } from "./sessionSteps";
import { clearSnapshots, keepSnapshot } from "./snapshots";
import { stepOfCall, type Step, type StepPlace } from "./steps";

/** Step `id` needs no more time: what comes next shows at once. */
const wasRead = (id: string | null): Reading | null => (id === null ? null : { id, total: 0, left: 0, since: null });

/** How long the lines just read stay banded. */
const READ_BAND_MS = 2_000;

/** Where the user stood among a session's steps when its Live view went out of sight. */
interface Place {
  at: string;
  furthest: string | null;
  held: boolean;
}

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

/** Reveals where the followed task's edit lands before it lands (`McpUiRequest::StageCall`). */
export async function revealStagedEdit(task: string, path: string, line: number | null): Promise<void> {
  if (revealingTask() === task) await openQuietly(path, line);
}

/**
 * The task whose edits this window shows in its editors as they land: the user is with it and has
 * read what came before. None for a session in its Live view, which opens no editors.
 */
export function revealingTask(): string | null {
  const f = useFollow.getState();
  return f.task && f.active && !isInPlace(f) && readyForNext(f) ? f.task : null;
}

/** Resolves once the user is at the step of `task` at `place`; at once when Follow doesn't show the task. */
export function untilStep(task: string, place: StepPlace): Promise<void> {
  const there = (f: ReturnType<typeof useFollow.getState>) =>
    f.task !== task || !f.open || f.steps.find((s) => s.id === f.at)?.place === place;
  if (there(useFollow.getState())) return Promise.resolve();
  return new Promise((resolve) => {
    const off = useFollow.subscribe((f) => {
      if (!there(f)) return;
      off();
      resolve();
    });
  });
}

const turnsOf = (entries: readonly AgentEntry[]) => entries.filter((e) => e.type === "user" && !e.steered).length;

export function activateFollowController(): () => void {
  /** Tool calls already handled, by task. */
  const known = new Map<string, Set<string>>();
  /** When finished edit calls without an end time were first seen finished. */
  const observedEnd = new Map<string, number>();
  /** Edit calls of the followed task seen running, or new: their lines are marked once they finish. */
  const pendingEdits = new Set<string>();
  let turns = 0;
  /** The followed task's conversation has been read in. */
  let loaded = false;
  /** When the followed task began to be followed. */
  let since = 0;
  /** What was followed before a Live view took over. */
  let before: string | null = null;
  const left = new Map<string, Place>();
  /** Where the user worked last: "editor" or a tool window. */
  let workingIn = "editor";
  let marks = "";
  let unwatchTabs: (() => void) | null = null;
  let last: {
    tasks: unknown;
    entries: unknown;
    changes: unknown;
    providers: unknown;
    docked: unknown;
  } | null = null;

  /** A read opens nothing: only the file already in front of the user bands the lines read. */
  const reads = new ReadBatcher<Read>((r) => {
    const f = useFollow.getState();
    if (!atLatest(f) || !isFollowing(f.follow) || f.task !== r.task || activeEditor()?.ctx.path !== r.path) return;
    if (r.lines)
      showReadBand(r.path, {
        task: r.task,
        fromLine: r.lines.line,
        toLine: r.lines.endLine,
        until: Date.now() + READ_BAND_MS,
      });
  });

  const handle = (ev: ToolEvent) => {
    if (ev.kind === "edit") {
      reads.cancel();
      pendingEdits.add(ev.entry.id);
      return;
    }
    const target = toolTarget(ev.entry);
    if (target) reads.push({ task: ev.task, path: target.path, lines: readLines(ev.entry) });
  };

  /**
   * The edit to `path` is done: its editor marks exactly the lines it wrote (from the texts
   * the agent's tool call carries), or without them every line the turn changed so far.
   */
  const markEdit = async (task: string, path: string, entry: ToolEntry) => {
    const edits = editTexts(entry, path);
    if (edits.length) return markInEditor(path, task, { edits });
    const base = await call(commands.agentBaseText(task, path, "lastTurn")).catch(() => undefined);
    // `null`: the turn created the file, so all of it is new.
    if (base !== undefined) markInEditor(path, task, { base: base ?? "" });
  };

  /** Marks the edits that have finished since, and keeps their files as they are now. */
  const finishEdits = (task: string, entries: readonly AgentEntry[], steps: readonly Step[]) => {
    if (!pendingEdits.size) return;
    for (const e of entries) {
      if (e.type !== "tool" || !pendingEdits.has(e.id) || toolRunning(e)) continue;
      pendingEdits.delete(e.id);
      const target = toolTarget(e);
      if (e.status !== "completed" || !target || removesFile(e)) continue;
      void markEdit(task, target.path, e);
      const step = stepOfCall(steps, e.id);
      // Done while another task was followed: its file may have moved on since.
      if (!step || (e.endedMs ?? since) < since) continue;
      void keepSnapshot(task, step).then(() => {
        // Shown while it ran: now with what it changed lit.
        const f = useFollow.getState();
        const shown = f.steps.find((s) => s.id === step.id);
        if (f.at === step.id && shown && isFollowing(f.follow)) void showStep(shown);
      });
    }
  };

  const watchTabs = () => {
    const editors = maybeEditorService();
    if (unwatchTabs || !editors?.onActiveInputChange) return;
    unwatchTabs = editors.onActiveInputChange((input, source) => {
      if (!input || source === "restore" || isOwnMove(input)) return;
      const f = useFollow.getState();
      // Its steps turn in their own view, whatever the other tabs show.
      if (isInPlace(f)) return;
      const step = currentStep(f);
      // Back on the file of the step they left: they are with it again, at leisure.
      if (f.on && !isFollowing(f.follow) && step?.place === "code" && input.kind === "file" && input.path === step.path)
        return goToStep(step.id, true);
      lookAway(input.path ? fileName(input.path) : null);
    });
  };

  /** Stands at the last step of `task`, or in its Live view where the user was reading there. */
  const stand = (task: string | null, steps: readonly Step[], busy: boolean) => {
    const placed = task !== null && useFollow.getState().inPlace === task;
    const own = placed ? left.get(task) : undefined;
    const place = own && steps.some((s) => s.id === own.at) ? own : null;
    const latest = steps.at(-1)?.id ?? null;
    const at = place?.at ?? latest;
    const along = placed || useFollow.getState().on;
    if (placed && steps.length) left.delete(task);
    useFollow.setState({
      task,
      steps,
      at,
      furthest: place ? place.furthest : at,
      held: place?.held ?? false,
      reading: at === latest ? wasRead(at) : null,
      follow: along ? FOLLOWING : AWAY,
      open: !!at && along && (busy || placed),
      opened: null,
    });
  };

  /** Another task, or none: what it did so far counts as read. */
  const follow = (task: string | null, steps: readonly Step[], busy: boolean) => {
    reads.cancel();
    pendingEdits.clear();
    since = Date.now();
    stopPacer();
    resetShowing();
    stand(task, steps, busy);
  };

  /** `current`: the task to stay with while nothing else is chosen. */
  const sync = (current = useFollow.getState().task) => {
    watchTabs();
    const s = useAgents.getState();
    const f = useFollow.getState();
    if (f.picked && last && s.docked && last.docked !== s.docked) useFollow.setState({ picked: null });
    const { picked, inPlace } = useFollow.getState();
    const chosen = picked && s.tasks.has(picked) ? picked : s.docked;
    const root = useProject.getState().project?.root ?? null;
    const task = pickFollowedTask(s.tasks.values(), chosen, current, root, inPlace);
    const followed = task ? s.tasks.get(task) : undefined;
    const busy = !!followed && isBusy(followed.status);
    const entries = task ? s.entries.get(task) : undefined;
    if (task && !entries && !s.entryLoads.has(task)) void loadEntries(task);
    if (task && entries && !known.has(task)) known.set(task, knownTools(entries));

    const changed =
      !last ||
      last.tasks !== s.tasks ||
      last.entries !== s.entries ||
      last.changes !== s.changes ||
      last.providers !== s.providers ||
      last.docked !== s.docked;
    const moved = !last || last.entries !== s.entries;
    const steps = task ? sessionSteps(task, s) : [];
    const patch: Partial<ReturnType<typeof useFollow.getState>> = {};
    if (task !== f.task || (task && entries && !loaded)) {
      loaded = !!entries;
      turns = turnsOf(entries ?? []);
      follow(task, steps, busy);
    } else if (task && (moved || steps !== f.steps)) {
      patch.steps = steps;
      const now = turnsOf(entries ?? []);
      if (now > turns) {
        // A new message: what came before it is read, and whoever follows is with the agent again.
        const before = steps.findLast((x) => x.turn < now)?.id ?? null;
        Object.assign(patch, {
          at: before,
          furthest: before,
          held: false,
          reading: wasRead(before),
          open: false,
          opened: null,
        });
        patch.follow = goesAlong(f) ? FOLLOWING : AWAY;
      } else if (f.at !== null && !steps.some((x) => x.id === f.at)) {
        // The step shown turned out to be none (its call failed): the one before it.
        const i = f.steps.findIndex((x) => x.id === f.at);
        patch.at = steps[Math.min(i, steps.length) - 1]?.id ?? null;
      }
      turns = now;
      if (goesAlong(f)) {
        if (busy && steps.length > f.steps.length) patch.open = true;
      } else if (!(patch.open ?? f.open)) {
        // Nobody follows: there is nothing to catch up with.
        const newest = steps.at(-1)?.id ?? null;
        Object.assign(patch, { at: newest, furthest: newest });
      }
    }
    if (busy !== f.active) patch.active = busy;
    // The turn is over, of the task followed or of one the user went on from.
    const over = (id: string) => (id === task ? !busy && f.active : !isBusy(s.tasks.get(id)?.status ?? "ready"));
    for (const id of new Set(useYours.getState().items.map((i) => i.task)))
      if (id !== null && over(id)) giveBackAll(id);

    if (changed) {
      last = { tasks: s.tasks, entries: s.entries, changes: s.changes, providers: s.providers, docked: s.docked };
      const live = [...s.tasks.values()].filter((t) => t.status !== "archived");
      const archived = [...s.tasks.values()].filter((t) => t.status === "archived" && !f.cleared.has(t.id));
      if (archived.length) clearTasks(archived.map((t) => t.id));

      const styles = new Map<string, TaskStyle>();
      for (const t of live) {
        // A task that names no agent keeps the neutral style (`taskStyle`).
        if (!t.provider) continue;
        styles.set(t.id, {
          label: s.providers.find((p) => p.id === t.provider)?.name ?? t.provider,
          color: agentColor(t.provider),
          icon: agentIcon(t.provider, s.providers),
        });
      }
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
      const events = newToolEvents(task, entries, known.get(task)!);
      if (busy) for (const ev of events) handle(ev);
      finishEdits(task, entries, useFollow.getState().steps);
    }
    // A build's window shows its answer: again once it has one.
    const now = currentStep();
    const was = f.steps.find((x) => x.id === now?.id);
    if (now?.place === "build" && was?.running && !now.running && isFollowing(useFollow.getState().follow))
      void showStep(now);
    tick();
  };

  /**
   * A Live view took over, or the last one went: the work in the window stays as it is. Whoever
   * leaves one went to something of their own, so nothing opens over it until they ask.
   */
  const onPlace = (next: ReturnType<typeof useFollow.getState>, prev: ReturnType<typeof useFollow.getState>) => {
    if (prev.inPlace === null) before = prev.task;
    if (prev.task && prev.at && (prev.held || prev.pace === "manual"))
      left.set(prev.task, { at: prev.at, furthest: prev.furthest, held: prev.held });
    stopPacer();
    resetShowing();
    if (next.inPlace === null) {
      useFollow.setState({ follow: AWAY, held: false, open: false, opened: null });
      sync(before);
      leavePlace();
    } else {
      sync();
      const f = useFollow.getState();
      if (isInPlace(f) && f.task === prev.task) stand(f.task, f.steps, f.active);
    }
    frame(useFollow.getState());
    tick();
  };

  const leavePlace = () => {
    const f = useFollow.getState();
    if (!f.on) return useFollow.setState({ follow: AWAY, open: false });
    if (!f.task || !f.active) return useFollow.setState({ follow: FOLLOWING, open: false });
    const input = maybeEditorService()?.activeInput?.();
    const step = currentStep(f);
    if (step?.place === "code" && input?.kind === "file" && input.path === step.path)
      return useFollow.setState({ follow: FOLLOWING, held: true, open: true });
    useFollow.setState({ follow: AWAY, open: false, opened: input?.path ? fileName(input.path) : null });
  };

  const onFollow = (next: ReturnType<typeof useFollow.getState>, prev: ReturnType<typeof useFollow.getState>) => {
    if (next.inPlace !== prev.inPlace) return onPlace(next, prev);
    if (next.picked !== prev.picked) {
      sync();
      return frame(useFollow.getState());
    }
    if (prev.on && !next.on && !isInPlace(next)) {
      stopPacer();
      resetShowing();
    }
    // The session they chose is done and read: the Lead again, where there is one.
    if (prev.open && !next.open && next.on && next.picked && !next.active && followTheTeam()) return;
    if (next.follow !== prev.follow) {
      const s = useAgents.getState();
      const followed = next.task ? s.tasks.get(next.task) : undefined;
      const caretPath = caretPathOf(next.task, !!followed && isBusy(followed.status), s.entries.get(next.task ?? ""));
      if (caretPath !== next.caretPath) useFollow.setState({ caretPath });
      if (!isFollowing(next.follow)) reads.cancel();
    }
    frame(next);
    if (next.follow !== prev.follow || next.held !== prev.held || next.pace !== prev.pace) tick();
  };

  /** Where someone works now: the agent's step while the user is with it, the user's place while they lead. */
  const frame = (f: ReturnType<typeof useFollow.getState>) => {
    if (isInPlace(f)) return setStageFrame(null);
    if (f.task && isPaused(f.task) && f.active) return setStageFrame({ panel: workingIn, who: "you" });
    const step = currentStep(f);
    const shown = step && f.open && isFollowing(f.follow) ? step : null;
    // The file the step shows is the user's while they type in it.
    if (shown?.place === "code" && f.active && isYours(shown.path!))
      return setStageFrame({ panel: "editor", who: "you" });
    frameStep(shown);
  };

  /** Working in the window a step shows in holds the step; anywhere, it is where the user leads. */
  const onInput = (event: Event) => {
    if (!event.isTrusted) return;
    if (event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey || event.altKey)) return;
    const target = event.target instanceof Element ? event.target : null;
    const id = target?.closest("[data-toolwindow]")?.getAttribute("data-toolwindow") ?? null;
    if (id === TOOL_WINDOW || (!id && !target?.closest("[data-editor-area], .cm-editor"))) return;
    if (id && useStage.getState().frame?.panel === id) holdStep();
    if (workingIn !== (id ?? "editor")) {
      workingIn = id ?? "editor";
      frame(useFollow.getState());
    }
  };
  const inputEvents = ["pointerdown", "keydown", "wheel"] as const;
  for (const type of inputEvents) document.addEventListener(type, onInput, { capture: true, passive: true });

  /** Typing in a file while the agent works makes it the user's: the agent works around it. */
  setTypingWatch((path) => {
    const f = useFollow.getState();
    const { tasks, docked } = useAgents.getState();
    const root = useProject.getState().project?.root ?? null;
    // The one in its Live view may work in another checkout: this file is then of the one working here.
    const elsewhere = f.task !== null && isInPlace(f) && !isSameOrInside(path, tasks.get(f.task)?.cwd ?? "");
    const task = elsewhere ? pickFollowedTask(tasks.values(), docked, before, root) : f.task;
    if (!task || !(elsewhere ? isBusy(tasks.get(task)?.status ?? "ready") : f.active)) return;
    if (isPaused(task)) return noteLedFile(task, path);
    if (canPause(useAgents.getState().tasks.get(task))) claimFile(task, path);
  });
  setLeading(() => isPaused(useFollow.getState().task));
  setAgentGuide(() => {
    const f = useFollow.getState();
    if (f.task !== null && f.active) return true;
    // Not followed, an agent opens nothing in front of the user.
    return !f.on && [...useAgents.getState().tasks.values()].some((t) => isBusy(t.status));
  });
  const offYours = shareYours();
  const offYoursFrame = useYours.subscribe(() => frame(useFollow.getState()));
  const offPause = usePause.subscribe(() => {
    frame(useFollow.getState());
    tick();
  });

  // The host waits briefly for this window to reveal an edit only while it shows them as they land.
  let reported: string | null | undefined;
  const report = () => {
    const task = revealingTask();
    if (task === reported) return;
    reported = task;
    void call(commands.agentRevealEdits(task)).catch(() => undefined);
  };
  const onVisibility = () => {
    tick();
    report();
  };
  const unsubscribeReveal = useFollow.subscribe(report);
  document.addEventListener("visibilitychange", onVisibility);
  report();

  const unsubscribeAgents = useAgents.subscribe(() => sync());
  const unsubscribeFollow = useFollow.subscribe(onFollow);
  sync();
  return () => {
    unsubscribeReveal();
    document.removeEventListener("visibilitychange", onVisibility);
    if (reported) void call(commands.agentRevealEdits(null)).catch(() => undefined);
    unsubscribeAgents();
    unsubscribeFollow();
    offPause();
    offYours();
    offYoursFrame();
    setAgentGuide(null);
    setLeading(() => false);
    setTypingWatch(() => {});
    unwatchTabs?.();
    reads.cancel();
    stopPacer();
    resetShowing();
    clearSnapshots();
    for (const type of inputEvents) document.removeEventListener(type, onInput, { capture: true });
    setFileDecorations(AGENT_FILE_DECORATIONS, new Map());
    resetFollow();
  };
}

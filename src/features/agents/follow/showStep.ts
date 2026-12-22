/**
 * Shows one step where it happened: the file as the step left it, or the window of its build, run,
 * request or page. Never takes the keyboard. The part of the window it uses is framed.
 */
import { activeEditor } from "@/editor/api";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import {
  editorService,
  maybeEditorService,
  setStageFrame,
  toolWindowService,
  useStage,
  type EditorInput,
} from "@/workbench/contributions";
import { anchorOf } from "@/workbench/toolwindows/store";
import { STEP_KIND } from "../model";
import { useAgents } from "../store";
import { spotlight } from "./editor";
import { atLatest, isInPlace, useFollow } from "./followStore";
import { fileName, toolTarget } from "./model";
import { canOpen } from "./navigate";
import { firstChangedLine } from "./ranges";
import { stepText } from "./snapshots";
import { removesOnly, type Step, type StepPlace } from "./steps";

/** The tool window a place shows in; the others use the editor. */
const WINDOWS: Partial<Record<StepPlace, string>> = {
  build: "build",
  run: "run",
  terminal: "terminal",
  debug: "debug",
  commit: "commit",
};

/** The part of the window a step uses, for its frame; null for the Push dialog. */
export const panelOf = (place: StepPlace): string | null => (place === "push" ? null : (WINDOWS[place] ?? "editor"));

/** An active-tab change this soon after Follow opened something is Follow's own. */
const SETTLE_MS = 1_500;
let own = { until: 0, path: null as string | null };

/** Whether the editor showing `input` now is Follow's doing. */
export const isOwnMove = (input: EditorInput, now = Date.now()) =>
  now <= own.until && (own.path === null || input.kind !== "file" || input.path === own.path);

const moving = (path: string | null) => void (own = { until: Date.now() + SETTLE_MS, path });

/** The window Follow opened for a step: it closes again when the steps go on elsewhere. */
let openedWindow: string | null = null;

/** Counts the steps shown: a later one supersedes one still finding out what to open. */
let showing = 0;

/**
 * Frames where the agent works; `null` when the user looks elsewhere. The frame goes once the agent
 * has finished, and the last step keeps its height: it is still being read.
 */
export function frameStep(step: Step | null) {
  const panel = step ? panelOf(step.place) : null;
  const f = useFollow.getState();
  const done = !f.active && atLatest(f);
  const tall = panel && panel !== "editor" && anchorOf(panel) === "bottom" ? panel : null;
  setStageFrame(panel && !done ? { panel, who: "agent" } : null, tall);
}

function showWindow(id: string) {
  const windows = toolWindowService();
  if (openedWindow && openedWindow !== id) windows.hide(openedWindow);
  if (!windows.isVisible(id)) openedWindow = id;
  else if (openedWindow !== id) openedWindow = null;
  windows.show(id, false);
}

/** The editor needs the height: closes the window Follow opened for an earlier step. */
function leaveWindow() {
  const { frame, tall } = useStage.getState();
  if (openedWindow && (frame?.panel === openedWindow || tall === openedWindow)) toolWindowService().hide(openedWindow);
  openedWindow = null;
}

/** Opens `path` in its own tab at `line` (0-based), only if it can be; never moves the caret of a file being typed in. */
export async function openQuietly(path: string, line: number | null): Promise<boolean> {
  const editors = maybeEditorService();
  if (!editors) return false;
  const ticket = showing;
  if (!(await canOpen(path)) || ticket !== showing) return false;
  const active = activeEditor();
  const typing = active?.ctx.path === path && active.view.hasFocus;
  const selection = line !== null && !typing ? { selection: { line, col: 0 }, scroll: "visible" as const } : {};
  moving(path);
  try {
    await editors.openFile(path, { focus: false, external: false, ...selection });
    return true;
  } catch (e) {
    console.warn("follow: could not open", path, e);
    return false;
  }
}

/** A step's change in its file, or as it was then when the file has moved on. */
async function showCode(step: Step) {
  const path = step.path!;
  const ticket = showing;
  const { task } = useFollow.getState();
  const text = step.running || !task ? null : await stepText(task, step);
  if (ticket !== showing) return;
  if (!text || text.live) {
    const line = text
      ? firstChangedLine(text.before ?? "", text.after)
      : (toolTarget(step.calls.at(-1)!)?.line ?? null);
    spotlight(text ? { path, before: text.before ?? "", after: text.after } : null);
    await openQuietly(path, line);
    return;
  }
  spotlight(null);
  const line = firstChangedLine(text.before ?? "", text.after);
  moving(null);
  await editorService().openInput(
    {
      kind: "diff",
      key: "agent-follow",
      path,
      data: {
        path,
        left: { type: "text", text: text.before ?? "", label: tx("Before this step"), absent: text.before === null },
        right: { type: "text", text: text.after, label: tx("After this step") },
        mode: "unified",
        ...(line === null ? {} : { line }),
        title: tx`${fileName(path)} at this step`,
      },
    },
    { preview: true, focus: false },
  );
}

async function show(step: Step) {
  const window = WINDOWS[step.place];
  if (!window) leaveWindow();
  const task = useFollow.getState().task;
  const first = step.calls[0]!;
  const last = step.calls.at(-1)!;
  switch (step.place) {
    case "code":
      // Nothing is left of a deleted file: the step line says what happened.
      return removesOnly(step) ? undefined : showCode(step);
    case "page":
      if (/\.html?$/i.test(step.path!)) {
        moving(null);
        return void (await executeAction("web.showPreview", { path: step.path, followed: true }));
      }
      return void (await openQuietly(step.path!, null));
    case "find":
    case "database":
      moving(null);
      return editorService().openInput(
        { kind: STEP_KIND, key: STEP_KIND, data: { task, step: step.id } },
        { preview: true, focus: false },
      );
    case "build":
      showWindow("build");
      return void (await executeAction("build.followStep", {
        running: last.status === "pending" || last.status === "running",
        output: last.output,
        root: useAgents.getState().tasks.get(task ?? "")?.cwd ?? "",
      }));
    case "run":
      showWindow("run");
      return void (await executeAction("run.followStep", {
        command: first.command ?? null,
        startedMs: first.startedMs ?? null,
        endedMs: last.endedMs ?? null,
      }));
    case "api":
      moving(null);
      return void (await executeAction("http.followStep", { task, until: last.endedMs ?? null }));
    case "browser":
      moving(null);
      return void (await executeAction("browser.followStep", { task }));
    case "push":
      return;
    default:
      showWindow(window!);
  }
}

export async function showStep(step: Step) {
  showing++;
  // Its Live view turns the steps itself.
  if (isInPlace()) return;
  if (step.place !== "code") spotlight(null);
  await show(step).catch((e: unknown) => console.warn("follow: could not show step", step.title, e));
  const s = useFollow.getState();
  if (s.at === step.id) frameStep(step);
}

/** The followed task changed or went: nothing here is Follow's any more. */
export function resetShowing() {
  showing++;
  own = { until: 0, path: null };
  openedWindow = null;
  spotlight(null);
  setStageFrame(null);
}

/**
 * The Follow bar's own moves: Take Over (the user has the editor; following stops until
 * Follow Again) and stepping through the changes the followed agent made in this turn.
 */
import { commands } from "@/bindings";
import { activeEditor } from "@/editor/api";
import { call } from "@/platform/ipc";
import { maybeEditorService, opensExternally } from "@/workbench/contributions";
import { useAgents } from "../store";
import { pauseFollow, useFollow } from "./followStore";
import { steppedChange, turnChanges, type TurnChange } from "./model";
import { editLine } from "./ranges";

/**
 * Whether Follow can show `path` in an editor tab: an existing file, not a folder, that the IDE
 * opens itself rather than handing it to another application. A file the agent deleted, hasn't
 * created yet or can't read would only open a "Cannot open file" tab.
 */
export function canOpen(path: string): Promise<boolean> {
  if (opensExternally(path)) return Promise.resolve(false);
  return call(commands.fsProbe(path)).then(
    () => true,
    () => false,
  );
}

/** The first of `paths` Follow can open, tried in order; null when none can be. */
export async function firstOpenable(paths: readonly string[]): Promise<string | null> {
  for (const path of paths) {
    // oxlint-disable-next-line no-await-in-loop -- in order: the newest place that opens wins
    if (await canOpen(path)) return path;
  }
  return null;
}

/** The followed task's changes in this turn. */
export function followedChanges(): TurnChange[] {
  const { task } = useFollow.getState();
  const entries = task ? useAgents.getState().entries.get(task) : undefined;
  return entries ? turnChanges(entries) : [];
}

/** What typing or clicking in the editor does, kept until Follow Again; the editor gets the focus. */
export function takeOver() {
  pauseFollow();
  activeEditor()?.view.focus();
}

/** The 0-based line `change` landed on: the tool's, else found by the text it wrote. */
async function changeLine(change: TurnChange): Promise<number | null> {
  if (change.line !== null || !change.edits.length) return change.line;
  const text = await call(commands.fsReadText(change.path)).catch(() => null);
  return text === null ? null : editLine(text, change.edits);
}

/**
 * Opens the change `delta` steps from the current one (the latest while following). The user
 * moved the view, so following stops there, as with Take Over.
 */
export async function stepChange(delta: -1 | 1) {
  const change = steppedChange(followedChanges(), useFollow.getState().changeAt, delta);
  if (!change) return;
  pauseFollow();
  useFollow.setState({ changeAt: change.id });
  const line = await changeLine(change);
  if (useFollow.getState().changeAt !== change.id) return;
  await maybeEditorService()
    ?.openFile(change.path, {
      ...(line === null ? {} : { selection: { line, col: 0 }, scroll: "center" as const }),
      focus: false,
    })
    .catch((e: unknown) => console.warn("follow: could not open", change.path, e));
}

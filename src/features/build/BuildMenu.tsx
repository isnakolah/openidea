/** The arrow beside the hammer: how the last build went, its first errors, and what can be done. */
import { getAction } from "@/platform/actions";
import { shortcutLabel } from "@/platform/keymap";
import { basename } from "@/platform/project";
import { tx } from "@/platform/i18n";
import type { BuildMark, BuildProblem } from "@/platform/ipc";
import { Menu, type MenuItem } from "@/ui";
import { maybeEditorService, type WorkPlace } from "@/workbench/contributions";
import { buildSentence, problemPath } from "./places";
import { isBuilding, openBuildWindow, stopBuild } from "./store";

/** Errors listed here; the window has them all. */
const MAX_ERRORS = 5;
/** One switch for the project, of the Run feature. */
const BEFORE_RUN = "run.buildBeforeRun";

function openProblem(root: string, { file, line, column }: BuildProblem) {
  if (file === null) return openBuildWindow(root);
  void maybeEditorService()
    ?.openFile(problemPath(root, file), {
      selection: line === null ? undefined : { line, col: column ?? 0 },
      focus: true,
    })
    .catch(() => undefined);
}

/** "File.cs:31", as editors count lines. */
function problemPlace({ file, line }: BuildProblem): string | undefined {
  if (file === null) return undefined;
  return line === null ? basename(file) : `${basename(file)}:${line + 1}`;
}

function buildMenuItems(place: WorkPlace, mark: BuildMark | null): MenuItem[] {
  const { root } = place;
  const errors = mark?.result === "failed" ? mark.problems.slice(0, MAX_ERRORS) : [];
  // The project's own build keeps the rules of the selected run configuration.
  const arg = place.isProject ? undefined : { place: root };
  const mine = isBuilding(root);
  const builds: MenuItem[] =
    mark?.running || mine
      ? [
          {
            id: "stop",
            label: "Stop Build",
            icon: "stop",
            shortcut: shortcutLabel("build.stop"),
            disabled: !mine,
            hint: mine ? undefined : tx("Only the one who started this build can stop it"),
            run: () => stopBuild(root),
          },
        ]
      : [
          { kind: "action", action: "build.buildProject", arg },
          { kind: "action", action: "build.rebuildProject", arg },
        ];
  return [
    { kind: "header", label: buildSentence(mark), verbatim: true },
    ...errors.map((problem, i): MenuItem => ({
      id: `error-${i}`,
      label: problem.message.split("\n")[0]!,
      verbatim: true,
      icon: "error",
      shortcut: problemPlace(problem),
      run: () => openProblem(root, problem),
    })),
    ...(errors.length ? [{ kind: "separator" } as const] : []),
    ...builds,
    { kind: "separator" },
    ...(getAction(BEFORE_RUN) ? [{ kind: "action", action: BEFORE_RUN } as const] : []),
    { id: "window", label: "Open Build Window", icon: "toolwindow-build", run: () => openBuildWindow(root) },
  ];
}

export function BuildMenu({
  open,
  anchor,
  place,
  mark,
  label,
  onClose,
}: {
  open: boolean;
  anchor: HTMLElement | null;
  place: WorkPlace;
  mark: BuildMark | null;
  label: string;
  onClose: () => void;
}) {
  return (
    <Menu
      open={open}
      onClose={onClose}
      anchor={anchor}
      items={open ? buildMenuItems(place, mark) : []}
      placement="bottom-end"
      aria-label={label}
    />
  );
}

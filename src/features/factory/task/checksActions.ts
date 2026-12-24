/** What the Checks view of a task does: running checks again, debugging a test, opening its files. */
import { create } from "zustand";
import { executeAction, registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { CoverageSuite } from "@/platform/ipc";
import { bindingsFor, normalizeBinding, registerKeyClaim } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { editorService, notifications, recordedTests, type RecordedLocation } from "@/workbench/contributions";
import { isOpenHere, switchCheckout } from "@/workbench/switchCheckout";
import { taskName } from "../shared/names";
import { act, loadTask, useFactory } from "../store";
import { canRunAgain, checksNow, findFile, type Files } from "./checksModel";
import { suiteAt } from "./coverage";
import { arrive } from "./open";
import { openTaskSubView } from "./taskViews";

/** Which half of the view shows; it stays while one goes from task to task. */
export const useChecksView = create<{ mode: "tests" | "coverage"; passed: boolean }>(() => ({
  mode: "tests",
  passed: true,
}));

const arg = (given: unknown): Record<string, unknown> =>
  typeof given === "object" && given !== null ? (given as Record<string, unknown>) : {};
const taskIn = (given: unknown): number | null => {
  const { task } = arg(given);
  return typeof task === "number" ? task : useFactory.getState().openTask;
};
const shownTask = (given: unknown) => {
  const task = taskIn(given);
  return task === null ? undefined : useFactory.getState().details.get(task);
};
const failedOf = (given: unknown): string[] => {
  const detail = shownTask(given);
  return detail
    ? checksNow(detail)
        .filter((c) => c.state === "failed")
        .map((c) => c.check.id)
    : [];
};
const canRun = (given: unknown) => {
  const detail = shownTask(given);
  return !!detail && canRunAgain(detail, useFactory.getState().factory);
};

/** Asks for `checks` once more; all of them when it is empty. */
async function runAgain(task: number, checks: string[]): Promise<void> {
  if (!(await act({ type: "runChecks", task, checks }))) return;
  notifications().notify({
    level: "info",
    title: "The Tester runs them again in the task’s worktree.",
    key: "factory.checks.rerun",
  });
}

/** Opens the file a printed place names, at its line. */
export async function openPlace(files: Files, place: RecordedLocation, dir: string): Promise<void> {
  const found = await findFile(files, place, dir);
  if (!found) return recordedTests()?.open(place, dir && !dir.startsWith("/") ? `${files.root}/${dir}` : files.root);
  const at = found.line === null ? {} : { selection: { line: found.line, col: Math.max(0, (place.col ?? 1) - 1) } };
  await editorService().openFile(found.path, { ...at, focus: true });
}

/** The report in the editor's gutter, the project tree and the Coverage tool window, with one file open. */
export async function coverageInEditor(
  name: string,
  suite: CoverageSuite,
  top: string,
  path: string,
  line: number,
): Promise<void> {
  await executeAction("coverage.showSuite", { name, data: suiteAt(suite, top) });
  await editorService().openFile(`${top}/${path}`, { selection: { line, col: 0 }, focus: true });
}

/** Debugs the test at `line` of `path` in the task's own checkout, which is shown first. */
async function debugTest(task: number, path: string, line: number): Promise<void> {
  const { workspace, card } = useFactory.getState().details.get(task) ?? (await loadTask(task));
  if (workspace.state !== "ready" || !workspace.path) return;
  const debug = () => executeAction("run.debugContext", { path, line });
  if (isOpenHere(workspace.path)) return void (await debug());
  const from = useProject.getState().project?.root ?? "";
  const shown = await switchCheckout(
    workspace.path,
    workspace.branch ?? card.title,
    async () => {
      await arrive(task, from);
      await debug();
    },
    { action: "factory.checks.debugHere", arg: { task, from, path, line } },
  );
  if (shown === false)
    notifications().notify({ level: "warning", title: tx`The files of ${taskName(task)} could not be opened here.` });
}

const CATEGORY = "Software Factory";
const claims = (action: string, stroke: string) => bindingsFor(action).some((b) => normalizeBinding(b) === stroke);

export function activateChecks(): () => void {
  const disposers = [
    registerActions([
      {
        // `{ task?, check? }`.
        id: "factory.task.checks",
        title: "Show Checks",
        description: "Shows the tests that prove each check of the open task, and what they covered.",
        category: CATEGORY,
        icon: "test-passed",
        when: "projectOpen",
        enabled: ({ arg: given }) => taskIn(given) !== null,
        run: async ({ arg: given }) => {
          const task = taskIn(given);
          if (task === null) return;
          const { check } = arg(given);
          await openTaskSubView(task, "checks", typeof check === "string" ? { check } : undefined);
        },
      },
      {
        // `{ task?, checks? }`.
        id: "factory.checks.rerun",
        title: "Run Checks Again",
        description: "Asks a Tester to run the checks of the open task once more on the same candidate.",
        category: CATEGORY,
        icon: "rerun",
        when: "projectOpen",
        enabled: ({ arg: given }) => canRun(given),
        run: async ({ arg: given }) => {
          const task = taskIn(given);
          const { checks } = arg(given);
          if (task !== null) await runAgain(task, Array.isArray(checks) ? checks.map(String) : []);
        },
      },
      {
        id: "factory.checks.rerunFailed",
        title: "Run Failed Checks Again",
        category: CATEGORY,
        icon: "test-failed",
        when: "projectOpen",
        enabled: ({ arg: given }) => canRun(given) && failedOf(given).length > 0,
        run: async ({ arg: given }) => {
          const task = taskIn(given);
          const checks = failedOf(given);
          if (task !== null && checks.length) await runAgain(task, checks);
        },
      },
      {
        // `{ task, path, line }`, 0-based.
        id: "factory.checks.debug",
        title: "Debug This Test",
        category: CATEGORY,
        icon: "debug",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg: given }) => {
          const { task, path, line } = arg(given);
          if (typeof task === "number" && typeof path === "string" && typeof line === "number")
            await debugTest(task, path, line);
        },
      },
      {
        // Run in the window of the task's checkout by the frame that is about to show it.
        id: "factory.checks.debugHere",
        title: "Debug This Test",
        category: CATEGORY,
        hidden: true,
        run: async ({ arg: given }) => {
          const { task, from, path, line } = arg(given);
          if (typeof task !== "number" || typeof path !== "string") return;
          if (typeof from === "string") await arrive(task, from);
          await executeAction("run.debugContext", { path, line });
        },
      },
    ]),
    // The keys of a test run mean the checks while the keyboard is among them.
    registerKeyClaim((e, stroke) => {
      const view = e.target instanceof Element && e.target.closest<HTMLElement>("[data-factory-checks]");
      if (!view) return false;
      const action = claims("run.rerun", stroke)
        ? "factory.checks.rerun"
        : claims("run.rerunFailed", stroke)
          ? "factory.checks.rerunFailed"
          : null;
      if (!action) return false;
      e.preventDefault();
      e.stopPropagation();
      void executeAction(action, { task: Number(view.dataset.factoryChecks) });
      return true;
    }),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

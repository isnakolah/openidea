/** Over a file of a task's worktree that is open beside the person's own: whose it is, and the ways from there. */
import { useEffect } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { basename, useProject } from "@/platform/project";
import { Icon, tooltipAttrs } from "@/ui";
import { maybeEditorService, type EditorBanner } from "@/workbench/contributions";
import { useDocMeta } from "@/editor/core/model/document";
import { taskName, useTaskName } from "../shared/names";
import { loadTask, useFactory } from "../store";
import { worktreeOf } from "./context";
import { isElsewhere } from "./held";
import styles from "./worktreeBar.module.css";

/** The task whose worktree has the name of a folder over `path`: where it is, only the task itself says. */
const taskByFolder = (path: string, factory: FactorySnapshot): number | null => {
  const folders = path.split("/").slice(0, -1);
  return factory.usage.parts?.find((p) => p.place === "worktree" && folders.includes(p.name))?.task ?? null;
};

/** The worktree of a task `path` is in, when that is not what the window has open. */
function useWorktree(path: string) {
  const factory = useFactory((s) => s.factory);
  const details = useFactory((s) => s.details);
  const root = useProject((s) => s.project?.root);
  const tree = factory ? worktreeOf(path, factory, details.values()) : undefined;
  const isOwn = !root || path.startsWith(`${root}/`);
  // A tab of the last session is there before anybody looked at its task.
  const unknown = factory && !tree && !isOwn ? taskByFolder(path, factory) : null;
  useEffect(() => {
    if (unknown !== null) loadTask(unknown).catch(() => undefined);
  }, [unknown]);
  return tree?.root && isElsewhere(tree.root) ? tree : undefined;
}

export function useWorktreeBanner(path: string): EditorBanner | null {
  const tx = useTx();
  const tree = useWorktree(path);
  const task = tree?.task ?? null;
  if (!tree || task === null) return null;
  const editThere = () => {
    const at = maybeEditorService()?.activeCursor();
    const { line, col } = at?.path === path ? at : { line: 0, col: 0 };
    void executeAction("factory.task.worktree", { task, file: { path, line, col } });
  };
  return {
    text: tree.branch ?? basename(tree.root!),
    actions: [
      { label: tx("Edit There"), run: editThere },
      { label: tx`Back to ${taskName(task)}`, run: () => void executeAction("factory.task.open", { task }) },
    ],
  };
}

export function WorktreeBar({ path, banner }: { path: string; banner: EditorBanner }) {
  const tx = useTx();
  const task = useWorktree(path)?.task;
  const name = useTaskName(task ?? 0);
  const readOnly = useDocMeta((s) => !!s[path]?.readOnly);
  if (task == null) return null;
  const whose = readOnly
    ? tx`the worktree of ${name}, read only until you choose Edit There`
    : tx`the worktree of ${name}`;
  return (
    <div className={styles.bar} role="note">
      <Icon name="branch" size={12} />
      <code {...tooltipAttrs(banner.text, undefined, true)}>{banner.text}</code>
      <span {...tooltipAttrs(whose, undefined, true)}>{whose}</span>
      <div>
        {banner.actions?.map((a) => (
          <button key={a.label} type="button" onClick={a.run}>
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

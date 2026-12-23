/** Over a file of a task's worktree that is open beside the person's own: whose it is, and the ways from there. */
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { Icon } from "@/ui";
import type { EditorBanner } from "@/workbench/contributions";
import { useFactory } from "../store";
import { worktreeOf } from "./context";
import styles from "./worktreeBar.module.css";

export function useWorktreeBanner(path: string): EditorBanner | null {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const details = useFactory((s) => s.details);
  const root = useProject((s) => s.project?.root);
  const tree = factory ? worktreeOf(path, factory, details.values()) : undefined;
  const task = tree?.task ?? null;
  if (!tree?.root || task === null || tree.root === root) return null;
  return {
    text: tree.branch ?? basename(tree.root),
    actions: [
      { label: tx("Edit There"), run: () => void executeAction("factory.task.worktree", { task }) },
      { label: tx`Back to #${task}`, run: () => void executeAction("factory.task.open", { task }) },
    ],
  };
}

export function WorktreeBar({ path, banner }: { path: string; banner: EditorBanner }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const details = useFactory((s) => s.details);
  const task = factory && worktreeOf(path, factory, details.values())?.task;
  return (
    <div className={styles.bar} role="note">
      <Icon name="branch" size={12} />
      <code>{banner.text}</code>
      {task != null && <span>{tx`the worktree of #${task}`}</span>}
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

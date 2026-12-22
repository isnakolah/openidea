/** Beside a task's views: where its files are, and the one way into them. */
import { executeAction } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { Button, Icon, tooltipAttrs } from "@/ui";
import type { EditorInput } from "@/workbench/contributions";
import { isOpenHere } from "@/workbench/switchCheckout";
import { useFactory } from "../store";
import { usePlace } from "../task/open";
import { taskOfRow } from "./rows";
import styles from "./place.module.css";

export function ViewTools({ row, input }: { row: string; input: EditorInput }) {
  const task = taskOfRow(row);
  const detail = useFactory((s) => (task === null ? undefined : s.details.get(task)));
  const from = usePlace((s) => s.from);
  // Read again when the window moves to another checkout.
  useProject((s) => s.project?.root);
  // The game has its own controls in the row, and nothing is edited from there.
  if (task === null || !detail || detail.card.state === "done" || input.kind === "game") return null;
  const { workspace } = detail;
  const ready = workspace.state === "ready" && !!workspace.path;
  const here = ready && isOpenHere(workspace.path!);
  return (
    <span className={styles.tools}>
      {ready && (
        <>
          <span className={styles.branch} {...tooltipAttrs(workspace.path!, undefined, true)}>
            <Icon name="branch" size={14} />
            <span>{workspace.branch?.replace(/^factory\//, "") ?? workspace.path!.split("/").pop()}</span>
          </span>
          {here ? (
            from && (
              <Button size="small" variant="ghost" onClick={() => void executeAction("factory.task.back")}>
                Back to Your Files
              </Button>
            )
          ) : (
            <Button
              size="small"
              variant="ghost"
              onClick={() => void executeAction("factory.task.worktree", { task })}
              {...tooltipAttrs("Opens this task's own copy of the files in this window")}
            >
              Edit There
            </Button>
          )}
        </>
      )}
    </span>
  );
}

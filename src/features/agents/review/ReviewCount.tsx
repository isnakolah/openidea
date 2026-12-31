/**
 * The Shelf's count of the task's files that wait for Keep or Undo in the editor (MERGE-DESIGN
 * M11-A2): it goes to the next agent change. Nothing while none of them waits.
 */
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { Icon } from "@/ui";
import { queueFiles, useReview } from "./store";

export function ReviewCount({ paths, className }: { paths: ReadonlySet<string>; className?: string }) {
  const tx = useTx();
  const files = useReview((s) => s.files);
  const count = queueFiles(files).filter((path) => paths.has(path)).length;
  if (!count) return null;
  const shortcut = shortcutLabel("agents.review.nextChange");
  const tip = tx("Go to the next agent change waiting for Keep or Undo");
  return (
    <button
      type="button"
      className={className}
      title={shortcut ? `${tip} (${shortcut})` : tip}
      onClick={() => void executeAction("agents.review.nextChange")}
    >
      <Icon name="diff" size={12} />
      {count === 1 ? tx`${count} file to review` : tx`${count} files to review`}
    </button>
  );
}

/** What the words in the box are about: a comment, a message or a line of the history. */
import { useTx } from "@/platform/i18n";
import { Icon, IconButton } from "@/ui";
import { mo } from "@/ui/motion";
import { oneLine } from "../shared/message-blocks";
import styles from "./ActivityBox.module.css";
import type { Attached } from "./activityState";

export function AttachedRow({ what, onDrop }: { what: Attached; onDrop: () => void }) {
  const tx = useTx();
  return (
    <div
      className={styles.attached}
      data-attached={what.of}
      {...mo(`att:${what.of}`, "row", { out: "fade", from: `note:${what.of}` })}
    >
      <Icon name="comment-reply" size={12} />
      <strong>{what.who}</strong>
      <span>{oneLine(what.text)}</span>
      <IconButton
        icon="close"
        size="small"
        title="Remove"
        shortcut="Esc"
        aria-label={tx("Remove the attached comment")}
        onClick={onDrop}
      />
    </div>
  );
}

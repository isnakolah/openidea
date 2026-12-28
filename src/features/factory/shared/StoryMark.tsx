/** The mark of a user story: one the team builds, or a ticket its tracker calls a story. */
import { useTx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import styles from "./StoryMark.module.css";

/** A host of an earlier version tells only the tracker's type: "Story", "User Story". */
export const isStory = ({ kind, mirror }: Pick<TaskCard, "kind" | "mirror">): boolean =>
  kind === "story" || /\bstory\b/i.test(mirror?.issueType ?? "");

export function StoryMark({ id }: { id?: string }) {
  const label = useTx()("Story");
  return (
    <span id={id} role="img" aria-label={label} className={styles.mark} {...tooltipAttrs(label, undefined, true)}>
      <Icon name="ticket-story" size={14} />
    </span>
  );
}

/** Where a task or a ticket stands: a shape of its own in a colour of its own, alone or in front of its word. */
import clsx from "clsx";
import { Icon, type IconName } from "./icons";
import { CountText } from "./motion";
import styles from "./StatusMark.module.css";
import { tooltipAttrs } from "./Tooltip";

export type StatusKind =
  | "todo"
  | "progress"
  | "testing"
  | "review"
  | "needsYou"
  | "stuck"
  | "setAside"
  | "failed"
  | "done"
  /** Not yet done, or for something that is not the person. */
  | "waiting"
  /** A name nobody can place. */
  | "neutral";

/** The shape alone, for a menu or a list that draws its icons itself. */
export const STATUS_ICONS: Record<StatusKind, IconName> = {
  todo: "status-todo",
  progress: "status-progress",
  testing: "status-testing",
  review: "status-review",
  needsYou: "status-needs-you",
  stuck: "status-stuck",
  setAside: "status-set-aside",
  failed: "status-failed",
  done: "status-done",
  waiting: "hourglass",
  neutral: "status-neutral",
};

export interface StatusMarkProps {
  kind: StatusKind;
  /** The state as the person reads it, in their language. Not given where the words beside the mark say it. */
  label?: string;
  /** Show the mark alone; `label` is then its name and its tooltip. */
  iconOnly?: boolean;
  /** What the pointer is told instead of `label`; `null` where a control around it has a tooltip. */
  tip?: string | null;
  size?: 12 | 14 | 16;
  /** `quiet`: a smaller word for dense rows. `past`: what it is no longer, without its colour. */
  look?: "quiet" | "past";
  /** The word rolls over when it changes while somebody looks. */
  rolls?: boolean;
  className?: string;
}

/** Only the mark has the colour: the word is ordinary text, which is read once the mark was seen. */
export function StatusMark({ kind, label, iconOnly, tip = label, size = 14, look, rolls, className }: StatusMarkProps) {
  const word = iconOnly ? undefined : label;
  const named = iconOnly && label ? { role: "img", "aria-label": label } : undefined;
  return (
    <span
      className={clsx(styles.mark, styles[kind], look && styles[look], className)}
      data-status={kind}
      {...named}
      {...tooltipAttrs(tip ?? undefined, undefined, true)}
    >
      <Icon name={STATUS_ICONS[kind]} size={size} />
      {word &&
        (rolls ? <CountText className={styles.word} value={word} /> : <span className={styles.word}>{word}</span>)}
    </span>
  );
}

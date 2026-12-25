/** A repository by its mark and its name. In a narrow place the middle of the name goes: its end tells it apart. */
import clsx from "clsx";
import { Icon } from "./icons";
import styles from "./RepositoryName.module.css";
import { tooltipAttrs } from "./Tooltip";

export interface RepositoryNameProps {
  name: string;
  /** Said under the pointer in place of the name, in the person's language. */
  title?: string;
  /** Of the mark. */
  size?: 12 | 14 | 16;
  className?: string;
}

/** Letters at the end that stay, and the shortest name that is cut at all. */
const TAIL = 6;
const LONG = 14;

export function RepositoryName({ name, title = name, size = 12, className }: RepositoryNameProps) {
  const letters = [...name];
  const at = letters.length < LONG ? letters.length : letters.length - TAIL;
  const tail = letters.slice(at).join("");
  return (
    <span
      className={clsx(styles.repository, className)}
      data-repository={name}
      {...tooltipAttrs(title, undefined, true)}
    >
      <Icon name="repository" size={size} className={styles.icon} />
      <span className={styles.name}>
        <span className={styles.head}>{letters.slice(0, at).join("")}</span>
        {tail && <span className={styles.tail}>{tail}</span>}
      </span>
    </span>
  );
}

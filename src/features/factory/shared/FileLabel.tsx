/** A file as the editor's tabs show it, by its type and name, with a line when it is about one. */
import { basename } from "@/platform/project";
import { fileIconName, Icon, tooltipAttrs } from "@/ui";
import styles from "./FileLabel.module.css";

export interface FileLabelProps {
  path: string;
  /** Counted from 1, as it is shown. */
  line?: number | null;
  onOpen?: () => void;
  /** Already translated; the whole path by default. */
  title?: string;
}

export function FileLabel({ path, line, onOpen, title }: FileLabelProps) {
  const name = basename(path);
  const tip = tooltipAttrs(title ?? path, undefined, true);
  const label = (
    <>
      <Icon name={fileIconName(name, path)} size={16} />
      <span className={styles.name}>{line == null ? name : `${name}:${line}`}</span>
    </>
  );
  if (!onOpen)
    return (
      <span className={styles.file} {...tip}>
        {label}
      </span>
    );
  return (
    <button
      type="button"
      className={styles.file}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      {...tip}
    >
      {label}
    </button>
  );
}

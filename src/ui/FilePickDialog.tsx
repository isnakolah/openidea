/** Files to commit with a box each, and the message they are committed with. */
import { useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Checkbox } from "./Checkbox";
import { Dialog } from "./Dialog";
import styles from "./FilePickDialog.module.css";

interface PickFile {
  /** What is handed back for a chosen file. */
  path: string;
  label: string;
  /** Beside it: why it is left out. */
  note?: string | null;
  wanted?: boolean;
  /** Can't be chosen; `note` says why. */
  fixed?: boolean;
}

export interface PickedFiles {
  files: string[];
  message: string;
}

interface FilePick {
  checked: ReadonlySet<string>;
  message: string;
  ready: boolean;
  toggle(path: string, on: boolean): void;
  write(message: string): void;
}

export function useFilePick(files: readonly PickFile[], before?: PickedFiles | null): FilePick {
  const [checked, setChecked] = useState<ReadonlySet<string>>(
    () => new Set(before?.files ?? files.filter((f) => f.wanted !== false && !f.fixed).map((f) => f.path)),
  );
  const [message, write] = useState(before?.message ?? "Initial commit");
  return {
    checked,
    message,
    write,
    ready: checked.size > 0 && !!message.trim(),
    toggle: (path, on) =>
      setChecked((was) => {
        const next = new Set(was);
        if (on) next.add(path);
        else next.delete(path);
        return next;
      }),
  };
}

/** The list and the message, for a dialog that says more than this. */
export function FilePickFields({ files, pick }: { files: readonly PickFile[]; pick: FilePick }) {
  const tx = useTx();
  return (
    <>
      <div className={styles.label}>{tx("Files of the initial commit:")}</div>
      <ul className={styles.list} aria-label={tx("Files to commit")}>
        {files.map((f) => (
          <li key={f.path}>
            <Checkbox
              label={<span className={styles.path}>{f.label}</span>}
              aria-label={f.note ? `${f.label}, ${f.note}` : undefined}
              checked={pick.checked.has(f.path)}
              disabled={f.fixed}
              onChange={(on) => pick.toggle(f.path, on)}
            />
            {f.note && <span className={styles.note}>{f.note}</span>}
          </li>
        ))}
      </ul>
      <div className={styles.label}>{tx("Commit message:")}</div>
      <textarea
        aria-label={tx("Commit message")}
        className={styles.message}
        rows={2}
        value={pick.message}
        onChange={(e) => pick.write(e.target.value)}
      />
    </>
  );
}

export function FilePickDialog({
  title,
  confirm,
  files,
  before,
  children,
  onDone,
}: {
  title: string;
  confirm: string;
  files: readonly PickFile[];
  /** What was chosen the last time. */
  before?: PickedFiles | null;
  children?: ReactNode;
  onDone: (picked: PickedFiles | null) => void;
}) {
  const pick = useFilePick(files, before);
  return (
    <Dialog
      open
      title={title}
      width={560}
      onClose={() => onDone(null)}
      buttons={[
        {
          label: confirm,
          role: "default",
          disabled: !pick.ready,
          onClick: () => onDone({ files: [...pick.checked], message: pick.message.trim() }),
        },
        { label: "Cancel", role: "cancel" },
      ]}
    >
      <div className={styles.form}>
        {children}
        <FilePickFields files={files} pick={pick} />
      </div>
    </Dialog>
  );
}

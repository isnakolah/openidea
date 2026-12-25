/** The files a member looked into. */
import { useTx } from "@/platform/i18n";
import type { StepBody } from "../types";
import styles from "../follow.module.css";

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

export function Read({ body }: { body: StepBody }) {
  const tx = useTx();
  return (
    <ul className={styles.files}>
      {body.files.map(({ path, lines }) => (
        <li key={`${path}:${lines?.from ?? ""}`}>
          <span className={styles.fileName}>{nameIn(path)}</span>
          <span className={styles.folder}>{folderOf(path)}</span>
          {lines && (
            <span className={styles.aside}>
              {lines.from === lines.to
                ? tx`line ${lines.from + 1}`
                : tx`lines ${lines.from + 1} to ${lines.to + 1}`}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

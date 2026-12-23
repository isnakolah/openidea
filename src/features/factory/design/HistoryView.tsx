/** The History view: what happened to the designs, newest first. */
import { useTx } from "@/platform/i18n";
import type { DesignBook } from "@/platform/ipc";
import { EmptyState } from "@/ui";
import { clock, day } from "../shared/format";
import { taskName } from "../shared/names";
import { LinkedText, TaskRef } from "../shared/ui";
import styles from "./Book.module.css";

/** Whether the line names the task itself; "#5" is not in "#52". */
const names = (text: string, task: number) =>
  [`#${task}`, taskName(task)].some((ref) =>
    text
      .split(ref)
      .slice(1)
      .some((rest) => !/^\d/.test(rest)),
  );

export function HistoryView({ book }: { book: DesignBook }) {
  const tx = useTx();
  const days = new Map<string, DesignBook["history"]>();
  for (const line of [...book.history].sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0))) {
    const key = line.atMs === null ? tx("Earlier") : day(line.atMs);
    days.set(key, [...(days.get(key) ?? []), line]);
  }
  if (!days.size) return <EmptyState title={tx("Nothing has changed in the design book yet")} />;
  return (
    <div className={styles.history}>
      {[...days].map(([name, lines]) => (
        <section key={name} aria-label={name}>
          <h3>{name}</h3>
          <ol>
            {lines.map((l) => (
              <li key={`${l.atMs}:${l.text}`}>
                <time>{l.atMs === null ? "" : clock(l.atMs)}</time>
                <span>
                  <LinkedText>{l.text}</LinkedText>
                </span>
                {l.task !== null && !names(l.text, l.task) && <TaskRef id={l.task} />}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

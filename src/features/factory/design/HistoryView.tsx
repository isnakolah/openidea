/** The History view: what left Coming Next, then what happened to the designs here, newest first. */
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignLeft } from "@/platform/ipc";
import { EmptyState } from "@/ui";
import { clock, day } from "../shared/format";
import { LinkedText } from "../shared/ui";
import { openLargeCanvas } from "./canvasApi";
import styles from "./Book.module.css";

export function HistoryView({ book }: { book: DesignBook }) {
  const tx = useTx();
  const days = new Map<string, DesignBook["history"]>();
  for (const line of [...book.history].sort((a, b) => b.atMs - a.atMs)) {
    const key = day(line.atMs);
    days.set(key, [...(days.get(key) ?? []), line]);
  }
  if (!days.size && !book.left.length) return <EmptyState title={tx("Nothing has changed in the design book yet")} />;
  return (
    <div className={styles.history}>
      {book.left.length > 0 && (
        <section aria-label={tx("Left Coming Next")}>
          <h3>{tx("Left Coming Next")}</h3>
          <ol>
            {book.left.map((l) => (
              <Left key={`${l.page}:${l.on}`} book={book} left={l} />
            ))}
          </ol>
        </section>
      )}
      {[...days].map(([name, lines]) => (
        <section key={name} aria-label={name}>
          <h3>{name}</h3>
          <ol>
            {lines.map((l) => (
              <li key={`${l.atMs}:${l.text}`}>
                <time>{clock(l.atMs)}</time>
                <span>
                  <LinkedText>{l.text}</LinkedText>
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** A page that is built or was given up, with the built frames it became. */
function Left({ book, left }: { book: DesignBook; left: DesignLeft }) {
  const tx = useTx();
  // Noon, so the date is the same one west of Greenwich.
  const on = day(Date.parse(`${left.on}T12:00:00`));
  return (
    <li className={styles.left}>
      <span>
        <b>{left.title}</b>
        {" · "}
        {left.why === "built" ? tx`Built since ${on}` : tx`Removed on ${on}`}
      </span>
      {left.became.length > 0 && (
        <span className={styles.became}>
          {left.became.map((id) => {
            const frame = book.frames.find((f) => f.id === id);
            // A screen the capture no longer has is only a name.
            return frame ? (
              <button
                key={id}
                type="button"
                className={styles.toFrame}
                onClick={() => void openLargeCanvas({ at: "spot", spot: id }, { choose: true })}
              >
                {frame.title}
              </button>
            ) : (
              <span key={id}>{id}</span>
            );
          })}
        </span>
      )}
    </li>
  );
}

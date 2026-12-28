/** The screens a capture left out because they show what looks private: where and what kind, never the value. */
import { useRef } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignCaptured } from "@/platform/ipc";
import { Icon, IconButton } from "@/ui";
import { worded } from "../shared/hostWords";
import { nameOfScreen } from "./model";
import { acceptSample, leftKey, useDesign } from "./state";
import styles from "./Filling.module.css";

export function LeftOut({
  book,
  refused,
  onSettled,
}: {
  book: DesignBook;
  refused: DesignCaptured["refused"];
  /** The last line was accepted, and its button is gone. */
  onSettled: () => void;
}) {
  const tx = useTx();
  const accepted = useDesign((s) => s.accepted);
  const list = useRef<HTMLUListElement>(null);
  if (!refused.length) return null;
  const left = refused.filter((r) => !accepted.includes(leftKey(r)));
  const screens = new Set(left.map((r) => r.spot)).size;

  const accept = async (at: DesignCaptured["refused"][number], place: number) => {
    if (!(await acceptSample(at))) return;
    const buttons = list.current?.querySelectorAll("button") ?? [];
    // The line that was accepted goes with the next drawing, so its button may still be among them.
    const rest = [...buttons].filter((b) => b.dataset.left !== leftKey(at));
    const next = rest[Math.min(place, rest.length - 1)];
    if (next) next.focus();
    else onSettled();
  };
  return (
    <section aria-label={tx("Left out")}>
      <p role="status" className={styles.head}>
        <Icon name={left.length ? "warning" : "check"} size={14} />
        <span>
          {!left.length
            ? tx("Accepted as samples. The next capture takes these screens in.")
            : screens === 1
              ? tx("1 screen was left out: it shows what looks private")
              : tx`${screens} screens were left out: they show what looks private`}
        </span>
      </p>
      {left.length > 0 && (
        <ul ref={list} className={styles.rows}>
          {left.map((r, i) => (
            <li key={`${leftKey(r)}:${r.kind}`}>
              <b>{nameOfScreen(book, r.spot)}</b>
              <span className={styles.count}>{tx`Line ${r.line}`}</span>
              <span className={styles.why}>{worded(r.kind)}</span>
              <IconButton
                size="small"
                icon="check"
                title="Accept as Sample"
                data-left={leftKey(r)}
                onClick={() => void accept(r, i)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

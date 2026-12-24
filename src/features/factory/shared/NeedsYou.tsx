/** Where the person is needed on a task, as a short list at the top of its properties. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { StatusMark, tooltipAttrs } from "@/ui";
import type { Need } from "./needs";
import styles from "./NeedsYou.module.css";
import { CodeText } from "./ui";

export function NeedsYou({ needs }: { needs: readonly Need[] }) {
  const tx = useTx();
  if (needs.length === 0) return null;
  return (
    <section className={styles.needs} aria-label={tx("Needs you")}>
      <div className={styles.head}>
        <StatusMark kind="needsYou" size={12} />
        {tx("Needs you")}
        <span className={styles.count}>{needs.length}</span>
      </div>
      {needs.map((need) => (
        <button
          key={need.key}
          type="button"
          className={styles.need}
          aria-haspopup={need.popup ? "dialog" : undefined}
          onClick={(e) => need.run(e.currentTarget)}
          {...tooltipAttrs(need.tip, undefined, true)}
        >
          <span className={styles.text}>
            <CodeText>{need.text}</CodeText>
          </span>
          <span className={styles.sub}>
            <i
              className={clsx(styles.dot, (need.blocking || need.kind === "draft") && styles.blocking)}
              aria-hidden="true"
            />
            {need.sub}
          </span>
        </button>
      ))}
    </section>
  );
}

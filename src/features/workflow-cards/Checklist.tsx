import { useTx } from "@/platform/i18n";
import { Icon, Spinner } from "@/ui";
import clsx from "clsx";
import type { ReactNode } from "react";
import type { ChecklistItem, ItemStatus } from "./data";
import { TargetLink } from "./links";
import styles from "./WorkflowCards.module.css";

const ITEM_TITLES: Record<ItemStatus, string> = { done: "Done", running: "In progress", todo: "To do" };

function ItemMark({ status }: { status: ItemStatus }) {
  const t = useTx();
  if (status === "running") return <Spinner size={12} label={t(ITEM_TITLES.running)} className={styles.spin} />;
  return (
    <span
      className={clsx(styles.itemBox, status === "done" && styles.itemBoxDone)}
      role="img"
      aria-label={t(ITEM_TITLES[status])}
    >
      {status === "done" && <Icon name="check" size={12} />}
    </span>
  );
}

/** A list the agent ticks off as it goes: done, running and still to do. Read-only for the user. */
export function Checklist({
  cwd,
  items,
  title,
  caption,
}: {
  cwd: string;
  items: ChecklistItem[];
  title?: string;
  caption?: ReactNode;
}) {
  return (
    <div className={styles.checklist}>
      {title && (
        <div className={styles.checklistHead}>
          <span className={styles.checklistTitle}>{title}</span>
          {caption && <span className={styles.caption}>{caption}</span>}
        </div>
      )}
      <ul className={styles.items}>
        {items.map((item) => (
          <li key={item.key} className={clsx(styles.item, styles[`item_${item.status}`])}>
            <ItemMark status={item.status} />
            <span className={styles.itemText}>
              {item.text}
              {item.link && (
                <>
                  {" · "}
                  <TargetLink cwd={cwd} target={item.link} />
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What went to the agent with a message: one line each, opened to read it. */
import { Icon } from "@/ui";
import type { AttachedBody } from "../askBox/model";
import { Fold } from "./Folds";
import { ReferencedText } from "../ReferenceChip";
import styles from "./AttachedContext.module.css";

export function AttachedContext({ id, list, cwd }: { id: string; list: readonly AttachedBody[]; cwd: string }) {
  return list.map((c, i) => (
    <Fold
      key={`${c.label}:${c.body.length}`}
      id={`context:${id}:${i}`}
      className={styles.context}
      summary={
        <summary className={styles.head}>
          <Icon name="chevron-right" size={12} className={styles.chevron} />
          <span className={styles.label}>{c.label}</span>
        </summary>
      }
    >
      <div className={styles.body}>
        <ReferencedText text={c.body} cwd={cwd} />
      </div>
    </Fold>
  ));
}

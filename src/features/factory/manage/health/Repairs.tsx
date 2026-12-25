/** What was fixed without asking: the same rows, and the one that is a habit by now can be stopped. */
import { useState } from "react";
import type { HealthRepair } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { when } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { withNames } from "../../shared/names";
import { CodeText, LinkedText } from "../../shared/ui";
import { repeated, repairWords } from "../healthWords";
import { RowList } from "./RowList";
import { FoldRow, RowMeta } from "./SuggestionRow";
import styles from "./row.module.css";

/** Rows the list shows before "Show All". */
const SHOWN = 6;

function Repair({
  repair: r,
  onStop,
}: {
  repair: HealthRepair;
  onStop: ((lesson: string, name: string) => void) | null;
}) {
  const { lesson } = r;
  const { title, text, cause, tech, note } = repairWords(r);
  const last = r.atMs.at(-1);
  const name = withNames(worded(title)).replaceAll("`", "");
  return (
    <FoldRow
      id={r.id}
      icon={<Icon name="check" size={14} />}
      tone="success"
      title={<CodeText>{title}</CodeText>}
      name={name}
      meta={<RowMeta count={repeated(r.atMs)} tip={last === undefined ? undefined : when(last)} tasks={r.tasks} />}
      line={<LinkedText names>{text}</LinkedText>}
      stays
      action={
        onStop &&
        lesson && (
          <Button size="small" variant="ghost" onClick={() => onStop(lesson.id, name)}>
            Stop Doing That
          </Button>
        )
      }
    >
      <div className={styles.repair}>
        {cause && (
          <p>
            <LinkedText names>{cause}</LinkedText>
          </p>
        )}
        {tech && <code>{tech}</code>}
        <span>{note}</span>
      </div>
    </FoldRow>
  );
}

export function Repairs({
  repairs,
  onStop,
}: {
  repairs: readonly HealthRepair[];
  /** `null` where nothing can be answered. */
  onStop: ((lesson: string, name: string) => void) | null;
}) {
  const [all, setAll] = useState(false);
  if (repairs.length === 0) return null;
  return (
    <RowList
      title="Fixed by itself"
      list="fixed"
      after={
        repairs.length > SHOWN && (
          <Button size="small" variant="ghost" className={styles.all} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show Less" : "Show All"}
          </Button>
        )
      }
    >
      {(all ? repairs : repairs.slice(0, SHOWN)).map((r) => (
        <Repair key={r.id} repair={r} onStop={onStop} />
      ))}
    </RowList>
  );
}

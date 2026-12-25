/** What a person asks before going home, in the board's bar: what goes on without them, and what it takes. */
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { isFixed, needYouText, workNow } from "./model";
import styles from "./work.module.css";

export function GoingHome({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { total, asking } = workNow(factory);
  // Paused, nothing goes on, and the line over the board says so.
  if (isFixed(factory) || factory.paused || (total === 0 && asking === 0)) return null;
  // A server goes on by itself.
  const awake = total > 0 && factory.host.kind === "thisComputer";
  const goesOn = total === 0 ? tx("nothing goes on") : total === 1 ? tx("1 task goes on") : tx`${total} tasks go on`;
  const needs = asking > 0 ? needYouText(tx, asking) : null;
  const short = [goesOn, needs].filter(Boolean).join(" · ");
  const line = tx`If you leave: ${short}`;
  const stay = tx("Keep this computer awake.");
  return (
    <div className={styles.leaving}>
      <button
        type="button"
        aria-label={awake ? `${line}. ${stay}` : line}
        data-tooltip-focus=""
        onClick={() => void executeAction("file.settings", "factory")}
        {...tooltipAttrs(
          [
            line,
            awake && tx("The team works only while this computer is awake."),
            tx("Click for what happens when you quit."),
          ]
            .filter(Boolean)
            .join("\n"),
          undefined,
          true,
        )}
      >
        <Icon name="clock" size={14} />
        <span className={styles.leavingLine}>{line}</span>
        {awake && <span className={styles.leavingAwake}>{stay}</span>}
      </button>
    </div>
  );
}

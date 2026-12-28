/** What a command printed. It is text: nothing in it is run, linked or read as markup. */
import { useMemo, useState } from "react";
import { useTx } from "@/platform/i18n";
import { Icon, tooltipAttrs } from "@/ui";
import { stripAnsi } from "@/ui/ansi";
import type { StepBody } from "../types";
import styles from "../follow.module.css";

/** So many lines are drawn before the person asks for those above. */
const DRAWN = 300;

/** `onConsole`: the run is one of the IDE, whose console has every line. `secret`: something was found and hidden. */
export function Output({ body, secret, onConsole }: { body: StepBody; secret: boolean; onConsole?: () => unknown }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const lines = useMemo(() => (body.output ?? "").replace(/\n$/, "").split("\n"), [body.output]);
  const from = all ? 0 : Math.max(0, lines.length - DRAWN);
  const hidden = useMemo(() => new Set(secret ? body.hiddenLines : []), [secret, body.hiddenLines]);
  const above = from + body.earlierLines;
  const more = above === 1 ? tx("1 earlier line") : tx`${above} earlier lines`;
  if (body.output === null) return null;
  return (
    <div className={styles.output} data-follow-output="">
      {above > 0 &&
        (from > 0 || onConsole ? (
          <button
            type="button"
            className={styles.link}
            onClick={() => (from > 0 ? setAll(true) : void onConsole?.())}
            {...tooltipAttrs(from > 0 ? tx("Show Them") : tx("Open the Console"), undefined, true)}
          >
            {more}
          </button>
        ) : (
          <div className={styles.muted}>{more}</div>
        ))}
      {lines.slice(from).map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a line is known by its place in the output
        <div key={from + i} className={styles.outLine}>
          {stripAnsi(line)}
          {hidden.has(from + i) && (
            <span
              className={styles.lock}
              role="img"
              aria-label={tx("Hidden: it looks like a key")}
              {...tooltipAttrs(tx("Hidden: it looks like a key"), undefined, true)}
            >
              <Icon name="lock" size={14} />
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

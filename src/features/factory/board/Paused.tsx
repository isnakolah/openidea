/** The factory is paused: the state as the Lead's line says it, and the way out of it. */
import { useId } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { IconButton, tooltipAttrs } from "@/ui";
import { stopRunningProcesses, usePaneShown } from "@/workbench/contributions";
import { useKeyboardGoesOn } from "./goesOn";
import { isFixed } from "./model";
import { useLeadLineShown, usePaused, type PausedSaid } from "./pausedState";
import styles from "./lead.module.css";
import work from "./work.module.css";

/** The word, and why when there is a reason. `alone`: nothing stands before it. */
export function PausedState({ said, alone = false }: { said: PausedSaid; alone?: boolean }) {
  const tx = useTx();
  const { ending, why, whole } = said;
  const word = alone ? (ending ? tx("Pausing") : tx("Paused")) : ending ? tx("pausing") : tx("paused");
  // Its tooltip has the whole reason already: the one of cut-off text would show nothing else.
  return (
    <span className={styles.state} data-paused-state="" data-no-tooltip="" {...tooltipAttrs(whole, undefined, true)}>
      <small>{word}</small>
      {why && <small>{why}</small>}
    </span>
  );
}

/** Pause, or Resume with what is to know before it. One button, so that the keyboard stays on it. */
export function PauseTools({ paused, said }: { paused: boolean; said: PausedSaid | null }) {
  const tx = useTx();
  const id = useId();
  const names = said?.runs.join(", ");
  return (
    <>
      {names && (
        <IconButton
          icon="stop"
          title={tx`Stop ${names}`}
          data-tooltip-focus=""
          onClick={(e) => {
            // It goes when they have ended.
            (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus({ preventScroll: true });
            void stopRunningProcesses(false);
          }}
        />
      )}
      <IconButton
        icon={paused ? "resume" : "pause"}
        title={paused ? "Resume the Factory" : "Pause the Factory"}
        data-tooltip-focus=""
        aria-describedby={said ? id : undefined}
        onClick={() => void executeAction(paused ? "factory.resume" : "factory.pause")}
        {...(said && tooltipAttrs(`${tx("Resume the Factory")}\n${said.whole}`, undefined, true))}
      />
      {said && (
        <span id={id} className={styles.unseen} role="status">
          {said.whole}
        </span>
      )}
    </>
  );
}

/** Over the pages of the Work tab, while the Lead's line is not on screen to say it. */
export function PausedSign({ factory }: { factory: FactorySnapshot }) {
  const inLine = useLeadLineShown();
  const shown = usePaneShown();
  const wanted = !inLine && !isFixed(factory);
  const said = usePaused(factory, wanted && shown);
  const goesOn = useKeyboardGoesOn();
  if (!said || !wanted) return null;
  return (
    <div className={work.paused} data-paused-sign="" {...goesOn}>
      <span className={styles.who}>
        <i data-tone="warn" aria-hidden="true" />
        <PausedState said={said} alone />
      </span>
      <PauseTools paused said={said} />
    </div>
  );
}

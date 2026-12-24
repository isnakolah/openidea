import { useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Button, Dialog } from "@/ui";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { useKeyboardFromTab } from "../shared/pageFocus";
import { refreshFactory } from "../store";
import styles from "./board.module.css";

/** Work in a project whose factory was turned off. */
export function TurnedOff() {
  const tx = useTx();
  const page = useRef<HTMLDivElement>(null);
  useKeyboardFromTab(page);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnOn = async (fresh: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await factoryClient().turnOn(fresh);
      setAsking(false);
      await refreshFactory();
      if (fresh) await executeAction("factory.setup.enable");
    } catch (e) {
      setError(worded(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  };
  const problem = error && (
    <p role="alert" className={styles.problem}>
      {error}
    </p>
  );
  return (
    <div ref={page} className={styles.off}>
      <b>{tx("This project's factory is turned off. Its record is kept.")}</b>
      <p>{tx("Turn it on to go on with the same cards, conversations and versions.")}</p>
      {!asking && problem}
      <div>
        <Button variant="primary" disabled={busy} onClick={() => void turnOn(false)}>
          Turn On
        </Button>
        <Button disabled={busy} onClick={() => setAsking(true)}>
          Start Over…
        </Button>
      </div>
      {asking && (
        <Dialog
          open
          title="Start over with a new factory?"
          width={460}
          onClose={() => setAsking(false)}
          buttons={[
            { label: "Cancel", role: "cancel", autoFocus: true, disabled: busy },
            { label: "Start Over", role: "default", disabled: busy, onClick: () => void turnOn(true) },
          ]}
        >
          <div className={styles.startOver}>
            <p>
              {tx(
                "The board starts empty: the cards, conversations and decisions of the old factory no longer show here.",
              )}
            </p>
            <p>{tx("The old record is moved aside, not deleted.")}</p>
            <p>{tx("Then this project is read again, and you review the new plan before anything starts.")}</p>
            {problem}
          </div>
        </Dialog>
      )}
    </div>
  );
}

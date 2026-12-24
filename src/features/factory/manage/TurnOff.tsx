/** Turning the factory off: its work is saved first, and nothing it wrote is removed. */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Dialog, T } from "@/ui";
import { factoryClient } from "../client";
import { refreshFactory } from "../store";
import { Lines, Problem } from "./parts";
import styles from "./manage.module.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function TurnOffButton({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setOpen(false);
    setError(null);
  };
  const turnOff = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await factoryClient().turnOff();
      close();
      await refreshFactory();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Turn Off the Factory…</Button>
      {open && (
        <Dialog
          open
          title={tx`Turn off the factory of ${factory.title}?`}
          width={480}
          onClose={close}
          buttons={[
            { label: "Cancel", role: "cancel" },
            { label: "Turn Off", role: "default", onClick: () => void turnOff() },
          ]}
        >
          <div className={styles.form}>
            <Lines
              icon="check"
              items={[
                tx("Work in progress is paused and saved."),
                tx("The record, the conversations and the proof stay."),
                tx("The files in .openidea/factory/, the worktrees and every version stay."),
              ]}
            />
            <p className={styles.muted}>
              <T>No agent works on this project until you enable the factory again.</T>
            </p>
            {error && <Problem>{error}</Problem>}
          </div>
        </Dialog>
      )}
    </>
  );
}

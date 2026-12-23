/** The factory could not be read: whether there is one is not known, so nothing else is offered. */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import { Button, Icon } from "@/ui";
import { refreshFactory, useFactory } from "../store";
import { worded } from "./hostWords";
import styles from "./unread.module.css";

export function Unread() {
  const tx = useTx();
  const why = useFactory((s) => s.unread);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <p role="alert" className={styles.why}>
        <Icon name="warning" size={14} />
        <span>
          {tx("The factory could not be read.")} {why && worded(why)}
        </span>
      </p>
      <Button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void refreshFactory().finally(() => setBusy(false));
        }}
      >
        Try Again
      </Button>
    </>
  );
}

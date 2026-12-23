/** Under Planned: what was set aside, and the way back for each of it. */
import { useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import { Button, Icon, Popup } from "@/ui";
import { act } from "../store";
import { worded } from "../shared/hostWords";
import { nameOf, withNames } from "../shared/names";
import styles from "./board.module.css";

export function SetAside({ cards, fixed }: { cards: readonly TaskCard[]; fixed: boolean }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  if (!cards.length) return null;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.below}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="archive" size={14} />
        {tx`Set aside ${cards.length}`}
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-start"
        role="dialog"
        aria-label={tx("Set aside")}
        className={styles.aside}
      >
        <ul>
          {cards.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={styles.asideCard}
                disabled={fixed}
                onClick={() => {
                  setOpen(false);
                  void executeAction("factory.task.open", { task: c.id });
                }}
              >
                <b>
                  {nameOf(c)} {c.title}
                </b>
                <span>{withNames(worded(c.hold?.text || c.line))}</span>
              </button>
              <Button size="small" disabled={fixed} onClick={() => void act({ type: "takeBack", task: c.id })}>
                Take Back
              </Button>
            </li>
          ))}
        </ul>
      </Popup>
    </>
  );
}

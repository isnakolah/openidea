/** Under Planned: what was set aside, and the way back for each of it. */
import { useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import { Button, Popup, StatusMark } from "@/ui";
import { act } from "../store";
import { worded } from "../shared/hostWords";
import { plainNames, taskTitle } from "../shared/names";
import { focusCard } from "./menu";
import styles from "./board.module.css";

/** What the host says of a card that waits since a start without tasks: the team never had it. */
const LEFT_AT_START = "The factory started without tasks.";

export function SetAside({ cards, fixed }: { cards: readonly TaskCard[]; fixed: boolean }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** Its row goes: the keyboard goes on to the next one, and with the last one to its card. */
  const takeBack = async (task: number, at: number) => {
    const last = cards.length === 1;
    if (!(await act({ type: "takeBack", task }))) return;
    if (last) return focusCard(task);
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body && !list.current?.parentElement?.contains(document.activeElement))
        return;
      const rows = list.current?.querySelectorAll<HTMLElement>("[data-take-back]") ?? [];
      rows[Math.min(at, rows.length - 1)]?.focus();
    });
  };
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
        <StatusMark kind="setAside" />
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
        <ul ref={list}>
          {cards.map((c, i) => (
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
                <b>{taskTitle(c)}</b>
                <span>{plainNames(worded(c.hold?.text || c.line))}</span>
              </button>
              <Button size="small" data-take-back="" disabled={fixed} onClick={() => void takeBack(c.id, i)}>
                {c.hold?.text === LEFT_AT_START ? tx("Hand to Team") : tx("Take Back")}
              </Button>
            </li>
          ))}
        </ul>
      </Popup>
    </>
  );
}

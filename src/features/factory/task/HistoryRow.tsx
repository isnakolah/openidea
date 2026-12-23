/** One line of a task's history: what happened, who did it and when. */
import { memo, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { LeadChange } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { clock } from "../shared/format";
import { worded } from "../shared/hostWords";
import { calledIn, piecesOf } from "../shared/mentions";
import { useMembers } from "../shared/MessageText";
import { taskName } from "../shared/names";
import { act, useFactory } from "../store";
import styles from "./Activity.module.css";
import type { HistoryKind, HistoryLine } from "./historyLines";

/** For a line that brings no sign of its own. */
const SIGN: Record<HistoryKind, string> = {
  status: "arrow-right",
  jira: "ticket",
  pullRequest: "toolwindow-pull-requests",
  code: "branch",
  decision: "check",
};

/** "Linked CRT-733 (named in its title)": taking it back is called what it does. */
const LINKED = /^Linked [A-Z][A-Z0-9]*-\d/;

/** Bold words, code and names in one line. Nothing in it is a control: the line itself may be one. */
function Words({ text }: { text: string }) {
  const tx = useTx();
  const members = useMembers();
  const factory = useFactory((s) => s.factory);
  return piecesOf(worded(text)).map((p, i) => {
    switch (p.type) {
      case "bold":
        // oxlint-disable-next-line react/no-array-index-key -- the pieces of one line never change places
        return <b key={i}>{p.text}</b>;
      case "code":
        // oxlint-disable-next-line react/no-array-index-key -- as above
        return <code key={i}>{p.text}</code>;
      case "mention":
        return p.text === "You" ? tx("You") : calledIn(p.text, members);
      case "task":
        return taskName(Number(p.text), factory);
      default:
        return p.text;
    }
  });
}

/** `undo`: what the line tells can still be taken back. */
export const HistoryRow = memo(function HistoryRow({ line, undo }: { line: HistoryLine; undo?: LeadChange }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const takeBack = async ({ id }: LeadChange) => {
    setBusy(true);
    const undone = await act({ type: "undoChange", change: id });
    setBusy(false);
    // The button is gone with what it took back.
    if (undone) row.current?.focus({ preventScroll: true });
  };
  const words = <Words text={line.text} />;
  return (
    <div ref={row} tabIndex={-1} className={styles.history} data-kind={line.kind}>
      <span className={styles.sign} aria-hidden="true">
        {line.icon ?? <Icon name={SIGN[line.kind]} size={14} />}
      </span>
      {line.open ? (
        <button
          type="button"
          className={styles.what}
          onClick={line.open}
          {...tooltipAttrs(line.detail, undefined, true)}
        >
          {words}
        </button>
      ) : (
        <span className={styles.what} {...tooltipAttrs(line.detail, undefined, true)}>
          {words}
        </span>
      )}
      {undo && (
        <button type="button" className={styles.link} disabled={busy} onClick={() => void takeBack(undo)}>
          {LINKED.test(undo.what) ? tx("Unlink") : tx("Undo")}
        </button>
      )}
      {!line.named && line.who && <span className={styles.by}>{line.who}</span>}
      <time>{clock(line.atMs)}</time>
    </div>
  );
});

/** What a line of the history says, the same in the activity and beside the page. */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { worded } from "../shared/hostWords";
import { StatusMark } from "@/ui";
import { calledIn, piecesOf } from "../shared/mentions";
import { useMembers } from "../shared/people";
import { taskName } from "../shared/names";
import { useFactory } from "../store";
import type { HistoryLine } from "./historyLines";
import styles from "./HistoryWords.module.css";

const MARKED = /\*\*(.+?)\*\*|`([^`]+)`/g;

/** Names and code in a text of the page's own. A name is what somebody is called: nothing in it is read. */
function marked(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let from = 0;
  for (const found of text.matchAll(MARKED)) {
    if (found.index > from) out.push(text.slice(from, found.index));
    const [whole, name, code] = found;
    out.push(name ? <b key={found.index}>{name.replaceAll("`", "")}</b> : <code key={found.index}>{code}</code>);
    from = found.index + whole.length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

export const Marked = ({ text }: { text: string }) => marked(text);

/** The factory's own sentence, with the names of its members and tasks. */
function Recorded({ text }: { text: string }) {
  const tx = useTx();
  const members = useMembers();
  const factory = useFactory((s) => s.factory);
  return piecesOf(worded(text)).map((p, i) => {
    switch (p.type) {
      case "bold":
        // oxlint-disable-next-line react/no-array-index-key -- the pieces of one line never change places
        return <b key={i}>{p.text.replaceAll("`", "")}</b>;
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

/** Nothing in it is a control: the line itself may be one. */
export function HistoryWords({ line }: { line: Pick<HistoryLine, "text" | "change" | "recorded"> }) {
  const { change } = line;
  return (
    <span className={styles.words}>
      {change ? (
        <>
          {change.what}{" "}
          {change.from && (
            <>
              {change.was ? (
                <StatusMark kind={change.was} label={change.from} tip={null} size={12} look="past" />
              ) : (
                change.from
              )}
              {" → "}
            </>
          )}
          {change.mark ? (
            <StatusMark kind={change.mark} label={change.to} tip={null} size={12} className={styles.now} />
          ) : (
            <b>{change.to}</b>
          )}
          {change.after && (
            <>
              {" "}
              <Marked text={change.after} />
            </>
          )}
        </>
      ) : line.recorded ? (
        <Recorded text={line.text} />
      ) : (
        <Marked text={line.text} />
      )}
    </span>
  );
}

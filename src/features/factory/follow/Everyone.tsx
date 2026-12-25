/** The whole team in rows: who needs the person, who works, who waits and for what. */
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { StatusMark, tooltipAttrs } from "@/ui";
import { age } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { nameOf, titleBeside } from "../shared/names";
import { RoleFace } from "../shared/RoleFace";
import { TaskStatus } from "../shared/TaskStatus";
import { openTask } from "../task/open";
import styles from "./follow.module.css";
import type { Target } from "./kind";
import { Answers } from "./Note";
import type { FollowRow } from "./rows";
import { StepIcon } from "./Stage";

function Mark({ row: { card, group, decision, number } }: { row: FollowRow }) {
  if (!card) return null;
  if (decision) return <StatusMark kind="needsYou" />;
  if (group === "needs" && card.state !== "needsYou") return <StatusMark kind="failed" />;
  if (group === "waits" && number !== null) return <StatusMark kind="waiting" />;
  return <TaskStatus state={card.state} iconOnly />;
}

interface RowProps {
  row: FollowRow;
  factory: FactorySnapshot;
  first: boolean;
  onPick: (target: Target) => void;
}

function Row({ row, factory, first, onPick }: RowProps) {
  const tx = useTx();
  const { member, card, doing, evidence, step, sinceMs, number, decision, target } = row;
  const who = calledIn(member.name, factory.members);
  const name = card ? nameOf(card) : tx("Lead");
  // Work that has not begun has no step to show: its task says what it waits for.
  const open = () => (number === null && card ? void openTask(card.id) : onPick(target));
  const tip = number === null && card ? tx`Open ${name}` : tx`Follow ${name}`;
  return (
    <li className={styles.row} data-follow-row={card?.id ?? "lead"} data-group={row.group}>
      <RoleFace role={member.role} size={22} title={who} />
      <div className={styles.rowWords}>
        <button
          type="button"
          className={styles.rowOpen}
          data-follow-open=""
          data-page-first={first ? "" : undefined}
          onClick={open}
          {...tooltipAttrs(tip, number === null ? undefined : String(number), true)}
        >
          {doing}
        </button>
        <div className={styles.rowAbout}>
          <span>{who}</span>
          {card && <span className={styles.ref}>{name}</span>}
          <span className={styles.rowTitle}>{card ? titleBeside(card) : tx("the whole board")}</span>
        </div>
      </div>
      {decision && <Answers decision={decision} most={2} onWords={open} />}
      {evidence && (
        <span className={styles.evidence}>
          {step && <StepIcon step={step} />}
          {evidence}
        </span>
      )}
      <span className={styles.rowTime}>{number === null ? "" : age(sinceMs)}</span>
      <span className={styles.rowMark}>
        <Mark row={row} />
      </span>
      <span className={styles.rowKey} aria-hidden="true">
        {number}
      </span>
    </li>
  );
}

export function Everyone({
  rows,
  factory,
  onPick,
}: Pick<RowProps, "factory" | "onPick"> & { rows: readonly FollowRow[] }) {
  const tx = useTx();
  const groups = [
    { id: "needs", name: tx("Needs you") },
    { id: "works", name: factory.paused ? tx("Paused") : tx("Working") },
    { id: "waits", name: tx("Waits") },
  ].map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.id) }));
  return (
    <div className={styles.everyone} data-follow-everyone="">
      {groups
        .filter((g) => g.rows.length > 0)
        .map((g) => (
          <section key={g.id} aria-label={g.name}>
            <h2 className={styles.groupHead}>
              {g.name}
              <span>{g.rows.length}</span>
            </h2>
            <ul>
              {g.rows.map((row) => (
                <Row key={row.card?.id ?? "lead"} row={row} factory={factory} first={row === rows[0]} onPick={onPick} />
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

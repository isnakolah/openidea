/** The top of the tab: everyone, or one of the tasks at work by the face of who has it. */
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Icon, IconButton, StatusMark, tooltipAttrs } from "@/ui";
import { calledIn } from "../shared/mentions";
import { nameOf, titleBeside } from "../shared/names";
import { RoleFace } from "../shared/RoleFace";
import styles from "./follow.module.css";
import type { FollowRow } from "./rows";
import type { Target } from "./kind";

export const sameTarget = (a: Target, b: Target): boolean =>
  a.type === b.type && (a.type !== "task" || (b.type === "task" && a.task === b.task));

function Flag({ row: { group, decision } }: { row: FollowRow }) {
  if (group === "works") return null;
  return <StatusMark kind={group === "waits" ? "waiting" : decision ? "needsYou" : "failed"} size={12} tip={null} />;
}

function Face({ row, factory, isOn, onPick }: FaceProps) {
  const tx = useTx();
  const { member, card, doing, number } = row;
  const who = calledIn(member.name, factory.members);
  const about = card ? `${who}, ${nameOf(card)} ${titleBeside(card)}: ${doing}` : `${who}: ${doing}`;
  return (
    <button
      type="button"
      className={styles.face}
      aria-current={isOn ? "page" : undefined}
      aria-label={about}
      data-follow-face={card?.id ?? "lead"}
      onClick={() => onPick(row.target)}
      {...tooltipAttrs(about, String(number), true)}
    >
      <RoleFace role={member.role} title={who} />
      <span className={card ? styles.faceRef : undefined}>{card ? nameOf(card) : tx("Lead")}</span>
      <Flag row={row} />
    </button>
  );
}
interface FaceProps {
  row: FollowRow;
  factory: FactorySnapshot;
  isOn: boolean;
  onPick: (target: Target) => void;
}

/** "5 working, 2 need you". */
function useSummary(rows: readonly FollowRow[], paused: boolean): string {
  const tx = useTx();
  if (paused) return tx("Paused");
  const works = rows.filter((r) => r.group === "works").length;
  const needs = rows.filter((r) => r.group === "needs").length;
  return [
    works > 0 && tx`${works} working`,
    needs > 0 && (needs === 1 ? tx("1 needs you") : tx`${needs} need you`),
  ]
    .filter(Boolean)
    .join(", ");
}

interface WhoProps {
  rows: readonly FollowRow[];
  factory: FactorySnapshot;
  target: Target;
  onPick: (target: Target) => void;
  onLeave: () => void;
  /** The key that goes back. */
  leaveKey: string | undefined;
}

export function Who({ rows, factory, target, onPick, onLeave, leaveKey }: WhoProps) {
  const tx = useTx();
  const summary = useSummary(rows, factory.paused);
  const all = target.type === "everyone";
  return (
    <div className={styles.who} role="toolbar" aria-label={tx("Who to follow")}>
      <button
        type="button"
        className={styles.face}
        aria-current={all ? "page" : undefined}
        onClick={() => onPick({ type: "everyone" })}
        {...tooltipAttrs(tx("Everyone"), "0", true)}
      >
        <Icon name="people" size={16} />
        <span>{tx("Everyone")}</span>
      </button>
      <div className={styles.faces}>
        {rows
          .filter((r) => r.number !== null)
          .map((row) => (
            <Face
              key={row.card?.id ?? "lead"}
              row={row}
              factory={factory}
              isOn={sameTarget(target, row.target)}
              onPick={onPick}
            />
          ))}
      </div>
      {all && summary && <span className={styles.summary}>{summary}</span>}
      <IconButton
        icon="hide"
        title="Back to My Work, and keep following"
        aria-label="Back to My Work"
        shortcut={leaveKey}
        onClick={onLeave}
      />
    </div>
  );
}

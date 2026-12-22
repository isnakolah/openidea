/**
 * Who leads in a session of the project's factory: the member's badge (`B1`) and the person's.
 * The one in front leads; apart, the person looks elsewhere and the number says how far the
 * member is ahead. The line's button and menu change it.
 */
import clsx from "clsx";
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { tooltipAttrs } from "@/ui";
import { isBusy } from "../model";
import { usePause } from "../pause";
import { isFollowing } from "./followState";
import { useFollow } from "./followStore";
import { stepsAhead } from "./pacer";
import styles from "./MemberMarks.module.css";

export type Seat = NonNullable<AgentTask["factory"]>;

/** "Builder-1" → "Builder 1". */
export const seatName = (seat: Seat) => seat.member.replace(/-/g, " ");

/** "Builder-1" → "B1". */
export function badgeOf(seat: Seat): string {
  const [word = "", number = ""] = seat.member.split("-");
  return `${word.charAt(0).toUpperCase()}${/^\d+$/.test(number) ? number : ""}`;
}

export function MemberMarks({ task, seat }: { task: AgentTask; seat: Seat }) {
  const tx = useTx();
  const paused = usePause((s) => !!s.states.get(task.id)?.paused);
  const away = useFollow((s) => !isFollowing(s.follow));
  const ahead = useFollow((s) => stepsAhead(s));
  const name = seatName(seat);
  const working = isBusy(task.status);
  const you = working && paused;
  const label = you
    ? tx`You have the lead, and ${name} waits`
    : !working
      ? tx`${name} has finished`
      : away
        ? tx`${name} leads, and you look elsewhere`
        : tx`${name} leads, and you are with it`;
  const badge = <span className={clsx(styles.badge, seat.role === "tester" && styles.tester)}>{badgeOf(seat)}</span>;
  const person = <span className={clsx(styles.badge, styles.you)}>{tx("You").charAt(0)}</span>;
  return (
    <span
      className={clsx(styles.marks, away && styles.apart)}
      role="img"
      aria-label={label}
      data-testid="member-marks"
      {...tooltipAttrs(label, undefined, true)}
    >
      {you ? person : badge}
      {away && ahead > 0 && <span className={styles.ahead}>+{Math.min(ahead, 99)}</span>}
      {you ? badge : person}
    </span>
  );
}

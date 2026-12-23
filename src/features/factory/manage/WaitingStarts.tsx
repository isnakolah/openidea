/** The starts that wait at a limit, in their order, and what the person can do about their own. */
import { useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, HoldReason, WaitingStart } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { LinkedText } from "../shared/ui";
import { doNotStart, startNow } from "./changeLimits";
import { queueText, reasonOf } from "./limits";
import { keyTip } from "./rowKeys";
import styles from "./limits.module.css";

/** What a start can go past once. Money and an open question are answered first. */
const PASSABLE: readonly HoldReason[] = ["capacity", "memory", "disk"];

function YourStart({ start, name, named }: { start: WaitingStart; name: string; named: boolean }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const { id } = start;
  const run = async (what: () => Promise<unknown>) => {
    const popup = row.current?.closest<HTMLElement>("[data-popup]");
    setBusy(true);
    await what();
    setBusy(false);
    // The button is gone with its row: the focus stays in the popup.
    if (popup?.isConnected && document.activeElement === document.body) popup.focus({ preventScroll: true });
  };
  return (
    <div ref={row} className={styles.yours}>
      {named && <span className={styles.yourName}>{name}</span>}
      {id && PASSABLE.includes(start.reason) && (
        <Button
          size="small"
          {...keyTip([named && name, tx("Go past the limit this once")].filter(Boolean).join("\n"))}
          aria-label={named ? tx`Start Now: ${name}` : undefined}
          disabled={busy}
          onClick={() => void run(() => startNow(id, name))}
        >
          Start Now
        </Button>
      )}
      <Button
        size="small"
        variant="ghost"
        aria-label={named ? tx`Do Not Start ${name}` : undefined}
        {...(named ? keyTip(name) : {})}
        disabled={busy}
        onClick={() => void run(() => doNotStart(start, name))}
      >
        Do Not Start
      </Button>
    </div>
  );
}

interface WaitingStartsProps {
  factory: FactorySnapshot;
  starts: readonly WaitingStart[];
  /** A task was opened from here. */
  onLeave?: () => void;
}

export function WaitingStarts({ factory, starts, onLeave }: WaitingStartsProps) {
  const tx = useTx();
  const [first] = starts;
  if (!first) return null;
  const names = queueText(starts, factory.cards);
  const n = starts.length;
  const yours = starts.flatMap((start) => (start.yours && start.config ? [{ start, name: start.config }] : []));
  return (
    <div className={styles.wait}>
      <Icon name="hourglass" size={12} />
      <div>
        {/* What is opened from here takes the popup's place, once its link has done so. */}
        <span
          role="status"
          onClickCapture={(e) => onLeave && (e.target as Element).closest("button") && setTimeout(onLeave)}
        >
          <LinkedText>{reasonOf(first, factory.usage)}</LinkedText>{" "}
          <LinkedText>
            {n === 1
              ? tx`1 start waits and goes on by itself: ${names}.`
              : tx`${n} starts wait and go on by themselves: ${names}.`}
          </LinkedText>
        </span>
        {yours.map(({ start, name }, i) => (
          <YourStart
            key={start.id ?? `${start.place}:${name}:${i}`}
            start={start}
            name={name}
            named={yours.length > 1}
          />
        ))}
      </div>
    </div>
  );
}

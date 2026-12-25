/** The starts that wait at a limit, in their order, and what the person can do about their own. */
import { useRef } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, WaitingStart } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { isPassable } from "../shared/passable";
import { LinkedText } from "../shared/ui";
import { doNotStart, startNow } from "./changeLimits";
import { queueText, reasonOf } from "./limits";
import { useOnce } from "./once";
import { keyTip } from "./rowKeys";
import styles from "./limits.module.css";

function YourStart({ start, name, named }: { start: WaitingStart; name: string; named: boolean }) {
  const tx = useTx();
  const { busy, once } = useOnce();
  const row = useRef<HTMLDivElement>(null);
  const { id } = start;
  const run = async (what: () => Promise<unknown>) => {
    const popup = row.current?.closest<HTMLElement>("[data-popup]");
    const list = row.current?.parentElement;
    const page = row.current?.closest<HTMLElement>("[data-fields]");
    // The button is gone with its row: the focus stays in the popup, or goes on in the page.
    const goOn = () => {
      if (document.activeElement !== document.body) return;
      const next = list?.isConnected ? list.querySelector<HTMLElement>("[data-start]") : null;
      (popup?.isConnected ? popup : (next ?? page?.querySelector<HTMLElement>("h1")))?.focus({ preventScroll: true });
    };
    await once(what);
    goOn();
    setTimeout(goOn);
  };
  return (
    <div ref={row} className={styles.yours}>
      {named && <span className={styles.yourName}>{name}</span>}
      {id && isPassable(start.reason) && (
        <Button
          size="small"
          data-start=""
          {...keyTip([named && name, tx("Go past the limit this once")].filter(Boolean).join("\n"))}
          aria-label={named ? tx`Start Now: ${name}` : undefined}
          aria-disabled={busy}
          onClick={() => void run(() => startNow(id, name))}
        >
          Start Now
        </Button>
      )}
      <Button
        size="small"
        variant="ghost"
        data-start=""
        aria-label={named ? tx`Do Not Start ${name}` : undefined}
        {...(named ? keyTip(name) : {})}
        aria-disabled={busy}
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

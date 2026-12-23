/** Above the diff: why the shown file is where it is, and what the person can do about it. */
import clsx from "clsx";
import type { ReactNode } from "react";
import { Button, Icon } from "@/ui";
import { MotionGroup } from "@/ui/motion";
import type { Reason } from "./reasons";
import styles from "./sheet.module.css";

export interface BarAct {
  label: string;
  detail?: string | null;
  run: () => void;
}

interface ReasonBarProps {
  /** The file and where it stands: other words fade in. */
  of: string;
  reason: Reason;
  title: ReactNode;
  /** `title` as text. */
  name: string;
  children: ReactNode;
  acts: readonly BarAct[];
  /** It waits for the person: the first answer is the one to give. */
  waits: boolean;
  busy: boolean;
}

export function ReasonBar({ of, reason, title, name, children, acts, waits, busy }: ReasonBarProps) {
  return (
    <div role="group" aria-label={name} className={clsx(styles.bar, waits && styles.barWaits)}>
      <MotionGroup className={styles.said} when={of} page={of}>
        <span className={styles.icon} data-tone={reason.tone} aria-hidden="true">
          <Icon name={reason.icon} size={14} />
        </span>
        <p>
          <strong>{title}</strong>
          {children && <> {children}</>}
        </p>
      </MotionGroup>
      {acts.length > 0 && (
        <div className={styles.acts}>
          {acts.map(({ label, detail, run }, i) => (
            <Button
              key={label}
              size="small"
              variant={waits && i === 0 ? "primary" : "secondary"}
              title={detail || undefined}
              disabled={busy}
              onClick={run}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

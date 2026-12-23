import type { ComponentProps, ReactNode } from "react";
import clsx from "clsx";
import { useGivenTx } from "@/platform/i18n";
import styles from "./ToolbarGroup.module.css";

/**
 * A main toolbar control made of several parts (checkout, run, session): a soft tint on the frame,
 * so it reads as one thing without a border. Each part fills it from top to bottom. `flat`: without
 * the tint, as buttons side by side that each show their own highlight.
 */
export function ToolbarGroup({
  "aria-label": label,
  className,
  flat,
  ...rest
}: Omit<ComponentProps<"div">, "role"> & { "aria-label": string; flat?: boolean }) {
  const given = useGivenTx();
  return (
    <div
      role="group"
      aria-label={given(label)}
      className={clsx(styles.group, flat && styles.flat, className)}
      {...rest}
    />
  );
}

/** The group's name: one width whatever the text, which ends in an ellipsis when it is longer. */
export function ToolbarGroupName({ children }: { children: ReactNode }) {
  return (
    <span className={styles.name} data-toolbar-label="fixed">
      {children}
    </span>
  );
}

/** The class for the arrow on a group's name: compact mode leaves it out, as the whole name opens the list. */
export const toolbarGroupChevron = styles.chevron;

export function ToolbarGroupDivider() {
  return <span className={styles.divider} aria-hidden="true" />;
}

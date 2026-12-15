import type { ComponentProps, ReactNode } from "react";
import clsx from "clsx";
import { useGivenTx } from "@/platform/i18n";
import styles from "./ToolbarGroup.module.css";

/**
 * A main toolbar control made of several buttons (run, session): an island on the frame, so it
 * reads as one thing without a border. Its width never follows the name it shows.
 */
export function ToolbarGroup({
  "aria-label": label,
  className,
  ...rest
}: Omit<ComponentProps<"div">, "role"> & { "aria-label": string }) {
  const given = useGivenTx();
  return <div role="group" aria-label={given(label)} className={clsx(styles.group, className)} {...rest} />;
}

/** The group's name: one width whatever the text, which ends in an ellipsis when it is longer. */
export function ToolbarGroupName({ children }: { children: ReactNode }) {
  return (
    <span className={styles.name} data-toolbar-label="fixed">
      {children}
    </span>
  );
}

export function ToolbarGroupDivider() {
  return <span className={styles.divider} aria-hidden="true" />;
}

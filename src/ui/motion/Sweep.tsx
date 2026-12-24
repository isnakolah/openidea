import clsx from "clsx";
import styles from "./motion.module.css";

/** Runs along a line while nobody can say how far it is; under reduced motion it fills the line and stands still. */
export const Sweep = ({ className }: { className?: string }) => (
  <span className={clsx(styles.sweep, className)} aria-hidden="true" />
);

import styles from "./motion.module.css";

/** Somebody writes. The words beside it say who; it stands still under reduced motion. */
export function Dots() {
  return (
    <span className={styles.dots} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

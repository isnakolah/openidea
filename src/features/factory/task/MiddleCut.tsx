/** A name of Git's: where there is no room its middle goes, since both its ends tell it from others. */
import styles from "./MiddleCut.module.css";

/** So much of the end always shows. */
const END = 12;

/** The control around it says the whole name, to the pointer, the keyboard and a screen reader. */
export function MiddleCut({ text }: { text: string }) {
  if (text.length <= END * 2) return text;
  return (
    <span className={styles.cut}>
      <span>{text.slice(0, -END)}</span>
      <span>{text.slice(-END)}</span>
    </span>
  );
}

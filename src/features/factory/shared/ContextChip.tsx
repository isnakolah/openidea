/** What a message is about, on a line of its own over the words: its name, its title, and a way to leave it out. */
import type { ComponentPropsWithoutRef } from "react";
import { useTx } from "@/platform/i18n";
import { Icon, tooltipAttrs } from "@/ui";
import styles from "./ContextChip.module.css";

/** So much of the end stays when the middle is left out. */
const END = 14;
/** A shorter text is only cut where even the chip alone is too narrow. */
const LONG = 40;

/** Where a long text can lose its middle. */
export function halves(text: string): [start: string, end: string] {
  const signs = Array.from(text);
  return signs.length <= LONG ? [text, ""] : [signs.slice(0, -END).join(""), signs.slice(-END).join("")];
}

interface ContextChipProps extends Omit<ComponentPropsWithoutRef<"div">, "title"> {
  icon?: string;
  /** "CRT-733": never cut. */
  name?: string;
  title: string;
  /** More about it, after the whole text in the tooltip. */
  tip?: string;
  /** The remove button's name and, where that says more than needed, its tooltip. Both translated. */
  dropLabel: string;
  dropTip?: string;
  onDrop: () => void;
}

export function ContextChip({
  icon,
  name,
  title,
  tip,
  dropLabel,
  dropTip = dropLabel,
  onDrop,
  ...rest
}: ContextChipProps) {
  const [start, end] = halves(title);
  const full = [[name, title].filter(Boolean).join(" "), tip].filter(Boolean).join("\n");
  return (
    <div className={styles.chip} role="group" {...rest}>
      {icon && <Icon name={icon} size={12} />}
      <span className={styles.words} {...tooltipAttrs(full, undefined, true)}>
        {name && <b>{name}</b>}
        {name && title && " "}
        <span className={styles.start}>{start}</span>
        {end && <span className={styles.end}>{end}</span>}
      </span>
      <button
        type="button"
        aria-label={dropLabel}
        onClick={onDrop}
        {...tooltipAttrs(`${full}\n${dropTip}`, undefined, true)}
        data-tooltip-focus=""
      >
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

/** What goes with a page as a whole: it can't be left out. */
export function ContextTag({ icon, title, tip }: { icon: string; title: string; tip: string }) {
  const tx = useTx();
  return (
    <span className={styles.chip} data-fixed="" {...tooltipAttrs(tx(tip), undefined, true)}>
      <Icon name={icon} size={12} />
      <span className={styles.words}>
        <span className={styles.start}>{title}</span>
      </span>
    </span>
  );
}

/** The line of chips over the words. */
export const ContextLine = (props: ComponentPropsWithoutRef<"div">) => <div {...props} className={styles.line} />;

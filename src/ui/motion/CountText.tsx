import clsx from "clsx";
import { useLayoutEffect, useRef } from "react";
import { calm, isLess } from "./engine";
import styles from "./motion.module.css";
import { EASE, EASE_LEAVE, TIME } from "./names";
import { handBusy } from "./quiet";

/** How far the old value goes and the new one comes. */
const STEP = 8;

/**
 * A number or a few words that change where they stand: more comes from below, less from above. The text of the page is
 * always the new value; the old one is only drawn.
 */
export function CountText({ value, className }: { value: string | number; className?: string }) {
  const root = useRef<HTMLSpanElement>(null);
  const old = useRef<HTMLSpanElement>(null);
  const now = useRef<HTMLSpanElement>(null);
  const shown = useRef(String(value));

  useLayoutEffect(() => {
    const then = shown.current;
    const next = String(value);
    if (then === next) return;
    shown.current = next;
    const [box, gone, here] = [root.current, old.current, now.current];
    if (!box || !gone || !here || typeof here.animate !== "function" || handBusy()) return;
    if (calm()) {
      const fade = here.animate([{ opacity: 0 }, { opacity: 1 }], { duration: TIME.fast });
      return () => fade.cancel();
    }

    const y = isLess(next, then) ? -STEP : STEP;
    const at = (px: number) => `translateY(${px}px)`;
    box.setAttribute("data-rolling", "");
    gone.setAttribute("data-old", then);
    const goes = [
      gone.animate([{ transform: at(0) }, { transform: at(-y) }], { duration: TIME.base, easing: EASE }),
      gone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: TIME.fast, easing: EASE_LEAVE }),
    ];
    const comes = here.animate(
      [
        { transform: at(y), opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: TIME.base - 40, delay: 40, easing: EASE, fill: "backwards" },
    );
    const rest = () => {
      box.removeAttribute("data-rolling");
      gone.removeAttribute("data-old");
    };
    comes.onfinish = rest;
    return () => {
      comes.onfinish = null;
      for (const anim of [...goes, comes]) anim.cancel();
      rest();
    };
  }, [value]);

  return (
    <span ref={root} className={clsx(styles.count, className)}>
      <span ref={old} className={styles.old} aria-hidden="true" />
      <span ref={now} className={styles.now}>
        {value}
      </span>
    </span>
  );
}

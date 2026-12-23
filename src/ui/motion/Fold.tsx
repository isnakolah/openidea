import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { calm } from "./engine";
import styles from "./motion.module.css";
import { EASE, TIME } from "./names";
import { handBusy } from "./quiet";

/**
 * Opens to the height of what is in it and closes to nothing. What is in it is there at once and takes the focus; when
 * closed it is unmounted. Content that changes while it is open is not animated.
 */
export function Fold({
  open,
  children,
  className,
  id,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  // Still drawn while it closes.
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  if (!open && kept && (calm() || handBusy())) setKept(false);
  const box = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  const running = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const el = box.current;
    const before = running.current;
    if (!el) {
      before?.cancel();
      running.current = null;
      return;
    }
    const from = before || !open ? el.getBoundingClientRect().height : 0;
    if (before) {
      before.onfinish = null;
      before.cancel();
      running.current = null;
      el.removeAttribute("data-mo-busy");
    }
    if (open && calm()) {
      el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: TIME.fast });
      return;
    }
    if (open && !before && handBusy()) return;
    const to = open ? el.getBoundingClientRect().height : 0;
    const anim = el.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: TIME.slow,
      easing: EASE,
      // Closed, it stays shut until React has taken it away.
      fill: "both",
    });
    running.current = anim;
    el.setAttribute("data-mo-busy", "");
    anim.onfinish = () => {
      running.current = null;
      if (!open) {
        setKept(false);
        return;
      }
      anim.cancel();
      el.removeAttribute("data-mo-busy");
    };
  }, [open]);

  useEffect(
    () => () => {
      running.current?.cancel();
      running.current = null;
    },
    [],
  );

  if (!open && !kept) return null;
  return (
    <div ref={box} id={id} className={styles.fold} data-mo-fold="" inert={!open} aria-hidden={!open || undefined}>
      <div className={className}>{children}</div>
    </div>
  );
}

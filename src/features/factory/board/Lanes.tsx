/** The columns side by side: only whole ones show, and what stands out of sight is named over them. */
import clsx from "clsx";
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import { MotionGroup } from "@/ui/motion";
import type { Column } from "./model";
import styles from "./board.module.css";

interface LaneName {
  state: Column;
  title: string;
  /** `null` while its cards are still to come. */
  count: number | null;
}

interface LanesProps {
  /** Every column, in order; the closed Done strip always shows and is not among them. */
  names: readonly LaneName[];
  /** Compared as in `MotionGroup`. */
  when: unknown;
  off?: boolean;
  doneOpen: boolean;
  /** The `Lane`s, and the closed Done strip after them. */
  children: ReactNode;
}

interface Hidden {
  before: string;
  after: string;
}

/** The columns that are not wholly in view, on either side. */
function hiddenIn(scroller: HTMLElement): Hidden {
  const from = scroller.scrollLeft;
  const rail = scroller.querySelector<HTMLElement>(":scope > button[data-lane]")?.offsetWidth ?? 0;
  const to = from + scroller.clientWidth - rail;
  const lanes = [...scroller.querySelectorAll<HTMLElement>(":scope > section[data-lane]")];
  const names = (all: HTMLElement[]) => all.map((l) => l.dataset.lane).join();
  return {
    before: names(lanes.filter((l) => l.offsetLeft < from - 2)),
    after: names(lanes.filter((l) => l.offsetLeft >= from - 2 && l.offsetLeft + l.offsetWidth > to + 2)),
  };
}

export function Lanes({ names, when, off, doneOpen, children }: LanesProps) {
  const tx = useTx();
  const frame = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<Hidden>({ before: "", after: "" });
  const scroller = () => frame.current?.querySelector<HTMLElement>(":scope > [data-mo-group]") ?? null;
  const look = useCallback(() => {
    const el = scroller();
    if (!el) return;
    const next = hiddenIn(el);
    setHidden((was) => (was.before === next.before && was.after === next.after ? was : next));
  }, []);
  const states = names.map((n) => n.state).join();
  useLayoutEffect(() => {
    const el = scroller();
    if (!el) return;
    // oxlint-disable-next-line react/set-state-in-effect -- which columns are out of view is known only once they are laid out
    look();
    el.addEventListener("scroll", look, { passive: true });
    const sized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
    sized?.observe(el);
    return () => {
      el.removeEventListener("scroll", look);
      sized?.disconnect();
    };
  }, [look, states, doneOpen]);

  /** The button goes with its column coming into view: the keyboard goes on in that column. */
  const show = (state: Column) => {
    const lane = scroller()?.querySelector<HTMLElement>(`:scope > [data-lane="${state}"]`);
    if (!lane) return;
    lane.scrollIntoView({ block: "nearest", inline: "nearest" });
    (lane.querySelector<HTMLElement>("[data-card] > button") ?? lane).focus({ preventScroll: true });
  };
  const away = (side: "before" | "after") => {
    const here = names.filter((n) => hidden[side].split(",").includes(n.state));
    return here.map(({ state, title, count }) => (
      <button key={state} type="button" aria-label={tx`Show ${title}`} onClick={() => show(state)}>
        {side === "before" && <Icon name="chevron-left" size={12} />}
        {title}
        {count !== null && <span className={styles.count}>{count}</span>}
        {side === "after" && <Icon name="chevron-right" size={12} />}
      </button>
    ));
  };
  return (
    <div ref={frame} className={styles.frame} style={{ "--columns": names.length } as CSSProperties}>
      {(hidden.before || hidden.after) && (
        <nav className={styles.away} aria-label={tx("Columns out of view")}>
          {away("before")}
          <span className={styles.grow} />
          {away("after")}
        </nav>
      )}
      <MotionGroup when={when} off={off} className={clsx(styles.lanes, doneOpen && styles.withDone)}>
        {children}
      </MotionGroup>
    </div>
  );
}

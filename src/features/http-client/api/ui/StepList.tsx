/** The requests of a file, one open where it is. Arrows move, Enter opens, Escape closes. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { registerDropTarget } from "@/ui/pointerDrag";
import { tx } from "@/platform/i18n";
import type { EndpointEntry } from "@/workbench/contributions";
import { endpointOf, routeName, type GoneStep } from "../cover";
import { moveStepTo, removeStep } from "../httpEdit";
import { ENDPOINTS_DRAG } from "../open";
import { entries } from "../project";
import { showAskMenu, type Asking } from "./Parts";
import { STEP_DRAG, StepCard } from "./StepCard";
import type { StepsDoc, Written } from "./stepsDoc";
import type { MenuItem } from "@/ui";
import styles from "./Editor.module.css";

export interface StepListProps {
  doc: StepsDoc;
  endpoints: readonly EndpointEntry[];
  /** The steps to show, when not all. */
  shown?: readonly number[];
  /** Those here only because another needs them. */
  first?: ReadonlySet<number>;
  current: number;
  open: number | null;
  onOpen: (at: number, open: boolean) => void;
  gone?: readonly GoneStep[];
  written: Written | null;
  menuOf: (at: number) => MenuItem[];
  askingOf: (at: number) => Asking | null;
  noticesOf?: (at: number) => ReactNode;
  onDebug: (at: number) => void;
  /** Steps can be moved and removed, and endpoints dropped in. */
  onDropEndpoint?: (entry: EndpointEntry, before: number) => void;
  above?: ReactNode;
  children?: ReactNode;
}

const NONE_GONE: readonly GoneStep[] = [];

export function StepList({
  doc,
  endpoints,
  shown,
  first,
  current,
  open,
  onOpen,
  gone = NONE_GONE,
  written,
  menuOf,
  askingOf,
  noticesOf,
  onDebug,
  onDropEndpoint,
  above,
  children,
}: StepListProps) {
  const list = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const all = doc.file.steps;
  const rows = shown ?? all.map((_, i) => i);
  const changes = !!onDropEndpoint;
  const focus = useCallback((at: number) => {
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-step-row="${at}"]`)?.focus());
  }, []);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= all.length || from === to) return;
    doc.edit((file) => moveStepTo(file, from, to));
    onOpen(to, open === from);
    focus(to);
  };
  const latest = useRef({ move, onDropEndpoint });
  useLayoutEffect(() => {
    latest.current = { move, onDropEndpoint };
  });
  useEffect(() => {
    const el = list.current;
    if (!el || !changes) return;
    /** The step the pointer is above: where a drop puts it. */
    const before = (y: number) => {
      const found = [...el.querySelectorAll("[data-step-row]")];
      const i = found.findIndex((r) => {
        const box = r.getBoundingClientRect();
        return y < box.top + box.height / 2;
      });
      return i < 0 ? found.length : i;
    };
    return registerDropTarget(el, {
      accepts: (type) => type === ENDPOINTS_DRAG || type === STEP_DRAG,
      over: (_d, _x, y) => setDrop(before(y)),
      leave: () => setDrop(null),
      drop: (d, _x, y) => {
        setDrop(null);
        let to = before(y);
        if (d.type === STEP_DRAG) {
          const from = Number(d.payload);
          return latest.current.move(from, to > from ? to - 1 : to);
        }
        for (const route of d.payload.split("\n")) {
          const entry = entries().find((e) => routeName(e) === route);
          if (entry) latest.current.onDropEndpoint?.(entry, to++);
        }
      },
    });
  }, [changes]);
  const onRowKey = (at: number) => (e: KeyboardEvent) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by) {
      e.preventDefault();
      if (e.altKey) return changes ? move(at, at + by) : undefined;
      const next = rows[rows.indexOf(at) + by];
      if (next !== undefined) {
        list.current?.querySelector<HTMLElement>(`[data-step-row="${next}"]`)?.focus();
      }
    } else if (changes && (e.key === "Backspace" || e.key === "Delete")) {
      e.preventDefault();
      doc.edit((file) => removeStep(file, at));
      onOpen(Math.max(0, at - 1), false);
      if (all.length > 1) focus(Math.max(0, at - 1));
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || open === null) return;
    e.preventDefault();
    onOpen(open, false);
    focus(open);
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape closes the open step from any field in it
    <div className={styles.scroll} onKeyDown={onKeyDown}>
      {above}
      <div ref={list} role="list" aria-label={tx("Steps")} className={styles.list}>
        {rows.map((at) => (
          <div key={at}>
            {drop === at && <div className={styles.insert} />}
            <StepCard
              doc={doc}
              at={at}
              open={open === at}
              current={at === current || (!rows.includes(current) && at === rows[0])}
              entry={endpointOf(endpoints, all[at]!.method, all[at]!.url)}
              gone={gone.some((g) => g.step === at)}
              runsFirst={!!first?.has(at)}
              written={written}
              notices={noticesOf?.(at)}
              grip={changes}
              onOpen={(on) => onOpen(at, on)}
              onMenu={(e) => showAskMenu(e, askingOf(at), menuOf(at))}
              onKeyDown={onRowKey(at)}
              onDebug={() => onDebug(at)}
            />
          </div>
        ))}
        {drop === all.length && <div className={styles.insert} />}
      </div>
      {children}
    </div>
  );
}

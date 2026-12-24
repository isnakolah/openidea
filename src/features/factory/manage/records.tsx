/** What Your edits, Versions, Skills and Sources share: rows with more behind them, and where the focus goes. */
import clsx from "clsx";
import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { tx as translate, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Fold, IconButton, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { useTaskName, withoutName } from "../shared/names";
import { useFactory } from "../store";
import { PageHead } from "./parts";
import { keyTip } from "./rowKeys";
import styles from "./records.module.css";

/** A section reads the factory for itself: the frame hands it nothing. */
export function OfFactory({ children }: { children: (factory: FactorySnapshot) => ReactNode }) {
  const factory = useFactory((s) => s.factory);
  return factory ? children(factory) : null;
}

/** The head of a section in the Factory view; in Settings, whose page has its title already, the rest of it. */
export function RecordHead({
  page,
  title,
  fact,
  children,
}: {
  page: boolean;
  title: string;
  fact: string;
  children?: ReactNode;
}) {
  const tx = useTx();
  if (page)
    return (
      <PageHead title={title} fact={fact}>
        {children}
      </PageHead>
    );
  return (
    <header className={styles.bar}>
      <span>{tx(fact)}</span>
      {children}
    </header>
  );
}

export function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const tx = useTx();
  return (
    <section className={styles.part} aria-label={tx(title)}>
      <header>
        <h2>{tx(title)}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

interface CellProps {
  /** Set to the right. */
  end?: boolean;
  /** It holds buttons, which are not cut. */
  act?: boolean;
  tone?: "strong" | "secondary" | "muted" | "danger" | "off";
  /** Said when it changes. */
  live?: boolean;
  tooltip?: string;
  children?: ReactNode;
}

export function Cell({ end, act, tone, live, tooltip, children }: CellProps) {
  return (
    <span
      role="cell"
      data-end={end ? "" : undefined}
      className={clsx(act && styles.act, tone && styles[tone])}
      aria-live={live ? "polite" : undefined}
      {...tooltipAttrs(tooltip, undefined, true)}
    >
      {children}
    </span>
  );
}

interface EntryProps {
  id: string;
  /** What the row is about, for its button. */
  name: string;
  cells: ReactNode;
  open?: boolean;
  onToggle?: () => void;
  /** What the tooltips of its cells say, for the keyboard and a screen reader: at the button, else at the row. */
  tip?: string;
  /** From `mo`: how the row moves. */
  motion?: Record<string, string>;
  /** What is behind the row; without it the row does not open. */
  children?: ReactNode;
}

/** A row of a `GridTable`. Its last column, 20 px wide, is the button that opens it. */
export function Entry({ id, name, cells, open = false, onToggle, tip, motion, children }: EntryProps) {
  const tx = useTx();
  const detail = useId();
  const more = children !== undefined;
  const shown = open && more;
  const press = (e: MouseEvent) => {
    // The buttons in a row have their own click, and its words can be selected.
    if ((e.target as Element).closest("button, a, input") || window.getSelection()?.toString()) return;
    onToggle?.();
  };
  return (
    <div role="rowgroup" className={styles.entry} data-entry={id} data-open={shown ? "" : undefined} {...motion}>
      <div role="row" onClick={more ? press : undefined} {...(!more && tip ? { tabIndex: 0, ...keyTip(tip) } : {})}>
        {cells}
        <Cell act>
          {more && (
            <IconButton
              icon="chevron-right"
              size="small"
              iconSize={12}
              className={styles.toggle}
              title={tx`Details of ${name}`}
              {...(tip ? { ...keyTip([tx`Details of ${name}`, tip].join("\n")), "aria-description": tip } : {})}
              aria-expanded={shown}
              aria-controls={shown ? detail : undefined}
              data-toggle=""
              onClick={onToggle}
            />
          )}
        </Cell>
      </div>
      <Fold open={shown} id={detail}>
        <div role="row" className={styles.detail}>
          <div role="cell">{children}</div>
        </div>
      </Fold>
    </div>
  );
}

/** Which rows of a table are open. */
export function useOpened<K>() {
  const [opened, setOpened] = useState<ReadonlySet<K>>(new Set());
  const toggle = (key: K) =>
    setOpened((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const show = (key: K) => setOpened((before) => new Set(before).add(key));
  return { opened, toggle, show };
}

/** "CRT-733 Refuse orders after closing", cut where there is no room; opens the task. */
export function TaskLink({ id, title }: { id: number; title: string }) {
  const name = useTaskName(id);
  return (
    <button type="button" className={styles.task} onClick={() => void executeAction("factory.task.open", { task: id })}>
      <span>{name}</span> {withoutName(name, title) || title}
    </button>
  );
}

/** Says what was just done. `undo` only where it puts everything back. */
export const tell = (title: string, undo?: () => void) =>
  notifications().notify({
    level: "info",
    tone: "ok",
    title,
    userInitiated: true,
    system: false,
    actions: undo && [{ label: translate("Undo"), undo: true, run: undo }],
  });

/** Brings the row `id` under `root` into view, with the focus on the button that opens it. */
export function landOn(root: HTMLElement | null, id: string): void {
  const row = [...(root?.querySelectorAll<HTMLElement>("[data-entry]") ?? [])].find((e) => e.dataset.entry === id);
  if (!row) return;
  const land = () => row.querySelector<HTMLElement>("[data-toggle]")?.focus({ preventScroll: true });
  row.scrollIntoView({ block: "start" });
  land();
  // The editor area focuses the tab it has just opened: the focus goes on to where the link leads.
  const host = row.closest("[data-editor-focus]");
  host?.addEventListener("focus", land, { once: true });
  setTimeout(() => host?.removeEventListener("focus", land), 1000);
}

/**
 * Does `work`. When that disabled or took away the button it began at, the focus is not lost: it stays with the
 * row, or goes to the head of the page.
 */
export async function keepFocus(from: HTMLElement, work: () => Promise<unknown> | void): Promise<void> {
  const page = from.closest<HTMLElement>("[data-mo-group], [data-records]");
  const row = from.closest("[data-entry]")?.querySelector<HTMLElement>("[data-toggle]");
  await work();
  // React has drawn what the work changed by the next frame.
  requestAnimationFrame(() => {
    const { activeElement, body } = from.ownerDocument;
    if (activeElement && activeElement !== body && activeElement !== from) return;
    const to = [from, row].find((el) => el?.isConnected) ?? page?.querySelector<HTMLElement>("h1, input, button");
    to?.focus({ preventScroll: true });
  });
}

/** Work that is no task's: one line for each kind of it. One thing opens at once, several open to their list. */
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { t, tx, useTx } from "@/platform/i18n";
import type { TaskState } from "@/platform/ipc";
import { Icon, IconButton, mo, Popup, tooltipAttrs, type IconName } from "@/ui";
import { StatusGlyph } from "../shared/StatusChip";
import { MiddleCut } from "./MiddleCut";
import styles from "./FoundWork.module.css";

export type FoundKind = "conversation" | "branch" | "commits" | "pullRequest";

export interface FoundItem {
  id: string;
  /** What it is called in a list of its kind. */
  name: string;
  /** What its line says when it is the only one; a branch says its name. */
  alone?: string;
  /** How it stands, with the mark of that. */
  state?: { word: string; mark: TaskState } | undefined;
  /** Everything known of it. */
  tip: string;
  /** Who and when, in the list. */
  beside?: string | undefined;
  atMs: number;
  /** How many commits it is. */
  count?: number;
  run?: (() => void) | undefined;
  /** Takes it off the ticket. */
  off?: { label: string; run: () => void } | undefined;
}

const SIGN: Record<FoundKind, IconName> = {
  conversation: "toolwindow-agents",
  branch: "branch",
  commits: "toolwindow-commit",
  pullRequest: "toolwindow-pull-requests",
};

/** For more than one. */
function countOf(kind: FoundKind, items: readonly FoundItem[]): string {
  switch (kind) {
    case "conversation":
      return tx`${items.length} conversations`;
    case "branch":
      return tx`${items.length} branches`;
    case "commits":
      return t("factory.ticketWork.commits", { count: items.reduce((sum, i) => sum + (i.count ?? 1), 0) });
    case "pullRequest":
      return tx`${items.length} pull requests`;
  }
}

const State = ({ state }: { state: NonNullable<FoundItem["state"]> }) => (
  <span className={styles.state}>
    <StatusGlyph state={state.mark} size={10} />
    {state.word}
  </span>
);

function Opens({ item, tip = item.tip, children }: { item: FoundItem; tip?: string; children: ReactNode }) {
  return item.run ? (
    <button type="button" className={styles.open} onClick={item.run} {...tooltipAttrs(tip, undefined, true)}>
      {children}
    </button>
  ) : (
    <span className={styles.open} {...tooltipAttrs(tip, undefined, true)}>
      {children}
    </span>
  );
}

const Off = ({ off }: { off: NonNullable<FoundItem["off"]> }) => (
  <IconButton
    icon="close"
    size="small"
    iconSize={12}
    className={styles.off}
    data-off=""
    aria-label={off.label}
    {...tooltipAttrs(off.label, undefined, true)}
    onClick={off.run}
  />
);

const named = (kind: FoundKind, name: string) => (kind === "branch" ? <MiddleCut text={name} /> : name);

function Several({ kind, items }: { kind: FoundKind; items: readonly FoundItem[] }) {
  // Written again when the language changes.
  useTx();
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const label = countOf(kind, items);
  const newest = items.toSorted((a, b) => b.atMs - a.atMs);
  const states = new Set(items.map((i) => i.state?.word));
  const [same] = newest;
  return (
    <>
      <button
        ref={setButton}
        type="button"
        className={styles.open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(tx("Show Them"))}
      >
        {label}
        <Icon name="chevron-down" size={12} />
      </button>
      {states.size === 1 && same?.state && <State state={same.state} />}
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        placement="bottom-start"
        role="dialog"
        aria-label={label}
        trapFocus
        className={styles.popup}
      >
        <ul className={styles.list} data-work-list="">
          {newest.map((item) => {
            const { run } = item;
            const opens = run && {
              ...item,
              run: () => {
                setOpen(false);
                run();
              },
            };
            return (
              <li key={item.id} className={styles.line} data-item={item.id}>
                <Opens item={opens ?? item}>
                  <span className={clsx(styles.name, kind === "branch" && styles.code)}>{named(kind, item.name)}</span>
                </Opens>
                {item.state && <State state={item.state} />}
                {item.beside && <small>{item.beside}</small>}
                {item.off && <Off off={item.off} />}
              </li>
            );
          })}
        </ul>
      </Popup>
    </>
  );
}

function One({ kind, item }: { kind: FoundKind; item: FoundItem }) {
  return (
    <>
      <Opens item={item}>
        <span className={clsx(styles.name, kind === "branch" && styles.code)}>
          {item.alone ?? named(kind, item.name)}
        </span>
      </Opens>
      {item.state && <State state={item.state} />}
      {item.off && <Off off={item.off} />}
    </>
  );
}

const KINDS: readonly FoundKind[] = ["conversation", "branch", "commits", "pullRequest"];

export function FoundWork({ found }: { found: Readonly<Partial<Record<FoundKind, readonly FoundItem[]>>> }) {
  return (
    <ul className={styles.list}>
      {KINDS.map((kind) => {
        const items = found[kind] ?? [];
        if (items.length === 0) return null;
        return (
          <li key={kind} className={styles.line} data-work={kind} {...mo(`details:work:${kind}`, "row")}>
            <Icon name={SIGN[kind]} size={14} className={styles.sign} />
            {items.length === 1 ? <One kind={kind} item={items[0]!} /> : <Several kind={kind} items={items} />}
          </li>
        );
      })}
    </ul>
  );
}

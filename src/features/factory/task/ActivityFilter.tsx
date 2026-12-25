/** What the activity shows of what it has, and in which order. */
import clsx from "clsx";
import { useRef, useState } from "react";
import { t, useTx } from "@/platform/i18n";
import { Icon, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import styles from "./Activity.module.css";
import { setActivity, UNFILTERED, useActivityOf, type PageKey } from "./activityState";
import type { HistoryKind } from "./historyLines";
import { matches, namesOf, type ActivityView, type StreamRow } from "./stream";

const KINDS: Record<HistoryKind, string> = {
  status: "Status",
  jira: "Jira",
  pullRequest: "Pull request",
  code: "Code",
  decision: "Decisions",
};

/** What there is to choose, in the order it first happened, with how often. What is chosen stays in the list. */
function tally<T extends string>(
  rows: readonly StreamRow[],
  chosen: ReadonlySet<T>,
  of: (row: StreamRow) => readonly T[],
) {
  const counts = new Map<T, number>();
  for (const row of rows) for (const key of of(row)) counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const key of chosen) if (!counts.has(key)) counts.set(key, 0);
  return [...counts];
}

function toggled<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  if (!next.delete(item)) next.add(item);
  return next;
}

interface FilterProps {
  page: PageKey;
  view: ActivityView;
  /** Everything in the tab, whatever the filter leaves out. */
  inTab: readonly StreamRow[];
}

export function ActivityFilter({ page, view, inTab }: FilterProps) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const { tab, who } = view;
  const history = tab === "history";
  const kinds: ReadonlySet<HistoryKind> = history ? view.kinds : UNFILTERED.kinds;
  const on = who.size + kinds.size;
  const shown = inTab.filter((r) => matches(r, view)).length;
  const all = inTab.length;
  const chosen = [...who, ...[...kinds].map((k) => tx(KINDS[k]))].join(t("factory.comma"));
  const tip = on
    ? tx`Showing ${shown} of ${all}: ${chosen}`
    : history
      ? tx("Filter by who did it or by kind of event")
      : tx("Filter by who did it");

  // Each list counts what the other one leaves.
  const people = tally(
    inTab.filter((r) => matches(r, { tab, who: UNFILTERED.who, kinds })),
    who,
    namesOf,
  );
  const events = tally(
    inTab.filter((r) => matches(r, { tab, who, kinds: UNFILTERED.kinds })),
    kinds,
    (r) => (r.type === "history" ? [r.line.kind] : []),
  );
  const items: MenuItem[] = [
    { kind: "header", label: "By whom" },
    ...people.map(([name, n]): MenuItem => ({
      id: `who:${name}`,
      label: name,
      verbatim: true,
      checked: who.has(name),
      shortcut: String(n),
      keepOpen: true,
      run: () => setActivity(page, { who: toggled(who, name) }),
    })),
    ...(history
      ? [
          { kind: "separator" } as const,
          { kind: "header", label: "Kind of event" } as const,
          ...events.map(([kind, n]): MenuItem => ({
            id: `kind:${kind}`,
            label: KINDS[kind],
            checked: kinds.has(kind),
            shortcut: String(n),
            keepOpen: true,
            run: () => setActivity(page, { kinds: toggled(kinds, kind) }),
          })),
        ]
      : []),
    ...(on
      ? [
          { kind: "separator" } as const,
          { id: "everything", label: "Show Everything", run: () => setActivity(page, UNFILTERED) } as const,
        ]
      : []),
  ];
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={clsx(styles.tool, styles.filter, on > 0 && styles.on)}
        aria-label={tx("Filter the activity")}
        aria-description={on ? tip : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(tip, undefined, true)}
      >
        <Icon name="filter" size={14} />
        <span>{on > 0 && on}</span>
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        aria-label={tx("Filter the activity")}
        items={items}
      />
    </>
  );
}

export function ActivityOrder({ page }: { page: PageKey }) {
  const tx = useTx();
  const { oldestFirst } = useActivityOf(page);
  const label = oldestFirst ? tx("Oldest First") : tx("Newest First");
  return (
    <button
      type="button"
      className={clsx(styles.tool, styles.order)}
      aria-label={label}
      onClick={() => setActivity(page, { oldestFirst: !oldestFirst })}
      {...tooltipAttrs(
        oldestFirst
          ? tx("The oldest is on top. Show the newest first")
          : tx("The newest is on top. Show the oldest first"),
        undefined,
        true,
      )}
    >
      <span className={styles.either} data-other={oldestFirst ? tx("Newest First") : tx("Oldest First")}>
        {label}
      </span>
      <Icon name="arrow-down" size={12} className={clsx(oldestFirst && styles.turned)} />
    </button>
  );
}

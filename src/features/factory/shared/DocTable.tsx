/**
 * A table somebody wrote, with its words whole: too wide, it scrolls inside its frame with the first
 * column in place. Its column edges can be moved, and it opens as wide as the window.
 */
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { writeClipboardText } from "@/platform/clipboard";
import { t, useTx } from "@/platform/i18n";
import { Button, Dialog, IconButton, lockDragCursor, selectableText, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { refused } from "../store";
import styles from "./DocTable.module.css";
import {
  columnKinds,
  LEAST_WIDTH,
  resetColumnWidths,
  resized,
  setColumnWidths,
  tabSeparated,
  useColumnWidths,
  WIDTH_STEP,
} from "./tableColumns";

type Align = "left" | "center" | "right" | null;

interface DocTableProps {
  /** Where its widths are kept while the window is open. */
  id: string;
  /** Its name, over it and in its dialog; empty when the writer gave none. */
  caption: string;
  /** Null for a table that was written without a head row. */
  head: readonly ReactNode[] | null;
  rows: readonly (readonly ReactNode[])[];
  /** The same cells as text, the head first when there is one: for names, alignment and copying. */
  plain: readonly (readonly string[])[];
  /** Where the writer said so; numbers stand to the right by themselves. */
  align?: readonly (Align | undefined)[];
}

/** The widths the columns have now, without the cell of the Expand button. */
const widthsIn = (cell: Element, count: number): number[] =>
  Array.from(cell.closest("tr")!.children)
    .slice(0, count)
    .map((c) => (c as HTMLElement).offsetWidth);

/** A column's edge. The first move pins every column at the width it has, so only this one changes. */
function Edge({
  id,
  at,
  name,
  widths,
  count,
}: Pick<GridProps, "id" | "widths" | "count"> & { at: number; name: string }) {
  const tx = useTx();
  const end = useRef<(() => void) | null>(null);
  const [seen, setSeen] = useState<number>();
  useEffect(() => () => end.current?.(), []);

  const start = (e: MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    end.current?.();
    const releaseCursor = lockDragCursor("col-resize");
    const from = widths ?? widthsIn(e.currentTarget, count);
    const startX = e.clientX;
    const move = (ev: globalThis.MouseEvent) => {
      if (!(ev.buttons & 1)) return up();
      setColumnWidths(id, resized(from, at, from[at]! + ev.clientX - startX));
    };
    const up = () => {
      end.current = null;
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      releaseCursor();
    };
    end.current = up;
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const from = widths ?? widthsIn(e.currentTarget, count);
    setColumnWidths(id, resized(from, at, from[at]! + (e.key === "ArrowRight" ? WIDTH_STEP : -WIDTH_STEP)));
  };

  return (
    <span
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={tx`Width of ${name}`}
      aria-valuemin={LEAST_WIDTH}
      aria-valuenow={widths?.[at] ?? seen}
      className={styles.edge}
      onFocus={(e) => setSeen(widthsIn(e.currentTarget, count)[at])}
      onMouseDown={start}
      onKeyDown={onKeyDown}
      {...tooltipAttrs("Drag to resize. Arrow keys work too")}
    />
  );
}

interface GridProps extends Omit<DocTableProps, "caption"> {
  label: string;
  /** Column names, also where the table shows none. */
  names: readonly string[];
  count: number;
  widths: readonly number[] | undefined;
  /** In the dialog, which has no Expand button of its own. */
  wide?: boolean;
  expand?: ReactNode;
}

function Grid({ id, label, names, head, rows, plain, align, count, widths, wide, expand }: GridProps) {
  const kinds = useMemo(
    () => columnKinds(plain.slice(Math.max(0, plain.length - rows.length)), count),
    [plain, rows.length, count],
  );
  const looks = names.map((_, i) =>
    clsx(i === 0 && styles.first, styles[kinds[i]!], kinds[i] === "number" && !align?.[i] && styles.right),
  );
  const edge = (i: number) => <Edge id={id} at={i} name={names[i]!} widths={widths} count={count} />;
  const placed = (i: number) => {
    const to = align?.[i];
    return to ? { textAlign: to } : undefined;
  };
  const total = widths?.reduce((sum, w) => sum + w, 0);
  const width = total === undefined ? undefined : wide ? total : `max(100%, ${total + 28}px)`;
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a wide table scrolls from the keyboard
    <div
      className={clsx(styles.frame, wide && styles.wide, selectableText)}
      tabIndex={0}
      role="region"
      aria-label={label}
      data-autofocus={wide ? "" : undefined}
    >
      <table className={clsx(widths && styles.pinned)} style={{ width }}>
        {widths && (
          <colgroup>
            {widths.map((w, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- columns have no identity but their place
              <col key={i} style={{ width: w }} />
            ))}
            {!wide && <col />}
          </colgroup>
        )}
        {head && (
          <thead>
            <tr>
              {names.map((_, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- as above
                <th key={i} scope="col" className={looks[i]} style={placed(i)}>
                  {head[i]}
                  {edge(i)}
                </th>
              ))}
              {!wide && <td className={styles.tools}>{expand}</td>}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, r) => {
            // Without a head the edges and the button are in the first row.
            const leads = !head && r === 0;
            return (
              // oxlint-disable-next-line react/no-array-index-key -- rows have no identity but their place
              <tr key={r}>
                {names.map((_, i) => (
                  // oxlint-disable-next-line react/no-array-index-key -- as above
                  <td key={i} className={looks[i]} style={placed(i)}>
                    {row[i]}
                    {leads && edge(i)}
                  </td>
                ))}
                {!wide && <td className={styles.tools}>{leads && expand}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const FADE_OUT = 80;

/** The dialog is gone at once, with its keys and the focus; its picture fades. */
function fadeOut(inside: HTMLElement | null) {
  const dialog = inside?.closest<HTMLElement>('[role="dialog"]');
  if (!dialog || dialog.hasAttribute("data-phone-sheet") || typeof dialog.animate !== "function") return;
  const { left, top, width, height } = dialog.getBoundingClientRect();
  const picture = dialog.cloneNode(true) as HTMLElement;
  picture.removeAttribute("role");
  picture.removeAttribute("aria-label");
  picture.setAttribute("aria-hidden", "true");
  picture.setAttribute("inert", "");
  Object.assign(picture.style, {
    position: "fixed",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    maxHeight: "none",
    margin: "0",
    zIndex: "var(--z-dialog)",
    animation: "none",
    pointerEvents: "none",
  });
  document.body.appendChild(picture);
  const [from, to] = [dialog, picture].map((el) => el.querySelector(`.${styles.frame}`));
  if (from && to) [to.scrollLeft, to.scrollTop] = [from.scrollLeft, from.scrollTop];
  const gone = () => picture.remove();
  picture.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_OUT, fill: "forwards" }).finished.then(gone, gone);
}

async function copyTable(cells: DocTableProps["plain"]) {
  try {
    await writeClipboardText(tabSeparated(cells));
    notifications().notify({
      level: "info",
      title: "The table is copied, as text with tabs.",
      key: "factory-table-copied",
      system: false,
      userInitiated: true,
    });
  } catch (e) {
    refused("The table could not be copied", e);
  }
}

function WideTable({ onClose, ...grid }: GridProps & { onClose: () => void }) {
  const tx = useTx();
  const ref = useRef<HTMLDivElement>(null);
  const reset = useRef<HTMLButtonElement>(null);
  const id = `${grid.id}:wide`;
  const widths = useColumnWidths(id, grid.count);
  const close = () => {
    fadeOut(ref.current);
    onClose();
  };
  const onReset = () => {
    // The button goes with the widths: the keyboard stays in the dialog, on the table.
    if (document.activeElement === reset.current) ref.current?.querySelector<HTMLElement>('[role="region"]')?.focus();
    resetColumnWidths(id);
  };
  return (
    <Dialog
      open
      popup
      dismissOnBackdrop
      closeOnDeactivate={false}
      onClose={close}
      aria-label={grid.label}
      width="min(1180px, calc(100vw - 96px))"
    >
      <div ref={ref} className={styles.dialog}>
        <header data-dialog-drag="">
          <h2>{grid.label}</h2>
          <span className={styles.size}>{t("factory.table.rows", { count: grid.rows.length })}</span>
          <span className={styles.actions}>
            {widths && (
              <Button ref={reset} variant="ghost" size="small" onClick={onReset}>
                {tx("Reset Widths")}
              </Button>
            )}
            <Button variant="ghost" size="small" icon="copy" onClick={() => void copyTable(grid.plain)}>
              {tx("Copy")}
            </Button>
            <IconButton icon="close" title="Close" shortcut="Esc" onClick={close} />
          </span>
        </header>
        <Grid {...grid} id={id} widths={widths} wide />
      </div>
    </Dialog>
  );
}

export function DocTable({ id, caption, head, rows, plain, align }: DocTableProps) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const count = Math.max(head?.length ?? 0, ...rows.map((r) => r.length));
  const headed = head !== null && plain.length > rows.length;
  const names = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return (headed && plain[0]![i]?.trim()) || tx`Column ${n}`;
  });
  const widths = useColumnWidths(id, count);
  const join = names.join(t("factory.listComma"));
  const grid = { id, label: caption || tx("Table"), names, head, rows, plain, align, count, widths };
  return (
    <div className={styles.block}>
      {caption && <div className={styles.caption}>{caption}</div>}
      <Grid
        {...grid}
        label={caption || (head ? tx`Table: ${join}` : tx("Table"))}
        expand={
          <IconButton
            icon="expand"
            iconSize={14}
            title="Expand the Table"
            className={styles.expand}
            aria-haspopup="dialog"
            onClick={(e) => {
              // A click focuses no button in Safari's engine, and the dialog gives back what was focused.
              e.currentTarget.focus({ preventScroll: true });
              setOpen(true);
            }}
          />
        }
      />
      {open && <WideTable {...grid} onClose={() => setOpen(false)} />}
    </div>
  );
}

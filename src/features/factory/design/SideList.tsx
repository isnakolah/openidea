/** The list beside the designs: names, or with one button a 44 px strip of icons. */
import { useEffect, useRef, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook } from "@/platform/ipc";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { countOfKind, isFoundation, placeOfKind } from "./bookKinds";
import { fadeDesigns, flyTo, openLargeCanvas, useCanvasTop } from "./canvasApi";
import { bandHas, bandsOf, fadedBy, type ListBand } from "./designList";
import { useEntryBeside } from "./EntryDetail";
import { isToChoose, KINDS } from "./model";
import { useNewDesigns } from "./newSince";
import { bandName, bandSaid, PageTree } from "./PageTree";
import { openEntry, setNarrow, useDesign, useSideList } from "./state";
import styles from "./Design.module.css";

export function NarrowButton() {
  const narrow = useSideList((s) => s.narrow);
  return (
    <IconButton
      icon="layout"
      title={narrow ? "Show Names in the List" : "Show Only Icons in the List"}
      aria-pressed={narrow}
      onClick={() => setNarrow(!narrow)}
    />
  );
}

interface RowProps {
  /** Without one its first letter stands for it in the strip. */
  icon?: string;
  name: string;
  on?: boolean;
  end?: ReactNode;
  /** The end in words, for the strip's tooltip. */
  said?: string;
  /** Something new or in progress: a dot in the strip. */
  dot?: boolean;
  /** Why a press does nothing. */
  why?: string;
  onClick: () => void;
}

function Row({ icon, name, on, end, said, dot, why, onClick }: RowProps) {
  const narrow = useSideList((s) => s.narrow);
  const tip = [narrow && (said ? `${name} · ${said}` : name), why].filter(Boolean).join("\n");
  return (
    <button
      type="button"
      className={clsx(styles.item, on && styles.itemOn)}
      aria-current={on || undefined}
      aria-label={said ? `${name}, ${said}` : name}
      aria-disabled={why !== undefined || undefined}
      aria-description={why}
      onClick={why === undefined ? onClick : undefined}
      {...tooltipAttrs(tip, undefined, true)}
    >
      {icon ? <Icon name={icon} size={14} /> : <span className={styles.itemLetter}>{[...name][0]}</span>}
      <span className={styles.itemName}>{name}</span>
      {end !== undefined && <span className={styles.itemEnd}>{end}</span>}
      {narrow && dot && <i className={styles.dot} />}
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const tx = useTx();
  return (
    <div role="group" aria-label={tx(title)} className={styles.group}>
      <span className={styles.groupTitle} aria-hidden="true">
        {tx(title)}
      </span>
      {children}
    </div>
  );
}

/** `pages`: it holds the tree of designs, which scrolls by itself. `shown`: its current row stays in view. */
function List({
  label,
  pages,
  shown,
  children,
}: {
  label: string;
  pages?: boolean;
  shown?: string | null;
  children: ReactNode;
}) {
  const narrow = useSideList((s) => s.narrow);
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    if (shown) list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }, [shown]);
  return (
    <nav
      ref={list}
      aria-label={label}
      className={clsx(styles.list, narrow && styles.narrow, pages && styles.withPages)}
    >
      {children}
    </nav>
  );
}

/** The values open as lists beside it, the rest on the canvas. */
export function BookList({ book }: { book: DesignBook }) {
  const tx = useTx();
  const kind = useDesign((s) => s.kind);
  return (
    <List label={tx("Sections of the design book")}>
      {(["Foundations", "Parts"] as const).map((group) => (
        <Group key={group} title={group}>
          {KINDS.filter((k) => k.group === group).map((k) => {
            const count = countOfKind(book, k.kind);
            const place = placeOfKind(k.kind);
            return (
              <Row
                key={k.kind}
                icon={k.icon}
                name={tx(k.title)}
                on={k.kind === (isFoundation(kind) ? kind : "colour")}
                end={count?.fresh ? <b>{count.text}</b> : count?.text}
                said={count?.text}
                dot={!!count?.fresh}
                why={place && !count ? tx("Nothing here yet. It appears when a design is made or added.") : undefined}
                onClick={() => (place ? void openLargeCanvas(place) : openEntry(null, k.kind))}
              />
            );
          })}
        </Group>
      ))}
    </List>
  );
}

/** Beside the canvas: every design by its band, or in the strip a letter for each band. */
export function CanvasList({ book }: { book: DesignBook }) {
  const tx = useTx();
  const narrow = useSideList((s) => s.narrow);
  const only = useDesign((s) => s.only);
  useEffect(() => {
    fadeDesigns(fadedBy(book, only));
  }, [book, only]);
  useEffect(() => () => fadeDesigns(null), []);
  useEntryBeside();
  if (narrow) return <Strip book={book} />;
  return (
    <List label={tx("Designs")} pages>
      <PageTree book={book} />
    </List>
  );
}

function Strip({ book }: { book: DesignBook }) {
  const tx = useTx();
  const top = useCanvasTop();
  const fresh = useNewDesigns();
  const bands = bandsOf(book).filter((b) => b.pages.length + b.entries.length > 0);
  const row = (band: ListBand) => {
    const isNew = bandHas(band, fresh);
    return (
      <Row
        key={band.key}
        name={bandName(band, tx)}
        on={band.key === top?.band}
        said={[bandSaid(band, tx), isNew && tx("New since you looked")].filter(Boolean).join(", ")}
        dot={isNew || band.pages.some((p) => isToChoose(p) || p.problem !== null || p.copyOf !== null)}
        onClick={() => void flyTo({ at: "band", band: band.key })}
      />
    );
  };
  const parts = [
    { title: "Coming Next", bands: bands.filter((b) => b.kind === "coming") },
    { title: "Built", bands: bands.filter((b) => b.kind === "built") },
    { title: "Parts", bands: bands.filter((b) => b.kind === "components" || b.kind === "assets") },
  ].filter((p) => p.bands.length > 0);
  return (
    <List label={tx("Designs")} shown={top?.band}>
      {parts.map((p) => (
        <Group key={p.title} title={p.title}>
          {p.bands.map(row)}
        </Group>
      ))}
    </List>
  );
}

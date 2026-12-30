/** The Book view: the project's values as lists, and what a search finds in the whole book. */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry, DesignKind } from "@/platform/ipc";
import { Button, EmptyState, Icon, tooltipAttrs } from "@/ui";
import { memberWord } from "../shared/mentions";
import { addFiles } from "./addFiles";
import { builtFrames, isFoundation, looseScreens, showEntry } from "./bookKinds";
import { openLargeCanvas } from "./canvasApi";
import { EntryDetail } from "./EntryDetail";
import { entriesOf, findEntries, findPages, inFileOrder, isOpen, KINDS, kindOf, placeOf } from "./model";
import { EntryPicture, useEntryValue } from "./Picture";
import { useDesign } from "./state";
import { EntryState, LeftOut, Nothing, TokenGroups } from "./Tokens";
import styles from "./Book.module.css";

/** "#1f4e55 · tokens.css:17 · 2 comments". */
function useFacts(entry: DesignEntry): string {
  const tx = useTx();
  const value = useEntryValue(entry);
  const count = useDesign(({ book }) => book?.comments.filter((c) => isOpen(c) && c.frame === entry.id).length ?? 0);
  const comments = count === 0 ? null : count === 1 ? tx("1 comment") : tx`${count} comments`;
  const lines = useDesign((s) => s.book?.tokenLines);
  return [value, placeOf(entry, lines)?.short, comments].filter(Boolean).join(" · ");
}

const HEIGHT = 72;

function ColourCard({ entry, on, width }: { entry: DesignEntry; on: boolean; width: number }) {
  const facts = useFacts(entry);
  return (
    <button
      type="button"
      className={clsx(
        styles.card,
        entry.state !== "inUse" && entry.state !== "retired" && styles.proposed,
        on && styles.cardOn,
      )}
      aria-pressed={on}
      onClick={() => useDesign.setState({ entry: on ? null : entry.id })}
    >
      <span className={styles.picture} style={{ height: HEIGHT }} aria-hidden="true">
        <EntryPicture entry={entry} box={{ width, height: HEIGHT }} />
      </span>
      <span className={styles.name}>
        <b>{entry.name}</b>
        <EntryState entry={entry} />
      </span>
      <span className={styles.facts} {...tooltipAttrs(entry.path ?? undefined, undefined, true)}>
        {facts}
      </span>
    </button>
  );
}

const SIDES = 32;
const GAP = 10;
const LEAST = 190;
const INSET = 16;

/** The width of a card's picture: the cards share the row. */
export const pictureWidth = (room: number) => {
  const columns = Math.max(1, Math.floor((room + GAP) / (LEAST + GAP)));
  return Math.max(LEAST, (room - (columns - 1) * GAP) / columns) - INSET;
};

function usePictureWidth(list: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(LEAST - INSET);
  useLayoutEffect(() => {
    const el = list.current!;
    const measure = () => setWidth(pictureWidth(el.clientWidth - SIDES));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [list]);
  return width;
}

/** One kind of values. */
function Values({
  book,
  kind,
  entries,
  width,
  found,
}: {
  book: DesignBook;
  kind: DesignKind;
  entries: DesignEntry[];
  width: number;
  /** Only what a search found of it. */
  found?: boolean;
}) {
  const tx = useTx();
  const selected = useDesign((s) => s.entry);
  const leftOut = !found && <LeftOut book={book} kind={kind} />;
  if (entries.length > 0 && kind !== "colour")
    return (
      <>
        {leftOut}
        <TokenGroups book={book} kind={kind} entries={entries} />
      </>
    );
  const title = tx(kindOf(kind).title);
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {leftOut}
      {entries.length > 0 ? (
        <div className={styles.grid}>
          {inFileOrder(entries, book.tokenLines).map((e) => (
            <ColourCard key={e.id} entry={e} on={e.id === selected} width={width} />
          ))}
        </div>
      ) : (
        <Nothing key={kind} book={book} kind={kind} />
      )}
    </section>
  );
}

export function BookView({ book, query }: { book: DesignBook; query: string }) {
  const tx = useTx();
  const wanted = useDesign((s) => s.kind);
  const selected = useDesign((s) => s.entry);
  const [retired, setRetired] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const width = usePictureWidth(list);
  const entry = book.entries.find((e) => e.id === selected);
  // Everything else is on the canvas.
  const kind = isFoundation(wanted) ? wanted : "colour";
  const old = book.entries.filter((e) => e.kind === kind && e.state === "retired");
  return (
    <div className={styles.book}>
      <div ref={list} className={styles.entries}>
        {query.trim() ? (
          <Found book={book} query={query.trim()} width={width} />
        ) : (
          <>
            <Values
              book={book}
              kind={kind}
              entries={retired ? [...entriesOf(book, kind), ...old] : entriesOf(book, kind)}
              width={width}
            />
            {old.length > 0 && (
              <Button size="small" variant="ghost" className={styles.retired} onClick={() => setRetired(!retired)}>
                {retired ? "Hide Retired" : old.length === 1 ? "Show 1 Retired" : tx`Show ${old.length} Retired`}
              </Button>
            )}
          </>
        )}
      </div>
      {entry && <EntryDetail key={entry.id} book={book} entry={entry} />}
    </div>
  );
}

/** Screens, components and assets as rows that go to the canvas, the values as they are shown without a search. */
function Found({ book, query, width }: { book: DesignBook; query: string; width: number }) {
  const tx = useTx();
  const entries = findEntries(book, query);
  const parts = entries.filter((e) => e.kind === "component" || e.kind === "asset");
  const byParts = new Set(parts.map((e) => e.frame));
  const named = new Set([
    ...findPages(book, query).flatMap((p) => p.frames.map((f) => f.id)),
    ...entries.flatMap((e) => (e.kind === "screen" && e.frame ? [e.frame] : [])),
  ]);
  const frames = builtFrames(book).filter((f) => named.has(f.id) && !byParts.has(f.id));
  const loose = looseScreens(book, entries);
  const titles = new Map(book.pages.map((p) => [p.id, p.title]));
  const entryRow = (e: DesignEntry) => (
    <FoundRow key={e.id} kind={e.kind} name={e.name} entry={e} open={() => showEntry(book, e)} />
  );
  const rows = {
    screen: [
      ...frames.map((f) => (
        <FoundRow
          key={f.id}
          kind="screen"
          name={f.title}
          on={titles.get(f.page)}
          open={() => void openLargeCanvas({ at: "spot", spot: f.id }, { choose: true })}
        />
      )),
      ...loose.map(entryRow),
    ],
    component: parts.filter((e) => e.kind === "component").map(entryRow),
    asset: parts.filter((e) => e.kind === "asset").map(entryRow),
  };
  const values = KINDS.map(({ kind }) => ({ kind, entries: entries.filter((e) => e.kind === kind) })).filter(
    (g) => isFoundation(g.kind) && g.entries.length > 0,
  );
  if (!values.length && !Object.values(rows).some((r) => r.length))
    return <EmptyState title={tx`Nothing in the book matches “${query}”`} />;
  return (
    <>
      {(["screen", "component", "asset"] as const).map((kind) => {
        const title = tx(kindOf(kind).title);
        return (
          rows[kind].length > 0 && (
            <section key={kind} aria-label={title}>
              <h3>{title}</h3>
              <div className={styles.scale}>{rows[kind]}</div>
            </section>
          )
        );
      })}
      {values.map((g) => (
        <Values key={g.kind} found book={book} kind={g.kind} entries={g.entries} width={width} />
      ))}
    </>
  );
}

/** `on`: the title of the page it is on. */
function FoundRow({
  kind,
  name,
  on,
  entry,
  open,
}: {
  kind: DesignKind;
  name: string;
  on?: string;
  entry?: DesignEntry;
  open: () => void;
}) {
  return (
    <button type="button" className={styles.found} onClick={open}>
      <Icon name={kindOf(kind).icon} size={14} />
      <span className={styles.tokenName}>{name}</span>
      {on && <span className={styles.tokenValue}>{on}</span>}
      {entry && entry.state !== "inUse" && <EntryState entry={entry} />}
    </button>
  );
}

/** A book with nothing in it: being read for the first time, or waiting for the first design. */
export function EmptyBook({ reading }: { reading: string | null }) {
  const tx = useTx();
  return (
    <EmptyState
      title={
        reading ? tx`${memberWord(reading)} is reading the designs this project already has` : tx("No designs yet")
      }
      actions={
        <>
          <Button onClick={() => void addFiles()}>Add Designs…</Button>
          {!reading && (
            <Button variant="ghost" onClick={() => void openLargeCanvas({ at: "top" })}>
              Open the Canvas
            </Button>
          )}
        </>
      }
    >
      {reading
        ? tx(
            "Colours, type, components, screens and pictures appear here as they are found. No file of the project is changed.",
          )
        : tx(
            "The book fills as designs are made, and every later task builds on it. You can also add pages and pictures you have.",
          )}
    </EmptyState>
  );
}

/** The Book view: every design the project has, with its versions, its parts and where it is used. */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { t, useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry, DesignKind } from "@/platform/ipc";
import { Button, EmptyState, IconButton, showContextMenu, type MenuItem } from "@/ui";
import { clock, day } from "../shared/format";
import { memberWord } from "../shared/mentions";
import { voiceOf, Tag } from "../shared/ui";
import { addFiles } from "./addFiles";
import { earlierVersions, entriesOf, findEntries, KINDS, kindOf, partsOf, usersOf } from "./model";
import { EntryPicture, fontOf, useEntryValue, VersionPicture } from "./Picture";
import { change, openEntry, openOnCanvas, openPage, useDesign, writeAt } from "./state";
import styles from "./Book.module.css";

function EntryState({ entry }: { entry: DesignEntry }) {
  const tx = useTx();
  if (entry.state === "inUse") return <Tag tone="success">{tx`Version ${entry.version}`}</Tag>;
  return entry.state === "retired" ? (
    <Tag>{tx("Retired")}</Tag>
  ) : (
    <Tag tone="accent">{tx(entry.state === "drawing" ? "Drawing" : "Proposed")}</Tag>
  );
}

/** "375 px · 2 comments". */
function useFacts(entry: DesignEntry): string {
  const tx = useTx();
  const value = useEntryValue(entry);
  const comments =
    entry.comments === 0 ? null : entry.comments === 1 ? tx("1 comment") : tx`${entry.comments} comments`;
  return [value || (entry.width ? `${entry.width} px` : null), comments].filter(Boolean).join(" · ");
}

const HEIGHT = 172;
const LOW = 72;

function EntryCard({ entry, on, width }: { entry: DesignEntry; on: boolean; width: number }) {
  const facts = useFacts(entry);
  const small = entry.kind === "colour" || entry.kind === "type" || entry.kind === "spacing";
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
      onDoubleClick={() => openOnCanvas(entry.id)}
    >
      <span className={styles.picture} aria-hidden="true">
        <EntryPicture entry={entry} box={{ width, height: small ? LOW : HEIGHT }} crop={entry.kind === "screen"} />
      </span>
      <span className={styles.name}>
        <b>{entry.name}</b>
        <EntryState entry={entry} />
      </span>
      <span className={styles.facts}>{facts}</span>
    </button>
  );
}

/** Colours, type and spacing in one row, over the parts drawn with them. */
function Foundations({ book }: { book: DesignBook }) {
  const tx = useTx();
  const colours = entriesOf(book, "colour");
  // The ones most designs use, in the order of the book.
  const main = useMemo(() => {
    const uses = (e: DesignEntry) => usersOf(book, e.id).length;
    const kept = new Set([...colours].sort((a, b) => uses(b) - uses(a)).slice(0, 6));
    return colours.filter((e) => kept.has(e));
  }, [book, colours]);
  const type = entriesOf(book, "type").filter((e) => usersOf(book, e.id).length > 0);
  const spacing = entriesOf(book, "spacing");
  if (!colours.length && !type.length && !spacing.length) return null;
  return (
    <section aria-label={tx("Foundations in use")}>
      <h3>{tx("Foundations in use")}</h3>
      <div className={styles.foundations}>
        {main.map((e) => (
          <button key={e.id} type="button" className={styles.colour} onClick={() => openEntry(e.id, "colour")}>
            <EntryPicture entry={e} box={{ width: 40, height: 28 }} />
            {e.name}
          </button>
        ))}
        {type.slice(0, 2).map((e) => (
          <TypeFact key={e.id} entry={e} />
        ))}
        {spacing.length > 0 && (
          <button type="button" className={styles.fact} onClick={() => openEntry(null, "spacing")}>
            <b>
              {spacing
                .slice(0, 4)
                .map((e) => (e.value ?? e.name).replace("px", ""))
                .join(" · ")}
            </b>
            {tx("Spacing")}
          </button>
        )}
      </div>
    </section>
  );
}

function TypeFact({ entry }: { entry: DesignEntry }) {
  return (
    <button type="button" className={styles.fact} onClick={() => openEntry(entry.id, "type")}>
      <b style={{ font: fontOf(entry) }}>{entry.name}</b>
      {useEntryValue(entry)}
    </button>
  );
}

const SIDES = 32;
const GAP = 10;
const LEAST = 190;
const INSET = 16;

/** The width of a card's picture: the cards share the row, and a drawing is scaled to its card. */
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

export function BookView({ book, query }: { book: DesignBook; query: string }) {
  const tx = useTx();
  const kind = useDesign((s) => s.kind);
  const selected = useDesign((s) => s.entry);
  const [retired, setRetired] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const width = usePictureWidth(list);
  const entry = book.entries.find((e) => e.id === selected);
  const found = query.trim() ? findEntries(book, query) : null;
  const old = book.entries.filter((e) => e.kind === kind && e.state === "retired");
  const kinds: { kind: DesignKind; entries: DesignEntry[] }[] = found
    ? KINDS.map((k) => ({ kind: k.kind, entries: found.filter((e) => e.kind === k.kind) })).filter(
        (g) => g.entries.length,
      )
    : [{ kind, entries: retired ? [...entriesOf(book, kind), ...old] : entriesOf(book, kind) }];
  const parts = kindOf(kind).group === "Parts" && !found;
  return (
    <div className={styles.book}>
      <div ref={list} className={styles.entries}>
        {parts && <Foundations book={book} />}
        {kinds.map((g) => (
          <section key={g.kind} aria-label={tx(kindOf(g.kind).title)}>
            <h3>{tx(kindOf(g.kind).title)}</h3>
            {g.entries.length ? (
              <div className={styles.grid}>
                {g.entries.map((e) => (
                  <EntryCard key={e.id} entry={e} on={e.id === selected} width={width} />
                ))}
              </div>
            ) : (
              <p className={styles.none}>{tx("Nothing here yet. It appears when a design is made or added.")}</p>
            )}
          </section>
        ))}
        {found && !found.length && <EmptyState title={tx`Nothing in the book matches “${query.trim()}”`} />}
        {!found && old.length > 0 && (
          <Button size="small" variant="ghost" className={styles.retired} onClick={() => setRetired(!retired)}>
            {retired ? "Hide Retired" : old.length === 1 ? "Show 1 Retired" : tx`Show ${old.length} Retired`}
          </Button>
        )}
      </div>
      {entry && <EntryDetail key={entry.id} book={book} entry={entry} />}
    </div>
  );
}

function EntryDetail({ book, entry }: { book: DesignBook; entry: DesignEntry }) {
  const tx = useTx();
  const frame = book.frames.find((f) => f.id === entry.frame);
  const earlier = earlierVersions(entry);
  const users = usersOf(book, entry.id);
  const notes = [...entry.versions].filter((v) => v.note).sort((a, b) => b.number - a.number);
  const value = useEntryValue(entry);
  const natural = frame ?? { width: entry.width ?? 375, height: 800 };
  const retire = (state: DesignEntry["state"], note: string) =>
    void change({ type: "designEntrySave", entry: { ...entry, state }, note });
  const more = (): MenuItem[] => [
    { label: "Open on the Canvas", run: () => openOnCanvas(entry.id) },
    {
      label: "Compare Versions",
      disabled: !earlier.length,
      run: () => useDesign.setState({ compare: { entry: entry.id, version: 0 } }),
    },
    { kind: "separator" },
    entry.state === "retired"
      ? { label: "Use Again", run: () => retire("inUse", tx("In use again")) }
      : { label: "Retire", run: () => retire("retired", tx("Retired")) },
  ];
  const comment = () => {
    openOnCanvas(entry.id);
    const page = frame && book.pages.some((p) => p.id === frame.page) ? frame.page : null;
    writeAt(page ?? "book", { frame: page ? frame!.id : entry.id, x: 0.5, y: 0.5 });
  };
  return (
    <aside className={styles.detail} aria-label={entry.name}>
      <header>
        <b>{entry.name}</b>
        <EntryState entry={entry} />
        <span />
        <IconButton
          icon="more-horizontal"
          title="More"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            showContextMenu({ x: r.left, y: r.bottom + 2 }, more());
          }}
        />
        <IconButton icon="close" title="Close" onClick={() => useDesign.setState({ entry: null })} />
      </header>
      <DetailPicture entry={entry} />
      <dl>
        {entry.value && entry.kind !== "screen" && <Fact name={tx("Value")}>{value}</Fact>}
        {partsOf(book, entry).map((g) => (
          <Fact key={g.kind} name={tx(g.kind === "component" ? "Parts" : kindOf(g.kind).title)}>
            <Entries entries={g.entries} />
          </Fact>
        ))}
        {users.length > 0 && (
          <Fact name={tx("Used in")}>
            <Entries entries={users} />
          </Fact>
        )}
        {entry.path && <Fact name={t("factory.from")}>{entry.path}</Fact>}
      </dl>
      {earlier.length > 0 && (
        <section aria-label={tx("Earlier versions")}>
          <h3>{tx("Earlier versions")}</h3>
          <div className={styles.versions}>
            {earlier.slice(0, 6).map((v) => (
              <button
                key={v.number}
                type="button"
                aria-label={tx`Compare with version ${v.number}`}
                onClick={() => useDesign.setState({ compare: { entry: entry.id, version: v.number } })}
              >
                <span aria-hidden="true">
                  <VersionPicture version={v} title={entry.name} box={{ width: 84, height: 96 }} natural={natural} />
                </span>
                {`${day(v.atMs)} ${clock(v.atMs)}`}
              </button>
            ))}
          </div>
        </section>
      )}
      <div className={styles.buttons}>
        <Button size="small" icon="grid" onClick={() => openOnCanvas(entry.id)}>
          Open on the Canvas
        </Button>
        <Button size="small" variant="ghost" icon="comment-add" onClick={comment}>
          Comment
        </Button>
      </div>
      {notes.length > 0 && (
        <section aria-label={tx("What changed")}>
          <h3>{tx("What changed")}</h3>
          <ol className={styles.changes}>
            {notes.map((v) => (
              <li key={v.number}>
                <b>{v.number}</b>
                <span>{v.note}</span>
                <span>
                  {tx(voiceOf(v.by))} · {day(v.atMs)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </aside>
  );
}

function DetailPicture({ entry }: { entry: DesignEntry }) {
  const frame = useDesign((s) => s.book?.frames.find((f) => f.id === entry.frame));
  const scale = frame ? Math.min(1.14, 340 / frame.width) : 1;
  const box = frame ? { width: frame.width * scale, height: frame.height * scale } : { width: 340, height: 120 };
  return (
    <span className={styles.large}>
      <EntryPicture entry={entry} box={box} crop />
    </span>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Entries({ entries }: { entries: readonly DesignEntry[] }) {
  return entries.map((e, i) => (
    <span key={e.id}>
      <button type="button" className={styles.link} onClick={() => openEntry(e.id, e.kind)}>
        {e.name}
      </button>
      {i < entries.length - 1 && ", "}
    </span>
  ));
}

/** A book with nothing in it: being read for the first time, or waiting for the first design. */
export function EmptyBook({ reading }: { reading: string | null }) {
  const tx = useTx();
  return (
    <EmptyState
      title={reading ? tx`${memberWord(reading)} is reading the designs this project already has` : tx("No designs yet")}
      actions={
        <>
          <Button onClick={() => void addFiles()}>Add Designs…</Button>
          {!reading && (
            <Button variant="ghost" onClick={() => openPage("book")}>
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

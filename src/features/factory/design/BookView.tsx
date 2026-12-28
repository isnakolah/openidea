/** The Book view: every design the project has, with its versions, its parts and where it is used. */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { t, useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry, DesignFrame, DesignKind, DesignVersion } from "@/platform/ipc";
import { Button, EmptyState, IconButton, showContextMenu, tooltipAttrs, type MenuItem } from "@/ui";
import { clock, day } from "../shared/format";
import { memberWord } from "../shared/mentions";
import { voiceOf } from "../shared/ui";
import { addFiles } from "./addFiles";
import {
  earlierVersions,
  entriesOf,
  findEntries,
  findPages,
  groupsOn,
  inFileOrder,
  isOpen,
  KINDS,
  kindOf,
  pagesOn,
  partsOf,
  placeOf,
  sizeOf,
  spacingGroups,
  usersOf,
  versionsOf,
} from "./model";
import { EntryPicture, fontOf, FrameTop, KeptPicture, useEntryValue } from "./Picture";
import { change, openEntry, openFrame, openOnCanvas, openPage, useDesign, writeAt } from "./state";
import { EntryState, LeftOut, Nothing, PlaceLink, TokenGroups, TokenPicture } from "./Tokens";
import styles from "./Book.module.css";

/** "375 px · 2 comments". */
function useFacts(entry: DesignEntry): string {
  const tx = useTx();
  const value = useEntryValue(entry);
  const count = useDesign(
    ({ book }) =>
      book?.comments.filter((c) => isOpen(c) && c.frame !== null && (c.frame === entry.id || c.frame === entry.frame))
        .length ?? 0,
  );
  const comments = count === 0 ? null : count === 1 ? tx("1 comment") : tx`${count} comments`;
  const lines = useDesign((s) => s.book?.tokenLines);
  const place = entry.kind === "colour" ? placeOf(entry, lines)?.short : null;
  return [value || (entry.width ? `${entry.width} px` : null), place, comments].filter(Boolean).join(" · ");
}

const HEIGHT = 172;
const LOW = 72;

/** Whether a card is near the screen. A book has hundreds of screens, each a document of its own. */
function useNear(card: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([seen]) => setNear(seen!.isIntersecting), { rootMargin: "300px" });
    observer.observe(card.current!);
    return () => observer.disconnect();
  }, [card]);
  return near;
}

/** A built screen; it is looked at on its page. */
function ScreenCard({ frame, width }: { frame: DesignFrame; width: number }) {
  const tx = useTx();
  const card = useRef<HTMLButtonElement>(null);
  const near = useNear(card);
  const size = sizeOf(frame, frame.states[0]);
  const facts = [`${size.width} px`, frame.states.length > 1 && tx`${frame.states.length} states`];
  return (
    <button ref={card} type="button" className={styles.card} onClick={() => openFrame(frame.id)}>
      <span className={styles.picture} style={{ height: HEIGHT }} aria-hidden="true">
        {near && <FrameTop frame={frame} box={{ width, height: HEIGHT }} />}
      </span>
      <span className={styles.name}>
        <b>{frame.title}</b>
      </span>
      <span className={styles.facts}>{facts.filter(Boolean).join(" · ")}</span>
    </button>
  );
}

/** The built screens by the groups of their pages, those of `only` when something is looked for. */
function BuiltScreens({ book, width, only }: { book: DesignBook; width: number; only?: ReadonlySet<string> }) {
  const tx = useTx();
  const selected = useDesign((s) => s.entry);
  return groupsOn(book, "built").map(({ group, pages }) => {
    const frames = pages.flatMap((p) => book.frames.filter((f) => f.page === p.id && (!only || only.has(f.id))));
    if (!frames.length) return null;
    const title = group?.title ?? tx("Built");
    return (
      <section key={group?.id ?? ""} aria-label={title}>
        <h3>{title}</h3>
        <div className={styles.grid}>
          {frames.map((f) => {
            const entry = book.entries.find((e) => e.frame === f.id && e.state !== "retired");
            return entry ? (
              <EntryCard key={f.id} entry={entry} on={entry.id === selected} width={width} />
            ) : (
              <ScreenCard key={f.id} frame={f} width={width} />
            );
          })}
        </div>
      </section>
    );
  });
}

function EntryCard({ entry, on, width }: { entry: DesignEntry; on: boolean; width: number }) {
  const facts = useFacts(entry);
  const card = useRef<HTMLButtonElement>(null);
  const near = useNear(card);
  const height = entry.kind === "colour" ? LOW : HEIGHT;
  return (
    <button
      ref={card}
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
      <span className={styles.picture} style={{ height }} aria-hidden="true">
        {near && <EntryPicture entry={entry} box={{ width, height }} crop={entry.kind === "screen"} />}
      </span>
      <span className={styles.name}>
        <b>{entry.name}</b>
        <EntryState entry={entry} />
      </span>
      <span
        className={styles.facts}
        {...(entry.kind === "colour" && tooltipAttrs(entry.path ?? undefined, undefined, true))}
      >
        {facts}
      </span>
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
  const spacing = spacingGroups(entriesOf(book, "spacing"))[0]?.entries ?? [];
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
      <b style={fontOf(entry)}>{entry.name}</b>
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
  const onBuilt = useMemo(() => {
    const pages = new Set(pagesOn(book, "built").map((p) => p.id));
    return new Set(book.frames.filter((f) => pages.has(f.page)).map((f) => f.id));
  }, [book]);
  const screens = found
    ? new Set(
        [
          ...findPages(book, query).flatMap((p) => p.frames.map((f) => f.id)),
          ...found.map((e) => e.frame ?? ""),
        ].filter((id) => onBuilt.has(id)),
      )
    : undefined;
  // A built screen stands with its group, whether or not the book has an entry for it.
  const apart = (entries: DesignEntry[]) =>
    entries.filter((e) => e.kind !== "screen" || e.state === "retired" || !onBuilt.has(e.frame ?? ""));
  const old = book.entries.filter((e) => e.kind === kind && e.state === "retired");
  const kinds: { kind: DesignKind; entries: DesignEntry[] }[] = found
    ? KINDS.map((k) => ({ kind: k.kind, entries: apart(found.filter((e) => e.kind === k.kind)) })).filter(
        (g) => g.entries.length,
      )
    : [{ kind, entries: apart(retired ? [...entriesOf(book, kind), ...old] : entriesOf(book, kind)) }];
  const parts = kindOf(kind).group === "Parts" && !found;
  return (
    <div className={styles.book}>
      <div ref={list} className={styles.entries}>
        {parts && <Foundations book={book} />}
        {(found || kind === "screen") && <BuiltScreens book={book} width={width} only={screens} />}
        {(kind === "screen" && onBuilt.size > 0 && !found ? kinds.filter((g) => g.entries.length) : kinds).map((g) =>
          g.entries.length > 0 && (g.kind === "type" || g.kind === "spacing") ? (
            <Fragment key={g.kind}>
              {!found && <LeftOut book={book} kind={g.kind} />}
              <TokenGroups book={book} kind={g.kind} entries={g.entries} />
            </Fragment>
          ) : (
            <section key={g.kind} aria-label={tx(kindOf(g.kind).title)}>
              <h3>{tx(kindOf(g.kind).title)}</h3>
              {!found && <LeftOut book={book} kind={g.kind} />}
              {g.entries.length ? (
                <div className={styles.grid}>
                  {(g.kind === "colour" ? inFileOrder(g.entries, book.tokenLines) : g.entries).map((e) => (
                    <EntryCard key={e.id} entry={e} on={e.id === selected} width={width} />
                  ))}
                </div>
              ) : (
                <Nothing key={g.kind} book={book} kind={g.kind} />
              )}
            </section>
          ),
        )}
        {found && !found.length && !screens?.size && (
          <EmptyState title={tx`Nothing in the book matches “${query.trim()}”`} />
        )}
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
  // What is read from the code has its history there.
  const isToken = entry.kind === "colour" || entry.kind === "type" || entry.kind === "spacing";
  const earlier = isToken ? [] : earlierVersions(entry);
  const place = placeOf(entry, book.tokenLines);
  const users = usersOf(book, entry.id);
  const notes = versionsOf(entry).filter((v) => v.note);
  const value = useEntryValue(entry);
  const natural = frame ? sizeOf(frame, frame.states[0]) : { width: entry.width ?? 375, height: 800 };
  const retire = (state: DesignEntry["state"], note: string) =>
    void change({ type: "designEntrySave", entry: { ...entry, state }, note });
  const compare = (version: DesignVersion | null) =>
    useDesign.setState({ compare: { of: "entry", id: entry.id, digest: version?.digest ?? null } });
  const more = (): MenuItem[] => [
    { label: "Open on the Canvas", run: () => openOnCanvas(entry.id) },
    ...(isToken
      ? []
      : [{ label: "Earlier Drawings", disabled: !earlier.length, run: () => compare(null) } satisfies MenuItem]),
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
      {isToken && entry.kind !== "colour" ? (
        <TokenPicture book={book} entry={entry} />
      ) : (
        <DetailPicture entry={entry} />
      )}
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
        {place && (
          <Fact name={t("factory.from")}>
            <PlaceLink place={place} whole />
          </Fact>
        )}
      </dl>
      {earlier.length > 0 && (
        <section aria-label={tx("Earlier Drawings")}>
          <h3>{tx("Earlier Drawings")}</h3>
          <div className={styles.versions}>
            {earlier.slice(0, 6).map((v) => (
              <button
                key={`${v.atMs}:${v.digest}`}
                type="button"
                aria-label={tx`Compare with the drawing of ${day(v.atMs)} ${clock(v.atMs)}`}
                onClick={() => compare(v)}
              >
                <span aria-hidden="true">
                  <KeptPicture
                    of={{ type: "entry", digest: v.digest }}
                    digest={v.digest}
                    title={entry.name}
                    box={{ width: 84, height: 96 }}
                    natural={natural}
                  />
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
        <section aria-label={tx("What Changed")}>
          <h3>{tx("What Changed")}</h3>
          <ol className={styles.changes}>
            {notes.map((v) => (
              <li key={`${v.atMs}:${v.digest}`}>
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
  const size = frame && sizeOf(frame, frame.states[0]);
  const scale = size ? Math.min(1.14, 340 / size.width) : 1;
  const box = size ? { width: size.width * scale, height: size.height * scale } : { width: 340, height: 120 };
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
      title={
        reading ? tx`${memberWord(reading)} is reading the designs this project already has` : tx("No designs yet")
      }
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

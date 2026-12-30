/** The facts of an entry of the book: in the Book with its picture, on the canvas beside the entry itself. */
import { useEffect, type ReactNode } from "react";
import clsx from "clsx";
import { t, useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry } from "@/platform/ipc";
import { Button, IconButton, showContextMenu, type MenuItem } from "@/ui";
import { day } from "../shared/format";
import { voiceOf } from "../shared/ui";
import { isFoundation, placeOfEntry, showEntry } from "./bookKinds";
import { frameMenu, showBeside, useChosen } from "./canvasApi";
import { focusCanvas } from "./designList";
import { kindOf, partsOf, placeOf, sizeOf, usersOf, versionsOf } from "./model";
import { EntryPicture, useEntryValue } from "./Picture";
import { change, useDesign } from "./state";
import { EntryState, PlaceLink, TokenPicture } from "./Tokens";
import styles from "./Book.module.css";

/** On the canvas: the key of the entry's frame, and what closes the card. */
interface Beside {
  frame: string;
  close: () => void;
}

/** Shows the facts of the component or asset that is chosen on the canvas. */
export function useEntryBeside() {
  const chosen = useChosen();
  const only = chosen.length === 1 && chosen[0]!.role === "entry" ? chosen[0]! : null;
  const frame = only?.key ?? null;
  const id = only?.entry ?? null;
  useEffect(() => {
    const entry = useDesign.getState().book?.entries.find((e) => e.id === id);
    if (frame === null || !entry) return;
    // Another card may have taken its place, and that one is not ours to close.
    let isOurs = true;
    const close = () => {
      if (isOurs) showBeside(null);
      isOurs = false;
    };
    const closeByHand = () => {
      close();
      focusCanvas();
    };
    showBeside({
      frame,
      label: entry.name,
      content: <LiveDetail id={entry.id} beside={{ frame, close: closeByHand }} />,
      onClose: () => (isOurs = false),
    });
    return close;
  }, [frame, id]);
}

/** The card stays while the book is read again, so it looks its entry up itself. */
function LiveDetail({ id, beside }: { id: string; beside: Beside }) {
  const book = useDesign((s) => s.book);
  const entry = book?.entries.find((e) => e.id === id);
  return book && entry ? <EntryDetail book={book} entry={entry} beside={beside} /> : null;
}

export function EntryDetail({ book, entry, beside }: { book: DesignBook; entry: DesignEntry; beside?: Beside }) {
  const tx = useTx();
  const isValue = isFoundation(entry.kind);
  const from = placeOf(entry, book.tokenLines);
  const users = usersOf(book, entry.id);
  const notes = versionsOf(entry).filter((v) => v.note);
  const value = useEntryValue(entry);
  const onCanvas = !beside && placeOfEntry(book, entry) !== null;
  const retire = (state: DesignEntry["state"], note: string) =>
    void change({ type: "designEntrySave", entry: { ...entry, state }, note });
  const more = (): MenuItem[] => [
    ...(beside ? [...frameMenu(beside.frame), { kind: "separator" } satisfies MenuItem] : []),
    entry.state === "retired"
      ? { label: "Use Again", run: () => retire("inUse", tx("In use again")) }
      : { label: "Retire", run: () => retire("retired", tx("Retired")) },
  ];
  return (
    <aside className={clsx(styles.detail, beside && styles.beside)} aria-label={entry.name}>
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
        <IconButton
          icon="close"
          title="Close"
          onClick={() => (beside ? beside.close() : useDesign.setState({ entry: null }))}
        />
      </header>
      {beside ? null : isValue && entry.kind !== "colour" ? (
        <TokenPicture book={book} entry={entry} />
      ) : (
        <DetailPicture entry={entry} />
      )}
      <dl>
        {entry.value && entry.kind !== "screen" && <Fact name={tx("Value")}>{value}</Fact>}
        {partsOf(book, entry).map((g) => (
          <Fact key={g.kind} name={tx(g.kind === "component" ? "Parts" : kindOf(g.kind).title)}>
            <Entries book={book} entries={g.entries} />
          </Fact>
        ))}
        {users.length > 0 && (
          <Fact name={tx("Used in")}>
            <Entries book={book} entries={users} />
          </Fact>
        )}
        {from && (
          <Fact name={t("factory.from")}>
            <PlaceLink place={from} whole />
          </Fact>
        )}
      </dl>
      {onCanvas && (
        <div className={styles.buttons}>
          <Button size="small" icon="grid" onClick={() => showEntry(book, entry)}>
            Open on the Canvas
          </Button>
        </div>
      )}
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

function Entries({ book, entries }: { book: DesignBook; entries: readonly DesignEntry[] }) {
  return entries.map((e, i) => (
    <span key={e.id}>
      <button type="button" className={styles.link} onClick={() => showEntry(book, e)}>
        {e.name}
      </button>
      {i < entries.length - 1 && ", "}
    </span>
  ));
}

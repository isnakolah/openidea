/** The project's own typography and spacing in the Book: each token set or drawn as what it is. */
import { useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry, DesignKind } from "@/platform/ipc";
import { fontAvailable } from "@/platform/fonts";
import { useProject } from "@/platform/project";
import { Button, Spinner, tooltipAttrs } from "@/ui";
import { Tag } from "../shared/ui";
import { addFiles } from "./addFiles";
import {
  entriesOf,
  firstFamily,
  isCorner,
  isGenericFamily,
  type Place,
  placeOf,
  spacingGroups,
  specimensOf,
  textFamilyOf,
  typeGroups,
  typeOf,
} from "./model";
import { fontOf, openBookFile, useEntryValue } from "./Picture";
import { openOnCanvas, readFoundations, useDesign } from "./state";
import styles from "./Book.module.css";

/** A foundation says how far it is only when it is not in use. */
export function EntryState({ entry }: { entry: DesignEntry }) {
  const tx = useTx();
  if (entry.state === "inUse")
    return entry.kind === "colour" || entry.kind === "type" || entry.kind === "spacing" ? null : (
      <Tag tone="success">{tx("In use")}</Tag>
    );
  return entry.state === "retired" ? (
    <Tag>{tx("Retired")}</Tag>
  ) : (
    <Tag tone="accent">{tx(entry.state === "drawing" ? "Drawing" : "Proposed")}</Tag>
  );
}

const pick = (entry: DesignEntry, on: boolean) => useDesign.setState({ entry: on ? null : entry.id });

/** Opens the file at the token. */
export function PlaceLink({ place, whole, className }: { place: Place; whole?: boolean; className?: string }) {
  const tx = useTx();
  const { path, line } = place;
  return (
    <button
      type="button"
      className={clsx(styles.link, className)}
      aria-label={line === null ? tx`Open ${path}` : tx`Open ${path} at line ${line}`}
      onClick={() => openBookFile(path, line)}
      {...(whole ? {} : tooltipAttrs(path, undefined, true))}
    >
      {whole ? (line === null ? path : `${path}:${line}`) : place.short}
    </button>
  );
}

/** Whether this computer can draw a typeface. One of the app's own is loaded before it is asked for. */
function useInstalled(family: string): boolean {
  const [missing, setMissing] = useState<string | null>(null);
  useEffect(() => {
    if (!family || isGenericFamily(family)) return;
    let gone = false;
    const look = () => {
      if (!gone) setMissing(fontAvailable(family) ? null : family);
    };
    void Promise.resolve(document.fonts?.load(`13px "${family.replaceAll('"', "")}"`)).then(look, look);
    return () => {
      gone = true;
    };
  }, [family]);
  return missing !== family || !family;
}

function Card({ entry, on, facts, children }: { entry: DesignEntry; on: boolean; facts: string; children: ReactNode }) {
  const book = useDesign((s) => s.book);
  const place = placeOf(entry, book?.tokenLines);
  return (
    <button
      type="button"
      className={clsx(styles.card, on && styles.cardOn)}
      aria-pressed={on}
      onClick={() => pick(entry, on)}
      onDoubleClick={() => openOnCanvas(entry.id)}
    >
      {children}
      <span className={styles.name}>
        <b>{entry.name}</b>
        <EntryState entry={entry} />
      </span>
      <span className={styles.facts} {...tooltipAttrs(place?.path, undefined, true)}>
        {[facts, place?.short].filter(Boolean).join(" · ")}
      </span>
    </button>
  );
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789";

function FamilyCard({ entry, on, words }: { entry: DesignEntry; on: boolean; words: string }) {
  const tx = useTx();
  const family = firstFamily(entry.value);
  const installed = useInstalled(family);
  const fontFamily = entry.value ?? undefined;
  return (
    <Card entry={entry} on={on} facts={installed ? family : tx`${family}, not installed here`}>
      <span className={styles.family} style={{ fontFamily }} aria-hidden="true">
        {words}
      </span>
      <span className={styles.letters} style={{ fontFamily }} aria-hidden="true">
        {LETTERS}
      </span>
    </Card>
  );
}

function Line({ entry, on, children }: { entry: DesignEntry; on: boolean; children: ReactNode }) {
  const value = useEntryValue(entry);
  const lines = useDesign((s) => s.book?.tokenLines);
  const from = placeOf(entry, lines);
  return (
    <div className={clsx(styles.token, on && styles.tokenOn)}>
      <button
        type="button"
        className={styles.see}
        aria-pressed={on}
        onClick={() => pick(entry, on)}
        onDoubleClick={() => openOnCanvas(entry.id)}
      >
        <span className={styles.specimen} aria-hidden="true">
          {children}
        </span>
        <span className={styles.tokenName}>
          {entry.name} <EntryState entry={entry} />
        </span>
        <span className={styles.tokenValue}>{value}</span>
      </button>
      {from && <PlaceLink place={from} className={styles.from} />}
    </div>
  );
}

/** A corner, or a bar as long as the value. */
const SpacingMark = ({ entry }: { entry: DesignEntry }) =>
  isCorner(entry) ? (
    <i className={styles.corner} style={{ borderTopLeftRadius: entry.value ?? undefined }} />
  ) : (
    <i className={styles.length} style={{ width: entry.value ?? 0 }} />
  );

/** What is set in the project's type: the names of its screens, else its own. */
function useSpecimens(book: DesignBook): string[] {
  const project = useProject((s) => s.project?.name);
  return specimensOf(book, project ?? "OpenIDEA");
}

/** Says that a section is not all the project has. */
export function LeftOut({ book, kind }: { book: DesignBook; kind: DesignKind }) {
  const tx = useTx();
  const { left = 0, withheld: count = 0 } = book.foundationsLeft?.find((l) => l.kind === kind) ?? {};
  if (!left && !count) return null;
  const shown = entriesOf(book, kind).filter((e) => e.captured).length;
  const total = shown + left;
  return (
    <p className={styles.leftOut}>
      {left > 0 && <span>{tx`${shown} of ${total}, the ones the code uses most.`}</span>}
      {count > 0 && <span>{tx`${count} left out by the privacy scan.`}</span>}
    </p>
  );
}

/** Typography or spacing in its groups; a group with nothing in it is left out. */
export function TokenGroups({ book, kind, entries }: { book: DesignBook; kind: DesignKind; entries: DesignEntry[] }) {
  const tx = useTx();
  const selected = useDesign((s) => s.entry);
  const words = useSpecimens(book);
  const family = textFamilyOf(book);
  const word = (i: number) => words[i % words.length]!;
  if (kind === "spacing")
    return spacingGroups(entries).map(({ title, entries: all }) => (
      <section key={title} aria-label={tx(title)}>
        <h3>{tx(title)}</h3>
        <div className={styles.scale}>
          {all.map((e) => (
            <Line key={e.id} entry={e} on={e.id === selected}>
              <SpacingMark entry={e} />
            </Line>
          ))}
        </div>
      </section>
    ));
  return typeGroups(entries, book.tokenLines).map(({ part, title, entries: all }) => (
    <section key={part} aria-label={tx(title)}>
      <h3>{tx(title)}</h3>
      {part === "family" ? (
        <div className={styles.pair}>
          {all.map((e, i) => (
            <FamilyCard key={e.id} entry={e} on={e.id === selected} words={word(i)} />
          ))}
        </div>
      ) : part === "lineHeight" ? (
        <div className={styles.grid}>
          {all.map((e) => (
            <Card key={e.id} entry={e} on={e.id === selected} facts={e.value ?? ""}>
              <span className={styles.lead} style={fontOf(e, family)} aria-hidden="true">
                {words.slice(0, 6).join(", ")}
              </span>
            </Card>
          ))}
        </div>
      ) : (
        <div className={styles.scale}>
          {all.map((e, i) => (
            <Line key={e.id} entry={e} on={e.id === selected}>
              {/* Weights are told apart by the same words. */}
              <span style={fontOf(e, family)}>{word(part === "weight" ? 0 : i)}</span>
            </Line>
          ))}
        </div>
      )}
    </section>
  ));
}

/** One token at the top of its detail. */
export function TokenPicture({ book, entry }: { book: DesignBook; entry: DesignEntry }) {
  const words = useSpecimens(book);
  const family = textFamilyOf(book);
  const part = entry.kind === "type" ? typeOf(entry).part : null;
  return (
    <span className={styles.shown} aria-hidden="true">
      {part === null ? (
        <SpacingMark entry={entry} />
      ) : (
        <span style={{ ...fontOf(entry, family), ...(part === "family" && { fontSize: 30 }) }}>
          {part === "lineHeight" ? words.slice(0, 6).join(", ") : words[0]}
        </span>
      )}
    </span>
  );
}

const NONE: Partial<Record<DesignKind, string>> = {
  colour: "This project has no colour tokens.",
  type: "This project has no typography tokens.",
  spacing: "This project has no spacing tokens.",
};

/** A section without entries: not read yet, read and there are none, or nothing drawn. */
export function Nothing({ book, kind }: { book: DesignBook; kind: DesignKind }) {
  const tx = useTx();
  const [reading, setReading] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const none = NONE[kind];
  if (!none) return <p className={styles.none}>{tx("Nothing here yet. It appears when a design is made or added.")}</p>;
  // All there are were left out, and the line over this says so.
  if (book.foundationsLeft?.some((l) => l.kind === kind)) return null;
  if (book.foundationsRead)
    return (
      <div className={styles.empty}>
        <p className={styles.none}>{tx(none)}</p>
        <Button size="small" onClick={() => void addFiles()}>
          Add Designs…
        </Button>
      </div>
    );
  const read = async () => {
    setReading(true);
    setWhy(await readFoundations());
    setReading(false);
  };
  return (
    <div className={styles.empty}>
      <p className={styles.none} role="status">
        {why ?? tx("Not read from the project yet.")}
      </p>
      <Button size="small" disabled={reading} aria-busy={reading || undefined} onClick={() => void read()}>
        {reading && <Spinner size={12} />}
        {tx("Read From the Project")}
      </Button>
    </div>
  );
}

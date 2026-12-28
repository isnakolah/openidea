/** The list beside the designs: names, or with one button a 44 px strip of icons. */
import type { ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry, DesignFrame, DesignPage } from "@/platform/ipc";
import { Icon, IconButton, Spinner, tooltipAttrs } from "@/ui";
import { showKind } from "./CanvasView";
import {
  commentsOn,
  entriesOf,
  framesOn,
  groupsOn,
  isHeldByOther,
  isOpen,
  isToChoose,
  KINDS,
  kindOf,
  WHOLE_BOOK,
} from "./model";
import type { Feature } from "./features";
import { PageTree, troubleOf } from "./PageTree";
import { standingIn } from "./standing";
import { openEntry, openPage, pageOf, setNarrow, shelfOf, showsOptions, useDesign, useSideList } from "./state";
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
  icon: string;
  name: string;
  /** Shown instead of the icon in the strip, where many rows share one. */
  letter?: boolean;
  on?: boolean;
  end?: ReactNode;
  /** The end in words, for the strip's tooltip. */
  said?: string;
  /** Something new or in progress: a dot in the strip. */
  dot?: boolean;
  onClick: () => void;
}

function Row({ icon, name, letter, on, end, said, dot, onClick }: RowProps) {
  const narrow = useSideList((s) => s.narrow);
  return (
    <button
      type="button"
      className={clsx(styles.item, on && styles.itemOn)}
      aria-current={on || undefined}
      aria-label={said ? `${name}, ${said}` : name}
      onClick={onClick}
      {...(narrow ? tooltipAttrs(said ? `${name} · ${said}` : name, undefined, true) : {})}
    >
      {narrow && letter ? <span className={styles.itemLetter}>{name.charAt(0)}</span> : <Icon name={icon} size={14} />}
      <span className={styles.itemName}>{name}</span>
      {end !== undefined && <span className={styles.itemEnd}>{end}</span>}
      {narrow && dot && <i className={styles.dot} />}
    </button>
  );
}

/** `given`: the title is the person's own and shown as it is. */
function Group({ title, given, children }: { title: string; given?: boolean; children: ReactNode }) {
  const tx = useTx();
  const name = given ? title : tx(title);
  return (
    <div role="group" aria-label={name} className={styles.group}>
      <span className={styles.groupTitle} aria-hidden="true">
        {name}
      </span>
      {children}
    </div>
  );
}

/** `pages`: it holds the tree of pages, which scrolls by itself. */
function List({ label, pages, children }: { label: string; pages?: boolean; children: ReactNode }) {
  const narrow = useSideList((s) => s.narrow);
  return (
    <nav aria-label={label} className={clsx(styles.list, narrow && styles.narrow, pages && styles.withPages)}>
      {children}
    </nav>
  );
}

/** "5 + 1": in use, and proposed or being drawn. */
function counted(entries: readonly DesignEntry[]): { text: string; fresh: number } {
  const fresh = entries.filter((e) => e.state !== "inUse").length;
  return { text: fresh ? `${entries.length - fresh} + ${fresh}` : String(entries.length), fresh };
}

export function BookList({ book }: { book: DesignBook }) {
  const tx = useTx();
  const kind = useDesign((s) => s.kind);
  return (
    <List label={tx("Sections of the design book")}>
      {(["Foundations", "Parts"] as const).map((group) => (
        <Group key={group} title={group}>
          {KINDS.filter((k) => k.group === group).map((k) => {
            const { text, fresh } = counted(entriesOf(book, k.kind));
            return (
              <Row
                key={k.kind}
                icon={k.icon}
                name={tx(k.title)}
                on={k.kind === kind}
                end={fresh ? <b>{text}</b> : text}
                said={text}
                dot={fresh > 0}
                onClick={() => openEntry(null, k.kind)}
              />
            );
          })}
        </Group>
      ))}
    </List>
  );
}

export function CanvasList({ book, feature }: { book: DesignBook; feature: Feature | undefined }) {
  const id = useDesign(pageOf);
  const narrow = useSideList((s) => s.narrow);
  if (id === WHOLE_BOOK) return <WholeList book={book} />;
  const page = book.pages.find((p) => p.id === id);
  if (narrow) return <Strip book={book} page={page} />;
  return <Wide book={book} page={page} feature={feature} />;
}

/** What is in the book, while the canvas shows all of it. */
function WholeList({ book }: { book: DesignBook }) {
  const tx = useTx();
  const narrow = useSideList((s) => s.narrow);
  const selection = useDesign((s) => s.selection);
  const kinds = new Set(book.entries.filter((e) => selection.includes(e.id)).map((e) => e.kind));
  const kind = kinds.size === 1 ? [...kinds][0] : null;
  const total = String(entriesOf(book).length);
  return (
    <List label={tx("What is in the book")}>
      {!narrow && book.pages.length > 0 && <PageTree book={book} />}
      <Group title={book.pages.length ? "Design book" : "First version"}>
        <Row
          icon="layers"
          name={tx("Everything")}
          on={!kind}
          end={total}
          said={total}
          onClick={() => showKind(book, null)}
        />
        {KINDS.map((k) => {
          const count = entriesOf(book, k.kind).length;
          return count ? (
            <Row
              key={k.kind}
              icon={k.icon}
              name={tx(k.title)}
              on={kind === k.kind}
              end={count}
              said={String(count)}
              onClick={() => showKind(book, k.kind)}
            />
          ) : null;
        })}
      </Group>
      {narrow && <PageLetters book={book} current={null} />}
    </List>
  );
}

/** The pages of the shelf by their first letters, a line between the groups. */
function PageLetters({ book, current }: { book: DesignBook; current: string | null }) {
  const tx = useTx();
  const shelf = useDesign(shelfOf);
  return groupsOn(book, shelf)
    .filter((g) => g.pages.length > 0)
    .map(({ group, pages }) => (
      <Group key={group?.id ?? ""} title={group?.title ?? "Pages"} given={group !== null}>
        {pages.map((p) => (
          <Row
            key={p.id}
            letter
            icon="document"
            name={p.title}
            on={p.id === current}
            said={[standingIn(book, p).text, troubleOf(p, tx)].filter(Boolean).join(", ") || undefined}
            dot={isToChoose(p) || p.problem !== null || p.copyOf !== null}
            onClick={() => openPage(p.id)}
          />
        ))}
      </Group>
    ));
}

/** The whole book stays in reach while something is asked on it. */
function WholeBookRow({ book }: { book: DesignBook }) {
  const tx = useTx();
  return commentsOn(book, WHOLE_BOOK).some(isOpen) ? (
    <Row letter icon="layers" name={tx("Design book")} onClick={() => openPage(WHOLE_BOOK)} />
  ) : null;
}

function Strip({ book, page }: { book: DesignBook; page: DesignPage | undefined }) {
  const tx = useTx();
  return (
    <List label={tx("Pages and frames")}>
      <PageLetters book={book} current={page?.id ?? null} />
      <WholeBookRow book={book} />
      {page && <Frames book={book} page={page} />}
    </List>
  );
}

function Wide({
  book,
  page,
  feature,
}: {
  book: DesignBook;
  page: DesignPage | undefined;
  feature: Feature | undefined;
}) {
  const tx = useTx();
  return (
    <List label={tx("Designs")} pages>
      <PageTree book={book} page={page?.id} feature={feature?.id} />
      <WholeBookRow book={book} />
      {page && (
        <div className={styles.here}>
          <Frames book={book} page={page} />
        </div>
      )}
    </List>
  );
}

/** What is on the page shown: its frames by row, and the way to the options one was chosen from. */
function Frames({ book, page }: { book: DesignBook; page: DesignPage }) {
  const tx = useTx();
  const narrow = useSideList((s) => s.narrow);
  const options = useDesign(showsOptions);
  if (options)
    return page.choice?.state === "chosen" ? (
      <button type="button" className={styles.more} onClick={() => openPage(page.id)}>
        {narrow ? (
          <Icon name="arrow-left" size={14} label={tx("Show the chosen design")} />
        ) : (
          tx("Show the chosen design")
        )}
      </button>
    ) : null;
  const frames = framesOn(book, page);
  const known = new Set(page.rows.map((r) => r.id));
  const groups = [
    { id: "", title: null, frames: frames.filter((f) => f.row === null || !known.has(f.row)) },
    ...page.rows.map((r) => ({ id: r.id, title: r.title, frames: frames.filter((f) => f.row === r.id) })),
  ].filter((g) => g.frames.length > 0);
  return (
    <>
      {groups.map((g) => (
        <Group key={g.id} title={g.title ?? "On this page"} given={g.title !== null}>
          {g.frames.map((f) => (
            <FrameRow key={f.id} book={book} frame={f} />
          ))}
        </Group>
      ))}
      {page.choice && (
        <button type="button" className={styles.more} onClick={() => openPage(page.id, true)}>
          {narrow ? (
            <Icon name="scale" size={14} label={tx("Show the options it was chosen from")} />
          ) : (
            tx("Show the options it was chosen from")
          )}
        </button>
      )}
    </>
  );
}

function FrameRow({ book, frame }: { book: DesignBook; frame: DesignFrame }) {
  const tx = useTx();
  const on = useDesign((s) => s.selection.includes(frame.id));
  const entry = book.entries.find((e) => e.id === frame.entry);
  const held = isHeldByOther(frame);
  const [end, said] = held
    ? [<Spinner key="held" size={12} />, tx("Being drawn")]
    : entry?.state === "inUse"
      ? [tx("Book"), tx("From the design book")]
      : frame.states.length > 1
        ? [String(frame.states.length), tx`${frame.states.length} states`]
        : [];
  return (
    <Row
      letter
      icon={kindOf(entry?.kind ?? "screen").icon}
      name={frame.title}
      on={on}
      end={end}
      said={said}
      onClick={() => useDesign.setState({ selection: [frame.id] })}
    />
  );
}

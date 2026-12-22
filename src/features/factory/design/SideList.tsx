/** The list beside the designs: names, or with one button a 44 px strip of icons. */
import type { ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry, DesignPage } from "@/platform/ipc";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { Avatar } from "../shared/ui";
import { showKind } from "./CanvasView";
import {
  commentsOn,
  entriesOf,
  framesOn,
  groupPages,
  isHeldByOther,
  isOpen,
  isToChoose,
  KINDS,
  kindOf,
  lettersOf,
  WHOLE_BOOK,
} from "./model";
import { openEntry, openPage, pageOf, setNarrow, showsOptions, useDesign, useSideList } from "./state";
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

function List({ label, children }: { label: string; children: ReactNode }) {
  const narrow = useSideList((s) => s.narrow);
  return (
    <nav aria-label={label} className={clsx(styles.list, narrow && styles.narrow)}>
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

export function CanvasList({ book }: { book: DesignBook }) {
  const page = useDesign(pageOf);
  const options = useDesign(showsOptions);
  if (page === WHOLE_BOOK) return <WholeList book={book} />;
  return <PageList book={book} page={book.pages.find((p) => p.id === page)!} options={options} />;
}

/** What is in the book, while the canvas shows all of it. */
function WholeList({ book }: { book: DesignBook }) {
  const tx = useTx();
  const selection = useDesign((s) => s.selection);
  const kinds = new Set(book.entries.filter((e) => selection.includes(e.id)).map((e) => e.kind));
  const kind = kinds.size === 1 ? [...kinds][0] : null;
  const total = String(entriesOf(book).length);
  return (
    <List label={tx("What is in the book")}>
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
      {book.pages.length > 0 && <PageRows book={book} pages={book.pages} current={null} />}
    </List>
  );
}

function PageRows({
  book,
  pages,
  current,
}: {
  book: DesignBook;
  pages: readonly DesignPage[];
  current: string | null;
}) {
  const tx = useTx();
  return (
    <Group title="Pages">
      {pages.map((p) => {
        const letters = p.choice && isToChoose(p) ? lettersOf(p.choice, (a, b) => tx`${a} or ${b}`) : null;
        const said = letters ?? (p.inUse ? tx("In use") : p.task !== null ? `#${p.task}` : undefined);
        return (
          <Row
            key={p.id}
            letter
            icon="document"
            name={p.title}
            on={p.id === current}
            end={letters && p.id !== current ? <b>{letters}</b> : said}
            said={said}
            dot={letters !== null}
            onClick={() => openPage(p.id)}
          />
        );
      })}
      {commentsOn(book, WHOLE_BOOK).some(isOpen) && (
        <Row letter icon="layers" name={tx("Design book")} onClick={() => openPage(WHOLE_BOOK)} />
      )}
    </Group>
  );
}

function PageList({ book, page, options }: { book: DesignBook; page: DesignPage; options: boolean }) {
  const tx = useTx();
  const selection = useDesign((s) => s.selection);
  const narrow = useSideList((s) => s.narrow);
  const groups = groupPages(book);
  if (options)
    return (
      <List label={tx("Pages")}>
        {groups.toChoose.length > 0 && (
          <Group title="To choose">
            {groups.toChoose.map((p) => {
              const letters = lettersOf(p.choice!, (a, b) => tx`${a} or ${b}`);
              return (
                <Row
                  key={p.id}
                  letter
                  icon="document"
                  name={p.title}
                  on={p.id === page.id}
                  end={letters}
                  said={letters}
                  onClick={() => openPage(p.id)}
                />
              );
            })}
          </Group>
        )}
        <PageRows book={book} pages={groups.pages} current={null} />
        {groups.chosen.length > 0 && (
          <Group title="Chosen before">
            {groups.chosen.map((p) => (
              <Row
                key={p.id}
                letter
                icon="document"
                name={p.title}
                on={p.id === page.id}
                end={p.choice!.chosen}
                said={tx`${p.choice!.chosen ?? ""} was chosen`}
                onClick={() => openPage(p.id, true)}
              />
            ))}
          </Group>
        )}
      </List>
    );
  const frames = framesOn(book, page);
  return (
    <List label={tx("Pages and frames")}>
      <PageRows book={book} pages={book.pages} current={page.id} />
      <Group title="On this page">
        {frames.map((f) => {
          const entry = book.entries.find((e) => e.id === f.entry);
          const held = isHeldByOther(f);
          return (
            <Row
              key={f.id}
              letter
              icon={kindOf(entry?.kind ?? "screen").icon}
              name={f.title}
              on={selection.includes(f.id)}
              end={
                held ? (
                  <Avatar name={f.holder!} size="small" active />
                ) : entry?.state === "inUse" ? (
                  tx("Book")
                ) : undefined
              }
              said={
                held
                  ? tx`Held by ${f.holder!.replace("-", " ")}`
                  : entry?.state === "inUse"
                    ? tx("From the design book")
                    : undefined
              }
              dot={held}
              onClick={() => useDesign.setState({ selection: [f.id] })}
            />
          );
        })}
      </Group>
      {page.choice && (
        <button type="button" className={styles.more} onClick={() => openPage(page.id, true)}>
          {narrow ? <Icon name="scale" size={14} /> : tx("Show the options it was chosen from")}
        </button>
      )}
      <span className={styles.grow} />
      <p className={styles.rule}>
        <b>{tx("One hand per frame.")}</b> {tx("Whoever draws a frame holds it. Everyone else comments on it.")}
      </p>
    </List>
  );
}

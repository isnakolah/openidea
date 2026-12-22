/** The Design tab: the design book, its canvas and its history. Only designs, whatever is built. */
import { useEffect, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { DesignBook } from "@/platform/ipc";
import { toolWindowService } from "@/workbench/contributions";
import {
  Button,
  EmptyState,
  FILES_DRAG,
  Icon,
  IconButton,
  registerDropTarget,
  SearchField,
  SegmentedControl,
  Spinner,
} from "@/ui";
import { clock } from "../shared/format";
import { Avatar } from "../shared/ui";
import { useFactory } from "../store";
import { addFiles, addPaths, isDesignFile } from "./addFiles";
import { BookView, EmptyBook } from "./BookView";
import { BookCanvas, ChoiceCanvas, COMPARE_MODES, PageCanvas } from "./CanvasView";
import { COMMENTS_WINDOW } from "./CommentsPanel";
import { HistoryView } from "./HistoryView";
import { commentsOn, entriesOf, isOpen, stepComment, WHOLE_BOOK } from "./model";
import { BookList, CanvasList, NarrowButton } from "./SideList";
import { loadBook, openComment, pageOf, showsOptions, useDesign, wantBook, type DesignView } from "./state";
import { Versions } from "./Versions";
import styles from "./Design.module.css";

const VIEWS: readonly { value: DesignView; label: string }[] = [
  { value: "book", label: "Book" },
  { value: "canvas", label: "Canvas" },
  { value: "history", label: "History" },
];

export function DesignEditor() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const book = useDesign((s) => s.book);
  const error = useDesign((s) => s.error);
  const root = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  useEffect(wantBook, []);
  useEffect(
    () =>
      registerDropTarget(root.current!, {
        accepts: (type, data) => type === FILES_DRAG && data.payload.split("\n").some(isDesignFile),
        over: () => setDropping(true),
        leave: () => setDropping(false),
        drop: (data) => {
          setDropping(false);
          void addPaths(data.payload.split("\n"));
        },
      }),
    [],
  );
  return (
    <div ref={root} className={styles.design} data-dropping={dropping || undefined}>
      {factory === null ? (
        <EmptyState
          title={tx("This project has no factory")}
          actions={<Button onClick={() => void executeAction("factory.setup.enable")}>Set Up a Factory…</Button>}
        >
          {tx("With one, every design the project has is kept here and built on.")}
        </EmptyState>
      ) : book ? (
        <>
          <Bar book={book} query={query} onQuery={setQuery} />
          <Body book={book} query={query ?? ""} />
        </>
      ) : error ? (
        <EmptyState
          title={tx("The design book could not be read")}
          actions={<Button onClick={() => void loadBook()}>Try Again</Button>}
        >
          {error}
        </EmptyState>
      ) : (
        <span className={styles.loading}>
          <Spinner />
        </span>
      )}
    </div>
  );
}

const isEmpty = (book: DesignBook) => !book.entries.length && !book.pages.length;

function Bar({
  book,
  query,
  onQuery,
}: {
  book: DesignBook;
  query: string | null;
  onQuery: (q: string | null) => void;
}) {
  const tx = useTx();
  const view = useDesign((s) => s.view);
  return (
    <div className={styles.bar} role="toolbar" aria-label={tx("Design book")}>
      {!isEmpty(book) && view !== "history" && <NarrowButton />}
      <Icon name="toolwindow-documentation" size={14} />
      <b className={styles.barTitle}>{tx("Design book")}</b>
      <SegmentedControl
        aria-label="View"
        value={view}
        options={VIEWS}
        onChange={(view) => useDesign.setState({ view, compare: null })}
      />
      <span className={styles.grow} />
      {view === "book" && !isEmpty(book) ? (
        <BookTools book={book} query={query} onQuery={onQuery} />
      ) : view === "canvas" ? (
        <CanvasFacts book={book} />
      ) : null}
    </div>
  );
}

function BookTools({
  book,
  query,
  onQuery,
}: {
  book: DesignBook;
  query: string | null;
  onQuery: (q: string | null) => void;
}) {
  const tx = useTx();
  const count = entriesOf(book).length;
  return (
    <>
      {query === null ? (
        <IconButton icon="search" title="Find in the Book" onClick={() => onQuery("")} />
      ) : (
        <SearchField
          autoFocus
          className={styles.search}
          value={query}
          placeholder={tx("Find in the book")}
          aria-label="Find in the book"
          onChange={onQuery}
          onKeyDown={(e) => e.key === "Escape" && onQuery(null)}
          onBlur={() => query || onQuery(null)}
        />
      )}
      <IconButton icon="plus" title="Add Designs…" onClick={() => void addFiles()} />
      <span className={styles.fact}>{count === 1 ? tx("1 entry") : tx`${count} entries`}</span>
    </>
  );
}

function CanvasFacts({ book }: { book: DesignBook }) {
  const tx = useTx();
  const page = useDesign(pageOf);
  const options = useDesign(showsOptions);
  const mode = useDesign((s) => s.compareMode);
  const commentsShown = useDesign((s) => s.commentsShown);
  const task = book.pages.find((p) => p.id === page)?.task ?? null;
  const open = commentsOn(book, page).filter(isOpen);
  const asked = open.filter((c) => c.messages[0]?.author !== "You").length;
  const here = [...new Set(book.present.filter((p) => p.page === page && p.member !== "You").map((p) => p.member))];
  const drawing = (name: string) =>
    book.frames.some((f) => f.page === page && f.holder === name) || page === WHOLE_BOOK || options;
  const people = (
    <span className={styles.people} aria-label={tx("On the canvas now")} role="group">
      {here.map((name) => (
        <Avatar key={name} name={name} size="small" active={drawing(name)} />
      ))}
      <Avatar name="You" size="small" />
    </span>
  );
  if (options)
    return (
      <>
        <SegmentedControl
          aria-label="How to compare"
          value={mode}
          options={COMPARE_MODES}
          onChange={(compareMode) => useDesign.setState({ compareMode })}
        />
        {people}
      </>
    );
  return (
    <>
      {people}
      {!commentsShown && open.length > 0 && (
        <button
          type="button"
          className={styles.fact}
          onClick={() => {
            const next = stepComment(open, useDesign.getState().comment, 1);
            if (next) openComment(next.id);
          }}
        >
          <Icon name="review-comment" size={14} />
          {page === WHOLE_BOOK && asked === open.length
            ? asked === 1
              ? tx("1 question")
              : tx`${asked} questions`
            : open.length === 1
              ? tx("1 comment")
              : tx`${open.length} comments`}
        </button>
      )}
      {page === WHOLE_BOOK ? (
        <Button size="small" variant="ghost" icon="plus" onClick={() => void addFiles()}>
          Add designs
        </Button>
      ) : (
        <>
          <IconButton
            icon="toolwindow-comments"
            title="Design Comments"
            pressed={commentsShown}
            onClick={() => toolWindowService().toggle(COMMENTS_WINDOW)}
          />
          {book.savedMs !== null && (
            <span className={styles.fact}>
              <Icon name="check" size={14} />
              {tx`Saved ${clock(book.savedMs)}`}
            </span>
          )}
          {task !== null && (
            <Button size="small" variant="ghost" onClick={() => void executeAction("factory.board.open")}>
              Back to Work
            </Button>
          )}
        </>
      )}
    </>
  );
}

function Body({ book, query }: { book: DesignBook; query: string }) {
  const view = useDesign((s) => s.view);
  const compare = useDesign((s) => s.compare);
  const pageId = useDesign(pageOf);
  const options = useDesign(showsOptions);
  const reader = useFactory(
    (s) => s.factory?.members.find((m) => m.role === "designer" && m.state === "working")?.label ?? null,
  );
  const compared = compare && book.entries.find((e) => e.id === compare.entry);
  const page = book.pages.find((p) => p.id === pageId);
  if (isEmpty(book) && view === "book") return <EmptyBook reading={book.savedMs === null ? reader : null} />;
  return (
    <div className={styles.body}>
      {view === "book" ? (
        <BookList book={book} />
      ) : view === "canvas" && !isEmpty(book) ? (
        <CanvasList book={book} />
      ) : null}
      <div className={styles.main}>
        {view === "book" ? (
          <BookView book={book} query={query} />
        ) : view === "history" ? (
          <HistoryView book={book} />
        ) : page?.choice && options ? (
          <ChoiceCanvas key={page.id} book={book} page={page} choice={page.choice} />
        ) : page ? (
          <PageCanvas book={book} page={page} />
        ) : (
          <BookCanvas book={book} />
        )}
        {compared && <Versions key={compared.id} book={book} entry={compared} version={compare.version} />}
      </div>
    </div>
  );
}

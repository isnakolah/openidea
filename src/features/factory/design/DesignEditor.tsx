/** The Design tab: the design book, its canvas and its history. Only designs, whatever is built. */
import { useEffect, useMemo, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { AgentsBar, useInAgentsTab } from "@/workbench/AgentsBar";
import type { DesignBook, DesignPage, DesignShelf } from "@/platform/ipc";
import { isLinkedCheckout, projectIdentity, useProject } from "@/platform/project";
import {
  Button,
  EmptyState,
  FILES_DRAG,
  Icon,
  IconButton,
  MotionGroup,
  registerDropTarget,
  SearchField,
  SegmentedControl,
  Select,
  Spinner,
  tooltipAttrs,
} from "@/ui";
import { makeTitle, useProjectName } from "../setup/page/names";
import { worded } from "../shared/hostWords";
import { useFactory } from "../store";
import { addFiles, addPaths, isDesignFile } from "./addFiles";
import { BookView, EmptyBook } from "./BookView";
import { CaptureLine, CaptureTools, EmptyBuilt } from "./CaptureBar";
import { featuresOn, type Feature } from "./features";
import { BookCanvas, ChoiceCanvas, COMPARE_MODES, PageCanvas } from "./CanvasView";
import { toggleComments } from "./kind";
import { HistoryView } from "./HistoryView";
import { commentsOn, entriesOf, isOpen, pagesOn, stateOf, stepComment, WHOLE_BOOK } from "./model";
import { Overview } from "./Overview";
import { Making, Notices, PageHead, StoryLine } from "./PageHead";
import { openBookFile } from "./Picture";
import { BookList, CanvasList, NarrowButton } from "./SideList";
import {
  frameNow,
  loadBook,
  openComment,
  pageOf,
  shelfOf,
  shownFeature,
  showShelf,
  showsOptions,
  toggleChanges,
  useDesign,
  wantBook,
  type DesignView,
} from "./state";
import { Comparison } from "./Versions";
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
  const isRead = useDesign((s) => s.stamp !== null);
  const root = useRef<HTMLDivElement>(null);
  const project = useProjectName();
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
      {book ? (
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
      ) : factory === null && isRead ? (
        <EmptyState
          title={tx("This project has no factory")}
          actions={
            <Button onClick={() => void executeAction("factory.setup.enable")}>
              {project ? makeTitle(project) : tx("Make This Project a Factory")}
            </Button>
          }
        >
          {tx("With one, every design the project has is kept here and built on.")}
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
  const shelf = useDesign(shelfOf);
  const inTab = useInAgentsTab();
  return (
    <AgentsBar>
      <div className={clsx(styles.bar, inTab && styles.inTab)} role="toolbar" aria-label={tx("Design book")}>
        {!isEmpty(book) && view !== "history" && <NarrowButton />}
        <SegmentedControl
          aria-label="View"
          value={view}
          options={VIEWS}
          onChange={(view) => useDesign.setState({ view, compare: null })}
        />
        {view === "canvas" && !isEmpty(book) && <ShelfSwitch book={book} />}
        {view === "canvas" && shelf === "built" && <CaptureTools book={book} />}
        <span className={styles.grow} />
        <MainCheckout />
        {view === "book" && !isEmpty(book) ? (
          <BookTools book={book} query={query} onQuery={onQuery} />
        ) : view === "canvas" ? (
          <CanvasFacts book={book} />
        ) : null}
      </div>
    </AgentsBar>
  );
}

const SHELVES: readonly { value: DesignShelf; label: string }[] = [
  { value: "built", label: "Built" },
  { value: "next", label: "Coming Next" },
];

/** Built or Coming Next, with how many pages each has; in a narrow bar a list to pick from. */
function ShelfSwitch({ book }: { book: DesignBook }) {
  const tx = useTx();
  const shelf = useDesign(shelfOf);
  return (
    <>
      <span className={styles.asSegments}>
        <SegmentedControl
          aria-label="Built or Coming Next"
          value={shelf}
          options={[
            { value: "built", label: tx`Built · ${pagesOn(book, "built").length}` },
            { value: "next", label: tx`Coming Next · ${pagesOn(book, "next").length}` },
          ]}
          onChange={showShelf}
        />
      </span>
      <span className={styles.asSelect}>
        <Select
          variant="chip"
          aria-label={tx("Built or Coming Next")}
          value={shelf}
          options={SHELVES.map(({ value, label }) => ({ value, label: tx(label) }))}
          onChange={showShelf}
        />
      </span>
    </>
  );
}

/** The designs are the project's, whichever of its worktrees this window shows. */
function MainCheckout() {
  const tx = useTx();
  const main = useProject((s) => (isLinkedCheckout(s.project) ? projectIdentity(s.project) : null));
  if (main === null) return null;
  return (
    <span className={styles.checkout} {...tooltipAttrs(main.split(/[\\/]/).findLast(Boolean), undefined, true)}>
      {tx("Design of the main checkout")}
    </span>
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
  const changes = useDesign((s) => s.compare?.of === "built");
  const frame = useDesign((s) => {
    const on = frameNow(s);
    return on && (s.compare?.of === "built" || stateOf(on, s.states[on.id])?.from) ? on : undefined;
  });
  const open = commentsOn(book, page).filter(isOpen);
  const asked = open.filter((c) => c.messages[0]?.by !== "You").length;
  const what = frame && (
    <IconButton icon="diff" title="What Changed" pressed={changes} onClick={() => toggleChanges(frame)} />
  );
  if (options)
    return (
      <>
        {what}
        <SegmentedControl
          aria-label="How to compare"
          value={mode}
          options={COMPARE_MODES}
          onChange={(compareMode) => useDesign.setState({ compareMode })}
        />
      </>
    );
  return (
    <>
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
          Add Designs
        </Button>
      ) : (
        <>
          {what}
          <IconButton
            icon="toolwindow-comments"
            title="Design Comments"
            pressed={commentsShown}
            onClick={toggleComments}
          />
        </>
      )}
    </>
  );
}

function Body({ book, query }: { book: DesignBook; query: string }) {
  const view = useDesign((s) => s.view);
  const compare = useDesign((s) => s.compare);
  const pageId = useDesign(pageOf);
  const reader = useFactory(
    (s) => s.factory?.members.find((m) => m.role === "designer" && m.state === "working")?.label ?? null,
  );
  const page = book.pages.find((p) => p.id === pageId);
  const featureId = useDesign((s) => shownFeature(s)?.id ?? null);
  const feature = useMemo(() => featuresOn(book).find((f) => f.id === featureId), [book, featureId]);
  const next = useDesign(shelfOf) === "next";
  const picked = useDesign((s) => s.picked !== null);
  const hasNext = pagesOn(book, "next").length > 0;
  const whole = pageId === WHOLE_BOOK;
  if (isEmpty(book) && view === "book") return <EmptyBook reading={book.history.length ? null : reader} />;
  return (
    <MotionGroup when={view} page={view} className={styles.body}>
      {view === "book" ? (
        <BookList book={book} />
      ) : view === "canvas" && !isEmpty(book) ? (
        <CanvasList book={book} feature={feature} />
      ) : null}
      <div className={styles.stage}>
        {view === "book" ? (
          <BookView book={book} query={query} />
        ) : view === "history" ? (
          <HistoryView book={book} />
        ) : (
          <div className={styles.canvasColumn}>
            {next && hasNext && !whole && (page === undefined || page.problem === null || picked) && (
              <PageHead book={book} page={page} feature={feature} />
            )}
            {feature?.group && <StoryLine key={feature.id} feature={feature} />}
            <CaptureLine book={book} />
            <Notices book={book} page={page} />
            <OnCanvas book={book} page={page} feature={feature} whole={whole} />
            <Making book={book} />
          </div>
        )}
        {compare && view !== "history" && (
          <Comparison key={`${compare.of}:${compare.id}`} book={book} compare={compare} />
        )}
      </div>
    </MotionGroup>
  );
}

function OnCanvas({
  book,
  page,
  feature,
  whole,
}: {
  book: DesignBook;
  page: DesignPage | undefined;
  feature: Feature | undefined;
  whole: boolean;
}) {
  const tx = useTx();
  const next = useDesign(shelfOf) === "next";
  const options = useDesign(showsOptions);
  if (whole) return <BookCanvas book={book} />;
  if (!page)
    return next && pagesOn(book, "next").length > 0 ? (
      <Overview key={feature?.id ?? "shelf"} book={book} feature={feature} />
    ) : (
      <EmptyShelf book={book} />
    );
  if (page.problem !== null) {
    const path =
      book.trouble.find((t) => t.page === page.id)?.path ?? `.openidea/design/${page.shelf}/${page.id}/page.json`;
    return (
      <EmptyState
        title={tx("This page can't be read. Nothing on it was changed.")}
        actions={<Button onClick={() => openBookFile(path)}>Open File</Button>}
      >
        {worded(page.problem)}
      </EmptyState>
    );
  }
  return page.choice && options ? (
    <ChoiceCanvas key={page.id} book={book} page={page} choice={page.choice} />
  ) : (
    <PageCanvas book={book} page={page} />
  );
}

/** The other shelf has pages, this one has none yet. */
function EmptyShelf({ book }: { book: DesignBook }) {
  const tx = useTx();
  return useDesign(shelfOf) === "built" ? (
    <EmptyBuilt book={book} />
  ) : (
    <EmptyState
      title={tx("Nothing is coming next")}
      actions={
        <>
          <Button onClick={() => void addFiles()}>Add Designs…</Button>
          <Button variant="ghost" onClick={() => showShelf("built")}>
            Show Built
          </Button>
        </>
      }
    >
      {tx("A design you ask an agent for comes here.")}
    </EmptyState>
  );
}

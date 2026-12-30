/** The Design tab: the canvas with every design, the values of the book, and its history. */
import { useEffect, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { AgentsBar, useInAgentsTab } from "@/workbench/AgentsBar";
import type { DesignBook } from "@/platform/ipc";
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
  Spinner,
  tooltipAttrs,
} from "@/ui";
import { makeTitle, useProjectName } from "../setup/page/names";
import { useFactory } from "../store";
import { addFiles, addPaths, isDesignFile } from "./addFiles";
import { BookView, EmptyBook } from "./BookView";
import { DesignCanvas } from "./Canvas";
import { LARGE_CANVAS } from "./canvasApi";
import { useCanvas } from "./canvasStore";
import { CaptureLine, CaptureTools } from "./CaptureBar";
import { toggleComments } from "./kind";
import { HistoryView } from "./HistoryView";
import { entriesOf, isOpen, pagesOn, stepComment } from "./model";
import { Making, Notices, STEPS } from "./OverCanvas";
import { placementOf } from "./placement";
import { BookList, CanvasList, NarrowButton } from "./SideList";
import { pressStep, severalStep } from "./standing";
import { loadBook, openComment, useDesign, wantBook, type DesignView } from "./state";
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
const hasDesigns = (book: DesignBook) => placementOf(book).bands.length > 0;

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
  const picked = useDesign((s) => s.picked);
  // Approve is off while something is being approved.
  useDesign((s) => s.approving);
  const isFilling = useDesign((s) => s.filling || s.asking);
  const isAtBuilt = useCanvas((s) => s.top?.band.startsWith("built:") ?? false);
  const captures = isAtBuilt || isFilling || !pagesOn(book, "built").length;
  const several = view === "canvas" && picked ? severalStep(picked) : null;
  const inTab = useInAgentsTab();
  return (
    <AgentsBar>
      <div className={clsx(styles.bar, inTab && styles.inTab)} role="toolbar" aria-label={tx("Design book")}>
        {(view === "book" ? !isEmpty(book) : view === "canvas" && hasDesigns(book)) && <NarrowButton />}
        <SegmentedControl
          aria-label="View"
          value={view}
          options={VIEWS}
          onChange={(view) => useDesign.setState({ view, compare: null })}
        />
        {view === "canvas" && captures && <CaptureTools book={book} />}
        <span className={styles.grow} />
        {several && (
          <span {...{ [STEPS]: "" }}>
            <Button
              size="small"
              variant="primary"
              aria-disabled={several.why !== undefined || undefined}
              aria-description={several.why ?? several.tip}
              onClick={(e) => pressStep(several, e.currentTarget)}
              {...tooltipAttrs(several.why, undefined, true)}
            >
              <span>{several.alone ?? several.label}</span>
            </Button>
          </span>
        )}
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

/** The open comments of all designs, one after the other, and the list of them. */
function CanvasFacts({ book }: { book: DesignBook }) {
  const tx = useTx();
  const commentsShown = useDesign((s) => s.commentsShown);
  const open = book.comments.filter(isOpen);
  const asked = open.filter((c) => c.messages[0]?.by !== "You").length;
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
          {asked === open.length
            ? asked === 1
              ? tx("1 question")
              : tx`${asked} questions`
            : open.length === 1
              ? tx("1 comment")
              : tx`${open.length} comments`}
        </button>
      )}
      <IconButton icon="toolwindow-comments" title="Design Comments" pressed={commentsShown} onClick={toggleComments} />
    </>
  );
}

function Body({ book, query }: { book: DesignBook; query: string }) {
  const tx = useTx();
  const view = useDesign((s) => s.view);
  const compare = useDesign((s) => s.compare);
  const reader = useFactory(
    (s) => s.factory?.members.find((m) => m.role === "designer" && m.state === "working")?.label ?? null,
  );
  if (isEmpty(book) && view === "book") return <EmptyBook reading={book.history.length ? null : reader} />;
  return (
    <MotionGroup when={view} page={view} className={styles.body}>
      {view === "book" ? (
        <BookList book={book} />
      ) : view === "canvas" && hasDesigns(book) ? (
        <CanvasList book={book} />
      ) : null}
      <div className={styles.stage}>
        {view === "book" ? (
          <BookView book={book} query={query} />
        ) : view === "history" ? (
          <HistoryView book={book} />
        ) : (
          <div className={styles.canvasColumn}>
            <CaptureLine book={book} />
            <Notices book={book} />
            {hasDesigns(book) ? (
              <DesignCanvas id={LARGE_CANVAS} book={book} label={tx("Design canvas, the whole book")} />
            ) : (
              <NoDesigns canFind={book.builtBy === "browser"} />
            )}
            <Making book={book} />
          </div>
        )}
        {compare && view === "book" && <Comparison key={`${compare.of}:${compare.id}`} book={book} compare={compare} />}
      </div>
    </MotionGroup>
  );
}

function NoDesigns({ canFind }: { canFind: boolean }) {
  const tx = useTx();
  return (
    <EmptyState
      title={tx("No designs yet")}
      actions={
        <>
          <Button onClick={() => void addFiles()}>Add Designs…</Button>
          {canFind && (
            <Button variant="ghost" onClick={() => void executeAction("factory.design.findScreens")}>
              Find Screens
            </Button>
          )}
        </>
      }
    >
      {tx("Ask an agent for a design, or bring your own. Every page finds its place here.")}
    </EmptyState>
  );
}

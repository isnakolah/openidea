/** The frames of the canvas: what is drawn in them, and what lies on them at the size of the window. */
import { memo, useCallback, useState, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry, DesignFrame, Proof } from "@/platform/ipc";
import { Button, EmptyState, Icon, IconButton, Spinner, tooltipAttrs } from "@/ui";
import { worded } from "../shared/hostWords";
import { mediaSource, useProof } from "../task/proof";
import { useFactory } from "../store";
import type { FrameMark } from "./canvasApi";
import { useKeptPicture, type WantedPicture } from "./keptPictures";
import { atSpot, isHeldByOther, sizeOf } from "./model";
import { DocumentPicture, EntryPicture, fileOf, FramePicture, openBookFile } from "./Picture";
import type { PlacedFrame } from "./place";
import { standingIn } from "./standing";
import { builtFacts } from "./asBuilt";
import styles from "./Canvas.module.css";

/** Narrower than this on screen a frame has no room for a mark, a pin or a letter. */
export const MARK_ROOM = 36;
const NAME_ROOM = 44;
/** Narrower than this what is wrong with a drawing is only an icon. */
const WORDS_ROOM = 200;

/** What a placed frame is, in the book. */
interface FrameFacts {
  drawn: DesignFrame | undefined;
  entry: DesignEntry | undefined;
  digest: string | null;
  /** Why it can't be drawn. */
  problem: string | null;
  /** The design's name with that of the state. */
  title: string;
  /** Under the frame. */
  caption: string;
  /** The person hears it and sees it in the tooltip. */
  standing: string | null;
  held: boolean;
}

type Tx = ReturnType<typeof useTx>;
/** A placed frame is of one book, so what it is does not change; a zoom asks for all in view each time. */
const known = new WeakMap<PlacedFrame, { tx: Tx; facts: FrameFacts }>();

export function factsOf(book: DesignBook, placed: PlacedFrame, tx: Tx): FrameFacts {
  let found = known.get(placed);
  if (found?.tx !== tx) known.set(placed, (found = { tx, facts: readFacts(book, placed, tx) }));
  return found.facts;
}

function readFacts(book: DesignBook, placed: PlacedFrame, tx: Tx): FrameFacts {
  const found = placed.frame === null ? undefined : atSpot(book, placed.spot);
  const drawn = found?.frame;
  const state = drawn?.states.find((s) => s.id === placed.state);
  const entry = book.entries.find((e) => e.id === placed.entry);
  const page = book.pages.find((p) => p.id === (placed.frame ?? placed.spot).split("/")[0]);
  const alone = book.frames.filter((f) => f.page === page?.id && f.option === null).length < 2;
  const name = entry?.name ?? (page?.shelf === "next" && alone ? page.title : (drawn?.title ?? page?.title ?? ""));
  const digest = placed.built?.digest ?? (entry && !drawn ? null : (state?.digest ?? null));
  const option = page?.choice?.options.find((o) => o.letter === placed.option);
  const under = option ? option.title : (state?.title ?? "");
  const said =
    placed.role === "asBuilt" ? tx("As built") : placed.shelf === "built" ? tx("Built") : option ? option.letter : null;
  const chosen = placed.chosen === null ? null : placed.chosen ? tx("Chosen") : tx("Not chosen");
  return {
    drawn,
    entry,
    digest,
    problem: placed.built ? null : (page?.problem ?? state?.problem ?? null),
    title: [name, said, under].filter(Boolean).join(", "),
    caption: [under, chosen, placed.role === "asBuilt" ? null : drawn?.caption].filter(Boolean).join(" · "),
    standing: page?.shelf === "next" ? standingIn(book, page).text : null,
    held: placed.role !== "asBuilt" && !!drawn && isHeldByOther(drawn),
  };
}

/** The picture to be kept of a frame; `null` where there is no document. */
export function pictureOf(book: DesignBook, placed: PlacedFrame): WantedPicture | null {
  if (placed.built)
    return placed.built.type === "document"
      ? { of: { type: "document", digest: placed.built.digest }, digest: placed.built.digest, size: placed }
      : null;
  const found = placed.frame === null ? undefined : atSpot(book, placed.spot);
  const digest = found?.state?.digest;
  return found && digest != null
    ? { of: { type: "state", spot: placed.spot }, digest, size: sizeOf(found.frame, found.state) }
    : null;
}

// ---------------------------------------------------------------------------
// In the scaled layer

interface DrawingProps {
  book: DesignBook;
  placed: PlacedFrame;
  live: boolean;
  /** It has the pointer and the keyboard. */
  tried: boolean;
  faded: boolean;
  /** Shown instead of the drawing. */
  inPlace: ReactNode;
}

const Drawing = memo(function Drawing({ book, placed, live, tried, faded, inPlace }: DrawingProps) {
  const { x, y, width, height } = placed;
  return (
    <div
      className={styles.drawing}
      data-drawing={placed.key}
      style={{ left: x, top: y, width, height, opacity: faded ? 0.25 : placed.chosen === false ? 0.5 : undefined }}
    >
      {inPlace ?? <FrameBody book={book} placed={placed} live={live || tried} tried={tried} />}
    </div>
  );
});

/** A sheet, over it the kept picture, and over both the live drawing once it is painted. */
function FrameBody({ book, placed, live, tried }: Pick<DrawingProps, "book" | "placed" | "live" | "tried">) {
  const tx = useTx();
  const { drawn, entry, digest, problem, title } = factsOf(book, placed, tx);
  const kept = useKeptPicture(placed.built?.type === "picture" ? null : digest, placed);
  const [painted, setPainted] = useState(false);
  const paint = useCallback(() => setPainted(true), []);
  if (!live && painted) setPainted(false);
  if (placed.built?.type === "picture") return <Shot digest={placed.built.digest} title={title} />;
  if (entry && !drawn)
    return (
      <span className={styles.paper}>
        <EntryPicture entry={entry} box={{ width: placed.width, height: placed.height }} />
      </span>
    );
  return (
    <span className={styles.layers}>
      {!(live && painted) &&
        (kept ? (
          <img className={styles.kept} src={kept} alt="" draggable={false} />
        ) : (
          <span className={styles.sheet} data-sheet="" />
        ))}
      {live && digest !== null && problem === null && (
        <span className={clsx(styles.paper, !painted && styles.unpainted)}>
          {placed.built ? (
            <DocumentPicture digest={digest} size={placed} title={title} onPainted={paint} />
          ) : (
            <FramePicture
              frame={drawn!}
              state={placed.state}
              title={title}
              live={tried}
              tabIndex={tried ? 0 : -1}
              onPainted={paint}
            />
          )}
        </span>
      )}
    </span>
  );
}

/** The Tester's picture, where the screen itself was not captured. */
function Shot({ digest, title }: { digest: string; title: string }) {
  const tx = useTx();
  const proof: Proof = {
    digest,
    kind: "screenshot",
    title,
    detail: null,
    momentMs: null,
    bytes: 0,
    available: true,
  };
  const loaded = useProof(proof);
  const media = loaded.state === "ready" ? mediaSource(loaded.data) : null;
  if (media?.type === "image") return <img className={styles.kept} src={media.src} alt={title} draggable={false} />;
  return (
    <span className={styles.sheet} data-sheet="">
      {loaded.state === "loading" ? null : tx("This picture is not kept on this host.")}
    </span>
  );
}

const NO_KEYS: ReadonlySet<string> = new Set();

export const Drawings = memo(function Drawings({
  book,
  frames,
  live = NO_KEYS,
  tried,
  faded,
  inPlace,
}: {
  book: DesignBook;
  frames: readonly PlacedFrame[];
  live?: ReadonlySet<string>;
  tried: string | null;
  faded: ReadonlySet<string> | null;
  inPlace: { frame: string; content: ReactNode } | null;
}) {
  return frames.map((f) => (
    <Drawing
      key={f.key}
      book={book}
      placed={f}
      live={live.has(f.key)}
      tried={tried === f.key}
      faded={faded?.has(f.design) ?? false}
      inPlace={inPlace?.frame === f.key ? inPlace.content : null}
    />
  ));
});

// ---------------------------------------------------------------------------
// At the size of the window

interface FrameHitsProps {
  book: DesignBook;
  frames: readonly PlacedFrame[];
  zoom: number;
  selection: readonly string[];
  /** The one the Tab key stops at. */
  cursor: string | null;
  tried: string | null;
  /** Outlined without being chosen: an agent is there. */
  watched: ReadonlySet<string>;
  faded: ReadonlySet<string> | null;
  marks: ReadonlyMap<string, ReadonlyMap<string, FrameMark>>;
  /** Without captions: the names stand beside the sheet. */
  bare: boolean;
  /** The frame with other words under it. */
  uncaptioned: string | null;
  onOpen: (key: string) => void;
  onGo: (key: string) => void;
}

/** What the keyboard and a screen reader have of each frame, with its marks and its caption. The pointer goes through the canvas. */
export const FrameHits = memo(function FrameHits({ book, frames, ...rest }: FrameHitsProps) {
  return frames.map((f) => <FrameHit key={f.key} book={book} placed={f} {...rest} />);
});

function FrameHit({
  book,
  placed,
  zoom,
  selection,
  cursor,
  tried,
  watched,
  faded,
  marks,
  bare,
  uncaptioned,
  onOpen,
  onGo,
}: Omit<FrameHitsProps, "frames"> & { placed: PlacedFrame }) {
  const tx = useTx();
  const { key } = placed;
  const facts = factsOf(book, placed, tx);
  const { title, problem, digest, held } = facts;
  // The task can go on while the book stays the same.
  const built = useFactory((s) => builtFacts(book, placed, s.factory)?.text ?? null);
  const caption = built ?? facts.caption;
  const standing = built ?? facts.standing;
  const [left, top] = [placed.x * zoom, placed.y * zoom];
  const [width, height] = [placed.width * zoom, placed.height * zoom];
  const on = selection.includes(key);
  const roomy = width >= MARK_ROOM && height >= MARK_ROOM / 2;
  const own = [...marks].flatMap(([source, some]) => {
    const mark = some.get(key);
    return mark ? [{ source, mark }] : [];
  });
  const coming = placed.coming === null ? undefined : book.pages.find((p) => p.id === placed.coming!.split("/")[0]);
  const being = held ? tx("Being drawn") : null;
  return (
    <div style={faded?.has(placed.design) ? { opacity: 0.4 } : undefined}>
      {(on || watched.has(key)) && (
        <span
          className={clsx(styles.outline, !on && styles.watched)}
          data-outline={key}
          style={{ left: left - 5, top: top - 5, width: width + 10, height: height + 10 }}
        />
      )}
      {tried !== key && (
        <button
          type="button"
          className={styles.picture}
          data-frame={key}
          style={{ left, top, width, height }}
          tabIndex={cursor === key ? 0 : -1}
          aria-pressed={on}
          aria-label={title}
          aria-description={[being, standing].filter(Boolean).join(", ") || undefined}
          onClick={(e) => e.detail === 0 && onOpen(key)}
          {...tooltipAttrs([title, being ?? standing].filter(Boolean).join("\n"), undefined, true)}
        />
      )}
      {(problem !== null || (digest === null && !facts.entry)) && (
        <span className={styles.wrong} style={{ left, top, width, height }}>
          <Wrong placed={placed} facts={facts} book={book} room={width >= WORDS_ROOM && height >= WORDS_ROOM / 2} />
        </span>
      )}
      {roomy && placed.option !== null && (
        <span className={styles.marks} style={{ left: left + 4, top: top + 4 }}>
          <span className={clsx(styles.letter, placed.chosen && styles.letterOn)}>{placed.option}</span>
        </span>
      )}
      {roomy && (own.length > 0 || coming || (held && bare)) && (
        <span className={styles.marks} style={{ left: left + width - 4, top: top + 4, translate: "-100%" }}>
          {held && bare && <Spinner size={12} />}
          {coming && (
            <IconButton
              size="small"
              icon="arrow-right"
              className={styles.badge}
              tabIndex={-1}
              data-canvas-ui=""
              aria-label={tx`${coming.title} is coming. Go there`}
              onClick={() => onGo(placed.coming!)}
              {...tooltipAttrs(tx`${coming.title} is coming. Go there`, undefined, true)}
            />
          )}
          {own.map(({ source, mark }) => (
            <Mark key={source} mark={mark} />
          ))}
        </span>
      )}
      {!bare && uncaptioned !== key && width >= NAME_ROOM && (caption || held) && (
        <p
          className={styles.caption}
          style={{ left, top: top + height + 3, maxWidth: width }}
          {...tooltipAttrs(caption, undefined, true)}
        >
          {held && (
            <>
              <Spinner size={12} /> {being}
              {caption && " · "}
            </>
          )}
          {caption}
        </p>
      )}
    </div>
  );
}

function Mark({ mark: { look, tip, run } }: { mark: FrameMark }) {
  const inside = look === "dot" ? <i className={styles.fresh} /> : <Icon name={look} size={12} />;
  return run ? (
    <button
      type="button"
      className={styles.badge}
      tabIndex={-1}
      data-canvas-ui=""
      aria-label={tip}
      onClick={run}
      {...tooltipAttrs(tip, undefined, true)}
    >
      {inside}
    </button>
  ) : (
    <span
      className={look === "dot" ? undefined : styles.badge}
      role="img"
      aria-label={tip}
      {...tooltipAttrs(tip, undefined, true)}
    >
      {inside}
    </span>
  );
}

/** In the frame's own place: why nothing is drawn there. */
function Wrong({
  book,
  placed,
  facts: { drawn, problem },
  room,
}: {
  book: DesignBook;
  placed: PlacedFrame;
  facts: FrameFacts;
  room: boolean;
}) {
  const tx = useTx();
  const page = book.pages.find((p) => p.id === (placed.frame ?? placed.spot).split("/")[0]);
  const title =
    problem === null
      ? tx("Not drawn yet")
      : page?.problem != null
        ? tx("This page can't be read. Nothing on it was changed.")
        : tx("This drawing can't be shown");
  if (!room)
    return problem === null ? null : (
      <span className={styles.why} {...tooltipAttrs(`${title}\n${worded(problem)}`, undefined, true)}>
        <Icon name="warning" size={14} label={title} />
      </span>
    );
  const path =
    problem === null
      ? null
      : drawn && page?.problem == null
        ? fileOf(drawn, placed.state ?? undefined, true)
        : (book.trouble.find((t) => t.page === page?.id)?.path ??
          `.openidea/design/${page?.shelf ?? "next"}/${page?.id ?? ""}/page.json`);
  return (
    <EmptyState
      title={title}
      actions={
        path !== null && (
          <span data-canvas-ui="">
            <Button size="small" tabIndex={-1} onClick={() => openBookFile(path)}>
              Open File
            </Button>
          </span>
        )
      }
    >
      {problem !== null && worded(problem)}
    </EmptyState>
  );
}

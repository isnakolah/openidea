/** A design beside what it was: an earlier drawing of it, or the built screen it was copied from. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignVersion } from "@/platform/ipc";
import { Button, EmptyState, IconButton, SegmentedControl, Slider, Spinner } from "@/ui";
import { factoryClient } from "../client";
import { when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { voiceOf } from "../shared/ui";
import { Differences } from "./Differences";
import { atSpot, earlierVersions, isEditable, sizeOf, spotOf, versionAt, versionsOf } from "./model";
import { EarlierPicture, EntryPicture, FramePicture } from "./Picture";
import { draw, useDesign, type Compare } from "./state";
import type { Size } from "./viewport";
import styles from "./Versions.module.css";

const GAP = 32;
const CAPTION = 28;

/** The scale at which two pictures of `natural` size fit into `room`, never enlarged. */
export const pairScale = (natural: Size, room: Size, beside: boolean) =>
  Math.max(
    0.05,
    Math.min(
      1,
      (room.width - (beside ? GAP : 0)) / (beside ? 2 : 1) / natural.width,
      (room.height - CAPTION) / natural.height,
    ),
  );

const close = () => useDesign.setState({ compare: null });

/** What is compared, over the canvas or the book; nothing when it is gone from the book. */
export function Comparison({ book, compare }: { book: DesignBook; compare: Compare }) {
  if (compare.of === "built") return <Changes book={book} spot={compare.id} />;
  return compare.of === "entry" ? (
    <EntryVersions book={book} compare={compare} />
  ) : (
    <StateVersions book={book} compare={compare} />
  );
}

/** Takes the keyboard while it is there and gives it back to what had it. */
function Over({
  title,
  label,
  tools,
  side,
  children,
}: {
  title: string;
  label: string;
  tools?: ReactNode;
  side?: ReactNode;
  children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => (from?.isConnected ? from.focus({ preventScroll: true }) : undefined);
  }, []);
  return (
    <section
      ref={root}
      tabIndex={-1}
      className={styles.versions}
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
    >
      <header>
        <b>{title}</b>
        <span className={styles.grow} />
        {tools}
        <IconButton icon="close" title="Close" shortcut="Esc" onClick={close} />
      </header>
      <div className={styles.body}>
        {side}
        {children}
      </div>
    </section>
  );
}

/** The room for the pictures, measured. */
function Stage({ children }: { children: (room: Size) => ReactNode }) {
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => setRoom({ width: el.clientWidth - 48, height: el.clientHeight - 48 });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={stage} className={styles.stage}>
      {room.width > 0 && children(room)}
    </div>
  );
}

function Side({ caption, by, box, children }: { caption: string; by: string; box: Size; children: ReactNode }) {
  return (
    <figure className={styles.side} style={{ width: box.width }}>
      <figcaption>
        <b>{caption}</b> <span>{by}</span>
      </figcaption>
      <div style={box}>{children}</div>
    </figure>
  );
}

const scaled = (natural: Size, scale: number): Size => ({
  width: natural.width * scale,
  height: natural.height * scale,
});

// ---------------------------------------------------------------------------
// Earlier drawings

interface EarlierProps {
  title: string;
  natural: Size;
  /** Newest first; `null` until they are read. */
  versions: readonly DesignVersion[] | null;
  shown: DesignVersion | undefined;
  onShow: (digest: string) => void;
  picture: (version: DesignVersion, box: Size) => ReactNode;
  current: (scale: number, box: Size) => ReactNode;
  /** Who made what is there now, and when. */
  now?: DesignVersion;
  empty: ReactNode;
  onBring?: (digest: string) => Promise<unknown>;
}

function Earlier({ title, natural, versions, shown, onShow, picture, current, now, empty, onBring }: EarlierProps) {
  const tx = useTx();
  const [beside, setBeside] = useState(true);
  const [over, setOver] = useState(50);
  const [busy, setBusy] = useState(false);
  const by = (v: DesignVersion | undefined) => (v ? `${tx(voiceOf(v.by))} · ${when(v.atMs)}` : "");
  const bring = async () => {
    setBusy(true);
    await onBring!(shown!.digest);
    setBusy(false);
  };
  return (
    <Over
      title={title}
      label={tx`${title}, before and after`}
      tools={
        shown && (
          <>
            {!beside && (
              <span className={styles.over}>
                {tx("Before")}
                <Slider aria-label="Show the newer one" min={0} max={100} unit=" %" value={over} onChange={setOver} />
                {tx("After")}
              </span>
            )}
            <SegmentedControl
              aria-label="How to compare"
              value={beside ? "side" : "one"}
              options={[
                { value: "side", label: "Side by side" },
                { value: "one", label: "One at a time" },
              ]}
              onChange={(v) => setBeside(v === "side")}
            />
          </>
        )
      }
      side={
        versions &&
        versions.length > 0 && (
          <nav className={styles.list} aria-label={tx("Earlier Drawings")}>
            {versions.map((v) => (
              <button
                key={`${v.atMs}:${v.digest}`}
                type="button"
                className={clsx(v === shown && styles.listOn)}
                aria-current={v === shown || undefined}
                onClick={() => onShow(v.digest)}
              >
                <b>{when(v.atMs)}</b>
                <span>{v.note || tx(voiceOf(v.by))}</span>
              </button>
            ))}
          </nav>
        )
      }
    >
      {versions === null ? (
        <span className={styles.wait}>
          <Spinner />
        </span>
      ) : !shown ? (
        empty
      ) : (
        <div className={styles.column}>
          <Stage>
            {(room) => {
              const scale = pairScale(natural, room, beside);
              const box = scaled(natural, scale);
              return beside ? (
                <>
                  <Side caption={tx("Before")} by={by(shown)} box={box}>
                    {picture(shown, box)}
                  </Side>
                  <Side caption={tx("Now")} by={by(now)} box={box}>
                    {current(scale, box)}
                  </Side>
                </>
              ) : (
                <Side caption={over < 50 ? tx("Before") : tx("Now")} by="" box={box}>
                  {picture(shown, box)}
                  <span className={styles.top} style={{ opacity: over / 100 }}>
                    {current(scale, box)}
                  </span>
                </Side>
              );
            }}
          </Stage>
          {(onBring || shown.note) && (
            <footer>
              <span className={styles.note}>{shown.note}</span>
              {onBring && (
                <Button disabled={busy} onClick={() => void bring()}>
                  Bring Back
                </Button>
              )}
            </footer>
          )}
        </div>
      )}
    </Over>
  );
}

type EarlierOne = Exclude<Compare, { of: "built" }>;

const show = (compare: EarlierOne, digest: string) => useDesign.setState({ compare: { ...compare, digest } });

function EntryVersions({ book, compare }: { book: DesignBook; compare: EarlierOne }) {
  const tx = useTx();
  const entry = book.entries.find((e) => e.id === compare.id);
  if (!entry) return null;
  const earlier = earlierVersions(entry);
  const frame = book.frames.find((f) => f.id === entry.frame);
  const natural = frame ? sizeOf(frame, frame.states[0]) : { width: entry.width ?? 375, height: 480 };
  return (
    <Earlier
      title={entry.name}
      natural={natural}
      versions={earlier}
      shown={earlier.find((v) => v.digest === compare.digest) ?? versionAt(earlier, compare.atMs)}
      onShow={(digest) => show(compare, digest)}
      picture={(v, box) => (
        <EarlierPicture
          of={{ type: "entry", digest: v.digest }}
          digest={v.digest}
          title={tx`${entry.name}, before`}
          box={box}
          natural={natural}
        />
      )}
      current={(_, box) => <EntryPicture entry={entry} box={box} crop />}
      now={versionsOf(entry)[0]}
      empty={<EmptyState title={tx("No earlier version of this design is kept")} />}
    />
  );
}

function StateVersions({ book, compare }: { book: DesignBook; compare: EarlierOne }) {
  const tx = useTx();
  const at = atSpot(book, compare.id);
  const spot = at && spotOf(at.frame, at.state);
  const digest = at?.state?.digest ?? null;
  const [read, setRead] = useState<{ spot: string; versions: DesignVersion[]; error: string | null } | null>(null);
  useEffect(() => {
    if (!spot) return;
    let live = true;
    factoryClient()
      .drawingVersions(spot)
      .then(
        (versions) => live && setRead({ spot, versions, error: null }),
        (e: unknown) =>
          live && setRead({ spot, versions: [], error: worded(e instanceof Error ? e.message : String(e)) }),
      );
    return () => void (live = false);
    // Bringing one back makes another one the earlier.
  }, [spot, digest]);
  if (!at || !spot) return null;
  const { frame, state } = at;
  const natural = sizeOf(frame, state);
  const versions = read?.spot === spot ? read.versions.filter((v) => v.digest !== digest) : null;
  const title = frame.states.length > 1 && state ? `${frame.title}, ${state.title}` : frame.title;
  return (
    <Earlier
      title={title}
      natural={natural}
      versions={versions}
      shown={versions?.find((v) => v.digest === compare.digest) ?? versionAt(versions ?? [], compare.atMs)}
      onShow={(picked) => show(compare, picked)}
      picture={(v, box) => (
        <EarlierPicture
          of={{ type: "version", spot, digest: v.digest }}
          digest={v.digest}
          title={tx`${title}, before`}
          box={box}
          natural={natural}
        />
      )}
      current={(scale) => <FramePicture frame={frame} state={state?.id} title={title} scale={scale} />}
      empty={
        read?.error ? (
          <EmptyState title={tx("The earlier drawings could not be read")}>{read.error}</EmptyState>
        ) : (
          <EmptyState title={tx("No earlier drawings on this computer. Git has those that were committed.")} />
        )
      }
      onBring={
        isEditable(book.pages.find((p) => p.id === frame.page))
          ? (picked) => draw({ type: "restore", spot, digest: picked })
          : undefined
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Beside the built screen

/** The built screen left, the proposal right, and what differs in words and code. */
function Changes({ book, spot }: { book: DesignBook; spot: string }) {
  const tx = useTx();
  const at = atSpot(book, spot);
  if (!at?.state) return null;
  const { frame, state } = at;
  const natural = sizeOf(frame, state);
  const title = frame.states.length > 1 ? `${frame.title}, ${state.title}` : frame.title;
  return (
    <Over title={title} label={tx`${title}, beside the built screen`}>
      <Stage>
        {(room) => {
          const scale = pairScale(natural, room, true);
          const box = scaled(natural, scale);
          return (
            <>
              <Side caption={tx("Built")} by="" box={box}>
                <EarlierPicture
                  of={{ type: "from", spot }}
                  digest={state.from ?? "from"}
                  title={tx`${title}, as it is built`}
                  box={box}
                  natural={natural}
                />
              </Side>
              <Side caption={tx("Coming Next")} by="" box={box}>
                <FramePicture frame={frame} state={state.id} title={title} scale={scale} />
              </Side>
            </>
          );
        }}
      </Stage>
      <aside className={styles.changes} aria-label={tx("What Changed")}>
        <Differences spot={spot} />
      </aside>
    </Over>
  );
}

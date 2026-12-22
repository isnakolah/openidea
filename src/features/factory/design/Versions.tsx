/** A design before and after a change: side by side at the same zoom, or one over the other. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignEntry } from "@/platform/ipc";
import { EmptyState, IconButton, SegmentedControl, Select, Slider } from "@/ui";
import { when } from "../shared/format";
import { personLabel } from "../shared/ui";
import { earlierVersions } from "./model";
import { EntryPicture, VersionPicture } from "./Picture";
import { useDesign } from "./state";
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

export function Versions({ book, entry, version }: { book: DesignBook; entry: DesignEntry; version: number }) {
  const tx = useTx();
  const earlier = earlierVersions(entry);
  const before = earlier.find((v) => v.number === version) ?? earlier[0];
  const [beside, setBeside] = useState(true);
  const [over, setOver] = useState(50);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const close = () => useDesign.setState({ compare: null });

  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => (from?.isConnected ? from.focus({ preventScroll: true }) : undefined);
  }, []);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setRoom({ width: el.clientWidth - 48, height: el.clientHeight - 48 });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const frame = book.frames.find((f) => f.id === entry.frame);
  const natural = { width: frame?.width ?? entry.width ?? 375, height: frame?.height ?? 480 };
  const scale = room.width > 0 ? pairScale(natural, room, beside) : 0;
  const box = { width: natural.width * scale, height: natural.height * scale };
  const now = entry.versions.find((v) => v.number === entry.version);
  const old = before && (
    <VersionPicture version={before} title={tx`${entry.name}, version ${before.number}`} box={box} natural={natural} />
  );
  const current = <EntryPicture entry={entry} box={box} crop />;

  return (
    <section
      ref={root}
      tabIndex={-1}
      className={styles.versions}
      aria-label={tx`${entry.name}, before and after`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
    >
      <header>
        <b>{entry.name}</b>
        {before && (
          <Select
            aria-label="Compare with"
            variant="chip"
            value={String(before.number)}
            options={earlier.map((v) => ({
              value: String(v.number),
              label: tx`Version ${v.number}`,
              detail: when(v.atMs),
            }))}
            onChange={(v) => useDesign.setState({ compare: { entry: entry.id, version: Number(v) } })}
          />
        )}
        <span className={styles.grow} />
        {before && !beside && (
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
        <IconButton icon="close" title="Close" shortcut="Esc" onClick={close} />
      </header>
      <div ref={stage} className={styles.stage}>
        {!before ? (
          <EmptyState title={tx("No earlier version of this design is kept")} />
        ) : !scale ? null : beside ? (
          <>
            <Side
              caption={tx`Version ${before.number}`}
              by={`${personLabel(before.by)} · ${when(before.atMs)}`}
              box={box}
            >
              {old}
            </Side>
            <Side
              caption={tx`Version ${entry.version}`}
              by={now ? `${personLabel(now.by)} · ${when(now.atMs)}` : ""}
              box={box}
            >
              {current}
            </Side>
          </>
        ) : (
          <Side caption={tx`Version ${over < 50 ? before.number : entry.version}`} by="" box={box}>
            {old}
            <span className={styles.top} style={{ opacity: over / 100 }}>
              {current}
            </span>
          </Side>
        )}
      </div>
      {now?.note && (
        <footer>
          <b>{tx("What changed")}</b> {now.note}
        </footer>
      )}
    </section>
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

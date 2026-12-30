/** Designs as pictures: frames in one of their states, kept documents, and entries of the book. */
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignDrawing, DesignDrawingOf, DesignEntry, DesignFrame } from "@/platform/ipc";
import { projectIdentity, useProject } from "@/platform/project";
import { Button, EmptyState } from "@/ui";
import { editorService } from "@/workbench/contributions";
import { worded } from "../shared/hostWords";
import { useDrawing } from "./drawings";
import { FRAME_SANDBOX, frameDocument } from "./frameDocument";
import { firstFamily, sizeOf, spotOf, stateOf, typeOf, versionsOf, weightWord } from "./model";
import { useDesign } from "./state";
import type { Size } from "./viewport";
import styles from "./Picture.module.css";

interface PaperProps {
  html: string;
  title: string;
  size: Size;
  scale: number;
  /** It can be scrolled, hovered and typed in; scripts still do not run. */
  live?: boolean;
  tabIndex?: number;
}

/**
 * A drawing in a document of its own that can do nothing but draw. A frame is white until its document is
 * painted, so till then it is not seen, and what lies behind it is.
 */
const Paper = memo(function Paper({ html, title, size, scale, live, tabIndex = -1 }: PaperProps) {
  const doc = useMemo(() => frameDocument(html), [html]);
  const page = useRef<HTMLIFrameElement>(null);
  const [isLoaded, setLoaded] = useState(false);
  const [isPainted, setPainted] = useState(false);
  // It is told when it is loaded, which is before it is painted, and out of view it is not painted, or not kept so:
  // each time it comes into view that is done when the second frame begins.
  useEffect(() => {
    if (!isLoaded) return;
    let wait = 0;
    const paintedSoon = () => {
      wait = requestAnimationFrame(() => {
        wait = requestAnimationFrame(() => setPainted(true));
      });
    };
    if (typeof IntersectionObserver === "undefined") {
      paintedSoon();
      return () => cancelAnimationFrame(wait);
    }
    const inView = new IntersectionObserver((told) => {
      cancelAnimationFrame(wait);
      if (told.at(-1)!.isIntersecting) paintedSoon();
      else setPainted(false);
    });
    inView.observe(page.current!);
    return () => {
      inView.disconnect();
      cancelAnimationFrame(wait);
    };
  }, [isLoaded]);
  return (
    <iframe
      ref={page}
      title={title}
      sandbox={FRAME_SANDBOX}
      referrerPolicy="no-referrer"
      srcDoc={doc}
      onLoad={() => setLoaded(true)}
      data-painted={isPainted ? "" : undefined}
      inert={!live}
      tabIndex={tabIndex}
      scrolling={live ? "auto" : "no"}
      className={live ? styles.live : undefined}
      style={{ width: size.width, height: size.height, transform: scale === 1 ? undefined : `scale(${scale})` }}
    />
  );
});

/** A file of the project, at a line from 1; the book is the main checkout's, whatever this window shows. */
export function openBookFile(path: string, line: number | null = null) {
  const root = projectIdentity(useProject.getState().project);
  const at = line === null ? {} : { selection: { line: line - 1, col: 0 } };
  void editorService().openFile(root ? `${root}/${path}` : path, { focus: true, ...at });
}

/** Why a drawing can't be shown, with the file to look at. */
function NoDrawing({ reason, path }: { reason: string | null; path: string | null }) {
  const tx = useTx();
  return (
    <span className={styles.none}>
      <EmptyState
        title={reason === null ? tx("Not drawn yet") : tx("This drawing can't be shown")}
        actions={
          path && (
            // On a canvas the rest of the frame is still what is selected and moved.
            <span data-canvas-ui="">
              <Button size="small" onClick={() => openBookFile(path)}>
                Open File
              </Button>
            </span>
          )
        }
      >
        {reason && worded(reason)}
      </EmptyState>
    </span>
  );
}

interface DrawnProps {
  of: DesignDrawingOf;
  digest: string | null;
  title: string;
  size: Size;
  scale?: number;
  live?: boolean;
  tabIndex?: number;
  /** Shown in its place when there is no document. */
  none: (drawing: DesignDrawing) => ReactNode;
}

/** One drawing at its own size, or at a share of it; nothing until it is read. While it is drawn again the one before stays. */
function Drawn({ of, digest, title, size, scale = 1, live, tabIndex, none }: DrawnProps) {
  const place = useRef<HTMLSpanElement>(null);
  const read = useDrawing(of, digest, place);
  const name = "spot" in of ? of.spot : of.digest;
  const [last, setLast] = useState<{ name: string; drawing: DesignDrawing } | null>(null);
  if (read && last?.drawing !== read) setLast({ name, drawing: read });
  const before = last?.name === name ? last.drawing : undefined;
  const drawing = digest === null ? { document: null, problem: null } : (read ?? before);
  return (
    <span
      ref={place}
      className={styles.frame}
      style={{ width: size.width * scale, height: size.height * scale }}
      aria-busy={!drawing || undefined}
    >
      {!drawing ? null : drawing.document === null ? (
        none(drawing)
      ) : (
        <Paper html={drawing.document} title={title} size={size} scale={scale} live={live} tabIndex={tabIndex} />
      )}
    </span>
  );
}

/** Where a state's drawing is in the project, or the page's own file when there is none to open. */
export function fileOf(frame: DesignFrame, state: string | undefined, isThere: boolean): string {
  const { book } = useDesign.getState();
  const page = book?.pages.find((p) => p.id === frame.page);
  const folder = `.openidea/design/${page?.shelf ?? "next"}/${frame.page}`;
  return isThere && state ? `${folder}/${frame.id.split("/")[1]}.${state}.html` : `${folder}/page.json`;
}

/** A frame in one of its states (by id), the first when none is named. */
export const FramePicture = memo(function FramePicture({
  frame,
  state: picked,
  title = frame.title,
  scale,
  live,
  tabIndex,
  still,
}: {
  frame: DesignFrame;
  state?: string | null;
  title?: string;
  /** Drawn at this share of its size. */
  scale?: number;
  live?: boolean;
  /** Part of a card that is a button itself: a missing drawing offers nothing to press. */
  still?: boolean;
  /** 0 puts a live one among the stops of the Tab key: its place has no focus ring of its own. */
  tabIndex?: number;
}) {
  const state = stateOf(frame, picked);
  return (
    <Drawn
      of={{ type: "state", spot: spotOf(frame, state) }}
      digest={state?.digest ?? null}
      title={title}
      size={sizeOf(frame, state)}
      scale={scale}
      live={live}
      tabIndex={tabIndex}
      none={({ problem }) => {
        const reason = state?.problem ?? problem;
        return <NoDrawing reason={reason} path={still ? null : fileOf(frame, state?.id, reason !== null)} />;
      }}
    />
  );
});

/** A document kept by its digest: the built screen of a task's worktree. */
export const DocumentPicture = memo(function DocumentPicture({
  digest,
  size,
  title,
  scale,
}: {
  digest: string;
  size: Size;
  title: string;
  scale?: number;
}) {
  return (
    <Drawn
      of={{ type: "document", digest }}
      digest={digest}
      title={title}
      size={size}
      scale={scale}
      none={({ problem }) => <NoDrawing reason={problem} path={null} />}
    />
  );
});

/** An earlier drawing, or the built one a state was copied from, fitted to the width of the box. */
export function EarlierPicture({
  of,
  digest,
  title,
  box,
  natural,
}: {
  of: DesignDrawingOf;
  digest: string;
  title: string;
  box: Size;
  natural: Size;
}) {
  const tx = useTx();
  return (
    <span className={styles.crop} style={box}>
      <Drawn
        of={of}
        digest={digest}
        title={title}
        size={natural}
        scale={box.width / natural.width}
        none={() => (
          <span className={styles.missing} style={box}>
            {tx("This version is not kept on this host")}
          </span>
        )}
      />
    </span>
  );
}

/** Larger type is drawn at this size; its value stays true. */
const LARGEST = 48;

/**
 * The entry as it is set. A size, a weight or a line height is only a part of a font, so the rest is that of
 * plain text in `family`; where the design's own typeface is not installed, the system's.
 */
export function fontOf(entry: DesignEntry, family: string | null = null): CSSProperties {
  const facts = typeOf(entry);
  const inFamily = (own: string | null) => (own ? `${own}, system-ui, sans-serif` : "system-ui, sans-serif");
  const fontSize = facts.px === undefined ? 13 : Math.min(facts.px, LARGEST);
  switch (facts.part) {
    case "style":
      return { font: inFamily(entry.value), ...(facts.px! > LARGEST && { fontSize, lineHeight: 1.35 }) };
    case "family":
      return { fontFamily: inFamily(entry.value) };
    case "size":
      return { fontFamily: inFamily(family), fontSize, lineHeight: 1.35, fontWeight: 400 };
    case "weight":
      return { fontFamily: inFamily(family), fontSize: 19, lineHeight: 1.35, fontWeight: facts.weight };
    case "lineHeight":
      return { fontFamily: inFamily(family), fontSize, lineHeight: facts.line, fontWeight: 400 };
  }
}

const colourStyle = (entry: DesignEntry): CSSProperties => ({ backgroundColor: entry.value ?? undefined });

/** The entry's own drawing: a swatch, a line of type, a length, or its frame or file fitted to the box. */
export function EntryPicture({ entry, box, crop }: { entry: DesignEntry; box: Size; crop?: boolean }) {
  const tx = useTx();
  const frame = useDesign((s) => s.book?.frames.find((f) => f.id === entry.frame));
  if (entry.kind === "colour") return <span className={styles.swatch} style={{ ...box, ...colourStyle(entry) }} />;
  if (entry.kind === "type")
    return (
      <span className={styles.type} style={{ ...box, ...fontOf(entry) }}>
        {entry.name}
      </span>
    );
  if (entry.kind === "spacing")
    return (
      <span className={styles.spacing} style={box}>
        <i style={{ width: entry.value ?? 0 }} />
        <span>{entry.name}</span>
      </span>
    );
  if (frame?.states.length) {
    const { width, height } = sizeOf(frame, frame.states[0]);
    const scale = crop ? box.width / width : Math.min(box.width / width, box.height / height, 1);
    return (
      <span className={clsx(styles.crop, !crop && styles.centred)} style={box}>
        <FramePicture still frame={frame} title={entry.name} scale={scale} />
      </span>
    );
  }
  const latest = versionsOf(entry)[0];
  if (latest)
    return (
      <EarlierPicture
        of={{ type: "entry", digest: latest.digest }}
        digest={latest.digest}
        title={entry.name}
        box={box}
        natural={{ width: entry.width ?? 375, height: 800 }}
      />
    );
  return (
    <span className={styles.missing} style={box}>
      {tx("Not drawn yet")}
    </span>
  );
}

/** "15/20 semibold", "8px", "Inter", "#1f4e55": an entry's value in words. */
export function useEntryValue(entry: DesignEntry): string {
  const tx = useTx();
  const type = entry.kind === "type" ? typeOf(entry) : null;
  if (type?.part === "family") return firstFamily(entry.value);
  if (type?.part !== "style") return entry.value ?? "";
  const line = type.line ? `/${type.line.replace(/px$/, "")}` : "";
  return `${type.px}${line} ${tx(weightWord(type.weight!))}`;
}

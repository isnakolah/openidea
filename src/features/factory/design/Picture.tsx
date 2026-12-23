/** Designs as pictures: frames, files kept by digest, and entries of the book. */
import { memo, useEffect, useMemo, useState, type CSSProperties } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignEntry, DesignVersion, FactoryProofData } from "@/platform/ipc";
import { factoryClient } from "../client";
import { FRAME_SANDBOX, frameDocument, pictureUrl } from "./frameDocument";
import { typeFacts } from "./model";
import { useDesign } from "./state";
import type { Size } from "./viewport";
import styles from "./Picture.module.css";

interface FrameProps extends Size {
  html: string;
  title: string;
  /** Drawn at this share of its size. */
  scale?: number;
  /** It can be scrolled, hovered and typed in; scripts still do not run. */
  live?: boolean;
  /** -1 takes a live one out of the way of the Tab key: its place has no focus ring. */
  tabIndex?: number;
}

/** A frame drawn from its file, in a document of its own that can do nothing but draw. */
export const FramePicture = memo(function FramePicture({
  html,
  title,
  width,
  height,
  scale = 1,
  live,
  tabIndex = live ? 0 : -1,
}: FrameProps) {
  const doc = useMemo(() => frameDocument(html), [html]);
  return (
    <span className={styles.frame} style={{ width: width * scale, height: height * scale }}>
      <iframe
        title={title}
        sandbox={FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        srcDoc={doc}
        inert={!live}
        tabIndex={tabIndex}
        scrolling={live ? "auto" : "no"}
        className={live ? styles.live : undefined}
        style={{ width, height, transform: scale === 1 ? undefined : `scale(${scale})` }}
      />
    </span>
  );
});

const files = new Map<string, Promise<FactoryProofData>>();

/** A kept file by its digest; the content of a digest never changes, so it is read once. */
function readFile(digest: string): Promise<FactoryProofData> {
  let file = files.get(digest);
  if (!file) {
    file = factoryClient().proof(digest);
    files.set(digest, file);
    file.catch(() => files.delete(digest));
    if (files.size > 60) files.delete(files.keys().next().value!);
  }
  return file;
}

type Loaded = { digest: string; file: FactoryProofData | null };

/** One kept version, fitted into the box: a picture, or the page it was. */
export function VersionPicture({
  version,
  title,
  box,
  natural,
}: {
  version: DesignVersion;
  title: string;
  box: Size;
  natural: Size;
}) {
  const tx = useTx();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const { digest } = version;
  useEffect(() => {
    let current = true;
    readFile(digest).then(
      (file) => current && setLoaded({ digest, file }),
      () => current && setLoaded({ digest, file: null }),
    );
    return () => void (current = false);
  }, [digest]);
  if (loaded?.digest !== digest) return <span className={styles.missing} style={box} aria-busy="true" />;
  const { file } = loaded;
  const picture = file && pictureUrl(file);
  if (picture) return <img className={styles.image} style={box} src={picture} alt={title} draggable={false} />;
  if (file?.text)
    return (
      <span className={styles.crop} style={box}>
        <FramePicture
          html={file.text}
          title={title}
          width={natural.width}
          height={natural.height}
          scale={box.width / natural.width}
        />
      </span>
    );
  return (
    <span className={styles.missing} style={box}>
      {tx("This version is not kept on this host")}
    </span>
  );
}

/** The entry's CSS `font`; where the design's own typeface is not installed, the system's. */
export const fontOf = (entry: DesignEntry) => (entry.value ? `${entry.value}, system-ui, sans-serif` : undefined);

const colourStyle = (entry: DesignEntry): CSSProperties => ({ backgroundColor: entry.value ?? undefined });

/** The entry's own drawing: a swatch, a line of type, a length, or its frame or file fitted to the box. */
export function EntryPicture({ entry, box, crop }: { entry: DesignEntry; box: Size; crop?: boolean }) {
  const tx = useTx();
  const frame = useDesign((s) => s.book?.frames.find((f) => f.id === entry.frame));
  if (entry.kind === "colour") return <span className={styles.swatch} style={{ ...box, ...colourStyle(entry) }} />;
  if (entry.kind === "type")
    return (
      <span className={styles.type} style={{ ...box, font: fontOf(entry) }}>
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
  if (frame) {
    const scale = crop ? box.width / frame.width : Math.min(box.width / frame.width, box.height / frame.height, 1);
    return (
      <span className={clsx(styles.crop, !crop && styles.centred)} style={box}>
        <FramePicture html={frame.html} title={entry.name} width={frame.width} height={frame.height} scale={scale} />
      </span>
    );
  }
  const latest = entry.versions.find((v) => v.number === entry.version) ?? entry.versions.at(-1);
  if (latest)
    return (
      <VersionPicture
        version={latest}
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

/** "15 semibold", "8px", "#1f4e55": an entry's value in words. */
export function useEntryValue(entry: DesignEntry): string {
  const tx = useTx();
  const type = entry.kind === "type" ? typeFacts(entry.value) : null;
  return type ? `${type.size} ${tx(type.weight)}` : (entry.value ?? "");
}

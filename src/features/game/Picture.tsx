/** A picture of the game with the comments pinned on it. A click or a drag pins the next one. */
import { useLayoutEffect, useRef, useState, type HTMLAttributes, type PointerEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { Input, Kbd } from "@/ui";
import { changeDraft, keepDraft, removeDraft, useComments } from "./comments";
import { middleOf, pictureBox, placeOf, toStage, type Box, type Place, type Point } from "./pins";
import styles from "./Game.module.css";

export interface ShownPin {
  id: string;
  number: number;
  place: Place;
  label: string;
  draft: boolean;
}

export interface PictureProps {
  src: string | null;
  alt: string;
  pins?: readonly ShownPin[];
  /** Pins a comment there; the picture takes clicks for it. */
  onPin?: (place: Place) => void;
  /** One line over the picture. */
  pill?: ReactNode;
  /** Input of the game, when it is played over its pictures. */
  surface?: HTMLAttributes<HTMLDivElement>;
  className?: string;
}

export function Picture({ src, alt, pins, onPin, pill, surface, className }: PictureProps) {
  const tx = useTx();
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [drag, setDrag] = useState<{ from: Point; to: Point } | null>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setRoom({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const box = pictureBox(room, size);
  const point = (e: PointerEvent): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinning = onPin && {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ from: point(e), to: point(e) });
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const to = point(e);
      setDrag((d) => d && { ...d, to });
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const place = drag && placeOf(drag.from, point(e), box);
      setDrag(null);
      if (place) onPin(place);
    },
    onPointerCancel: () => setDrag(null),
  };
  const drawn = drag && placeOf(drag.from, drag.to, box);
  return (
    <div ref={stage} className={clsx(styles.picture, className)}>
      {src && (
        <img
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
        />
      )}
      <div data-game-picture className={clsx(styles.surface, pinning && styles.pinning)} {...surface} {...pinning} />
      {drawn?.width && <Area place={drawn} box={box} />}
      {pins?.map((pin) => (
        <PinMark key={pin.id} pin={pin} box={box} room={room} />
      ))}
      {pill && (
        <div className={styles.pill} role="status">
          {pill}
        </div>
      )}
      {onPin && (
        // The keyboard pins in the middle; the text can say where it is meant.
        <button type="button" className={styles.pinMiddle} onClick={() => onPin({ x: 0.5, y: 0.5 })}>
          {tx("Pin a Comment in the Middle")}
        </button>
      )}
    </div>
  );
}

const rect = (place: Place, box: Box) => ({
  left: box.x + place.x * box.width,
  top: box.y + place.y * box.height,
  width: (place.width ?? 0) * box.width,
  height: (place.height ?? 0) * box.height,
});

const Area = ({ place, box }: { place: Place; box: Box }) => <span className={styles.area} style={rect(place, box)} />;

function PinMark({ pin, box, room }: { pin: ShownPin; box: Box; room: { width: number; height: number } }) {
  const tx = useTx();
  const { selected, editing, drafts } = useComments();
  const at = toStage(middleOf(pin.place), box);
  const draft = pin.draft && selected === pin.id && editing ? drafts.find((d) => d.id === pin.id) : undefined;
  return (
    <>
      {pin.place.width ? <Area place={pin.place} box={box} /> : null}
      <button
        type="button"
        className={clsx(styles.pin, selected === pin.id && styles.pinOn)}
        style={{ left: at.x, top: at.y }}
        aria-label={tx`Comment ${pin.number}: ${pin.label}`}
        onClick={() => useComments.setState({ selected: pin.id, editing: pin.draft })}
      >
        {pin.number}
      </button>
      {draft && (
        <form
          className={styles.compose}
          style={{
            left: Math.max(8, Math.min(at.x + 18, room.width - 272)),
            top: at.y + 110 > room.height ? at.y - 92 : at.y + 22,
          }}
          onSubmit={(e) => {
            e.preventDefault();
            keepDraft();
          }}
        >
          <Input
            autoFocus
            value={draft.text}
            aria-label={tx`Comment ${pin.number}`}
            placeholder={tx("What should change here?")}
            onChange={(e) => changeDraft(draft.id, { text: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              removeDraft(draft.id);
            }}
          />
          <span className={styles.hint}>
            {tx("Draft.")} <Kbd>⏎</Kbd> {tx("keeps it,")} <Kbd>esc</Kbd> {tx("removes it.")}
          </span>
        </form>
      )}
    </>
  );
}

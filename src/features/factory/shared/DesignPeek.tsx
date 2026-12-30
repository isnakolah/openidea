/** The small window onto the canvas under a message: the design it is about, as it is now. */
import { useEffect, useId, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignPage, DesignShelf } from "@/platform/ipc";
import { IconButton, tooltipAttrs } from "@/ui";
import { DesignWindow, openLargeCanvas, usePlacement, type CanvasPlace } from "../design/canvasApi";
import { choose, useDesign, wantBook } from "../design/state";
import { choiceOf, shownOf, startOf, WINDOW_HEIGHT, type ShownDesign } from "./designPlace";
import styles from "./DesignPeek.module.css";

/** Where a window over several designs starts. It stays there when the book changes around them. */
export function useStart(shown: readonly ShownDesign[]): CanvasPlace | null {
  const placement = usePlacement();
  const of = shown.map((s) => JSON.stringify(s.start)).join();
  const [kept, setKept] = useState<{ of: string; start: CanvasPlace | null } | null>(null);
  if (kept?.of === of) return kept.start;
  const start = startOf(shown, placement);
  if (placement) setKept({ of, start });
  return start;
}

/** Another key is another window: it starts anew. */
export const keyOfStart = (start: CanvasPlace): string => JSON.stringify(start);

/** That the screen in the window is what a proposal became. */
export function BuiltSince({ title }: { title: string }) {
  const tx = useTx();
  return <p className={styles.since}>{tx`${title}, built since`}</p>;
}

/** The one step an offered design waits for: the option that is recommended, else the choice itself. */
function ChoiceStep({ page, place, onChosen }: { page: DesignPage; place: CanvasPlace; onChosen: () => void }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const option = page.choice?.options.find((o) => o.pick);
  if (!option)
    return (
      <IconButton
        size="small"
        icon="scale"
        title="Choose"
        onClick={() => void openLargeCanvas(place, { choose: true, focus: true })}
      />
    );
  const label = tx`Choose ${option.letter}`;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    const done = await choose(page.id, option.letter);
    setBusy(false);
    if (done) onChosen();
  };
  return (
    <IconButton
      size="small"
      icon="check"
      aria-label={label}
      aria-disabled={busy || undefined}
      {...tooltipAttrs([label, option.tradeoff].filter(Boolean).join("\n"), undefined, true)}
      onClick={() => void run()}
    />
  );
}

interface DesignPeekProps {
  /** `message:<id>` or `session:<id>`. */
  of: string;
  spot: string;
  shelf?: DesignShelf;
}

export function DesignPeek({ of, spot, shelf }: DesignPeekProps) {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  useEffect(wantBook, []);
  // The same message may be on the screen twice.
  const id = `${of}:${useId()}`;
  const here = useRef<HTMLDivElement>(null);
  const { start, design, title, since } = shownOf(book, spot, shelf);
  const page = choiceOf(book, design);
  return (
    <div ref={here} className={styles.peek} data-design-window={of}>
      <DesignWindow
        key={keyOfStart(start)}
        id={id}
        start={start}
        height={WINDOW_HEIGHT}
        label={tx`Design canvas, ${title ?? design}`}
        still
        bar={
          page && (
            <ChoiceStep
              page={page}
              place={start}
              // The step goes with the choice, and must not take the keyboard along.
              onChosen={() => here.current?.querySelector<HTMLElement>("[role=region]")?.focus({ preventScroll: true })}
            />
          )
        }
      />
      {since !== null && <BuiltSince title={since} />}
    </div>
  );
}

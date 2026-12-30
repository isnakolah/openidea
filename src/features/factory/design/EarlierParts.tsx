/** What is shown while an earlier drawing stands in a frame's place. */
import type { MouseEvent } from "react";
import { shortcutLabel } from "@/platform/keymap";
import { useTx } from "@/platform/i18n";
import type { DesignDrawingOf } from "@/platform/ipc";
import { IconButton, Spinner, tooltipAttrs } from "@/ui";
import { begun } from "../shared/format";
import { voiceOf } from "../shared/ui";
import {
  bringBack,
  canBring,
  closeEarlier,
  focusCanvas,
  NOW,
  placeWord,
  stepEarlier,
  stepped,
  useEarlier,
  type Earlier,
} from "./earlier";
import { EarlierPicture } from "./Picture";
import type { Size } from "./viewport";
import styles from "./Canvas.module.css";

export function EarlierDrawing(props: {
  of: DesignDrawingOf;
  digest: string;
  title: string;
  box: Size;
  natural: Size;
}) {
  return (
    <span className={styles.paper}>
      <EarlierPicture {...props} />
    </span>
  );
}

export function EarlierSteps() {
  const tx = useTx();
  const shown = useEarlier((s) => s.shown);
  if (!shown) return null;
  const { versions, at } = shown;
  const go = (by: 1 | -1) => (e: MouseEvent) => {
    const next = stepped(shown, by);
    stepEarlier(by);
    // The arrow keys go on from the canvas; a button at its end can't keep the keyboard.
    if (e.detail > 0 || stepped({ ...shown, at: next }, by) === next) focusCanvas();
  };
  const isNone = versions?.length === 0;
  return (
    <>
      <IconButton
        size="small"
        icon="chevron-left"
        title="Earlier"
        shortcut={shortcutLabel("factory.design.earlierDrawing")}
        disabled={stepped(shown, 1) === at}
        onClick={go(1)}
      />
      <span className={styles.which} role="status">
        {versions ? placeWord(shown) : <Spinner size={12} />}
      </span>
      <IconButton
        size="small"
        icon="chevron-right"
        title="Later"
        shortcut={shortcutLabel("factory.design.laterDrawing")}
        disabled={at === NOW}
        onClick={go(-1)}
      />
      <i className={styles.divider} aria-hidden="true" />
      {!isNone && canBring(shown) && (
        <IconButton
          size="small"
          icon="undo"
          title="Bring Back"
          disabled={at === NOW}
          onClick={() => void bringBack()}
          {...tooltipAttrs(
            `${tx("Bring Back")}\n${tx("The drawing of now is kept as an earlier one.")}`,
            undefined,
            true,
          )}
        />
      )}
      <IconButton
        size="small"
        icon="close"
        title={isNone ? "Close" : "Back to Now"}
        shortcut="Esc"
        onClick={closeEarlier}
      />
    </>
  );
}

/** Under the frame: when it was drawn, by whom and why, or that there is none. */
export function EarlierWords({ shown: { versions, at, error, isEntry } }: { shown: Earlier }) {
  const tx = useTx();
  const version = versions?.[at];
  if (version)
    return (
      <>
        <b>{begun(version.atMs)}</b> {tx(voiceOf(version.by))}
        {version.note && <span>{version.note}</span>}
      </>
    );
  if (error !== null)
    return (
      <>
        {tx("The earlier drawings could not be read")}
        <span>{error}</span>
      </>
    );
  return isEntry
    ? tx("No earlier version of this design is kept")
    : tx("No earlier drawings on this computer. Git has those that were committed.");
}

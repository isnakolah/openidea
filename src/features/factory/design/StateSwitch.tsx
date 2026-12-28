/** Which state of a frame is shown, as a chip beside its title. */
import { useTx } from "@/platform/i18n";
import type { DesignFrame } from "@/platform/ipc";
import { Select } from "@/ui";
import styles from "./Canvas.module.css";

/** Nothing for a frame with a single state: there is nothing to switch. */
export function StateSwitch({
  frame,
  value,
  onChange,
}: {
  frame: DesignFrame;
  value: string | null;
  onChange: (state: string) => void;
}) {
  const tx = useTx();
  if (frame.states.length < 2) return null;
  return (
    // On a canvas neither a press nor a key in the list may move the frames under it.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- it only keeps events in
    <span
      className={styles.states}
      data-canvas-ui=""
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <Select
        variant="chip"
        aria-label={tx`State shown, ${frame.title}`}
        value={value ?? frame.states[0]!.id}
        options={frame.states.map((s) => ({ value: s.id, label: s.title, verbatim: true }))}
        onChange={onChange}
      />
    </span>
  );
}

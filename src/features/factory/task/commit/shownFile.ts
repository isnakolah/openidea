/** What can be done with the file that the Changes view on screen shows, for the actions. */
import { useEffect } from "react";

/** Set while a file of the list has the keyboard: the keys of its actions are for it alone. */
export const LIST_CONTEXT = "factoryChangesList";

interface ShownFile {
  leaveOut?: () => void;
  include?: () => void;
  moveToTask?: () => void;
  discard?: () => void;
  notASecret?: () => void;
  /** Also of a message that is pushed: it then says why it stays. */
  editMessage?: () => void;
}

let shown: ShownFile | null = null;

export const shownFile = () => shown;
export const onShownFile = (what: keyof ShownFile) => shown?.[what]?.();

/** `null` while the view is not on screen. */
export function useShownFile(file: ShownFile | null) {
  useEffect(() => {
    if (!file) return;
    shown = file;
    return () => {
      if (shown === file) shown = null;
    };
  });
}

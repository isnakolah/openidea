import { useCallback, useRef, useState } from "react";

/**
 * One piece of work at a time: a press while it runs does nothing. The buttons say so with `aria-disabled`, for one
 * that is `disabled` loses the focus.
 */
export function useOnce() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const once = useCallback(async (work: () => Promise<unknown>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy: busy || undefined, once };
}

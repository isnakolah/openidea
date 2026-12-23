/** Keeps the diff from being laid out for every file that a held arrow key passes. */
import { useCallback, useEffect, useRef, useState } from "react";

/** A key that is held repeats faster than this; single presses are mostly slower. */
export const REST_MS = 150;

interface At {
  rows: unknown;
}

const isSame = <T extends At>(a: T, b: T) => (Object.keys(a) as (keyof T)[]).every((k) => a[k] === b[k]);

/**
 * What to lay out of `now`, and what to call before each step through the list. The first step shows at once;
 * those that follow without a rest show once the last of them is reached. Other rows always show at once.
 */
export function useWalk<T extends At>(now: T): [T, () => void] {
  const [drawn, setDrawn] = useState(now);
  const [walking, setWalking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const step = useCallback(() => {
    if (timer.current !== undefined) setWalking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setWalking(false);
    }, REST_MS);
  }, []);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    },
    [],
  );
  if ((walking && drawn.rows === now.rows) || isSame(drawn, now)) return [drawn, step];
  setDrawn(now);
  return [now, step];
}

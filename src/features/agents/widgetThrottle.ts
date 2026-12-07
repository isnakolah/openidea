import { useEffect, useRef, useState } from "react";
import { labelDelay } from "./agentWidget";

/**
 * `value`, except that a change of what it shows (its `keyOf`) appears at most once every
 * `interval` ms; while the key stays, the latest value is returned at once. A newer value
 * re-arms the wait for the same moment, so the one shown is the latest.
 */
export function useThrottled<T>(value: T, keyOf: (v: T) => string, interval = 2000): T {
  const [shown, setShown] = useState(value);
  const lastChange = useRef<number | null>(null);
  const key = keyOf(value);
  const shownKey = keyOf(shown);
  useEffect(() => {
    if (key === shownKey) return;
    const timer = setTimeout(
      () => {
        lastChange.current = Date.now();
        setShown(value);
      },
      labelDelay(lastChange.current, Date.now(), interval),
    );
    return () => clearTimeout(timer);
  }, [value, key, shownKey, interval]);
  return key === shownKey ? value : shown;
}

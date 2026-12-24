/** What a view was left at, for the next time it is looked at: a view that is not shown is not mounted. */
import { useCallback, useState } from "react";

const left = new Map<string, unknown>();

/** `useState` that starts where the last one under `name` was left, as long as the window lives. */
export function useLeft<T>(name: string, start: T): [T, (value: T) => void] {
  const [now, setNow] = useState(() => ({ name, value: left.has(name) ? (left.get(name) as T) : start }));
  const shown = now.name === name ? now : { name, value: left.has(name) ? (left.get(name) as T) : start };
  if (shown !== now) setNow(shown);
  const set = useCallback(
    (value: T) => {
      left.set(name, value);
      setNow({ name, value });
    },
    [name],
  );
  return [shown.value, set];
}

/** Tests. */
export const forgetLeft = () => left.clear();

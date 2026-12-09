/** A session's workflow cards from the Agents feature, loading its conversation when it isn't yet. */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { maybeAgentsService, type SessionCards } from "@/workbench/contributions";

const NO_SUBSCRIPTION = () => () => {};

/** The cards, `null` while loading, `"missing"` when the session can't be read. */
export function useSessionCards(task: string): SessionCards | null | "missing" {
  const service = maybeAgentsService();
  const subscribe = useCallback(
    (listener: () => void) => service?.subscribeSessionCards?.(listener) ?? NO_SUBSCRIPTION(),
    [service],
  );
  const cards = useSyncExternalStore(subscribe, () => service?.sessionCards?.(task) ?? null);
  const [tried, setTried] = useState<string | null>(null);
  useEffect(() => {
    if (cards || tried === task) return;
    let live = true;
    const loading = service?.loadSession?.(task) ?? Promise.resolve();
    void loading.finally(() => live && setTried(task));
    return () => {
      live = false;
    };
  }, [cards, tried, task, service]);
  return cards ?? (tried === task ? "missing" : null);
}

import type { StoreApi } from "zustand";
import { logError } from "./errorLog";

/**
 * A store calls its listeners one after the other, and one that throws keeps every later one, the views among
 * them, from hearing of the change. For a store that many features listen to: each gets it, and the failure is
 * written to the log.
 */
export function isolateListeners<T, S extends Pick<StoreApi<T>, "subscribe">>(name: string, store: S): S {
  const { subscribe } = store;
  store.subscribe = (listener) =>
    subscribe((state, before) => {
      try {
        listener(state, before);
      } catch (e) {
        logError(`A listener of ${name} failed`, e);
      }
    });
  return store;
}

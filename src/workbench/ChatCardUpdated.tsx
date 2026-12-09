import { formatTimestamp } from "@/platform/dateFormat";
import { useTx } from "@/platform/i18n";
import { useSyncExternalStore } from "react";
import styles from "./ChatCardUpdated.module.css";

const TICK_MS = 15_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

/** One clock for every card on screen, ticking only while a card shows it. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!timer) {
    timer = setInterval(() => {
      for (const l of listeners) l();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** The time, in steps of {@link TICK_MS}: the same between the renders of one step. */
const clockNow = () => Math.floor(Date.now() / TICK_MS) * TICK_MS;

const MINUTE = 60_000;

/**
 * "updated by the agent · 5 min ago": when the agent last posted a workflow card. Every card
 * renderer shows it in its header, so the user can tell a card the agent still updates from an
 * old one.
 */
export function ChatCardUpdated({ updatedMs }: { updatedMs?: number | null }) {
  const t = useTx();
  const clock = useSyncExternalStore(subscribe, clockNow);
  if (!updatedMs) return null;
  const age = Math.max(0, clock - updatedMs);
  const min = Math.floor(age / MINUTE);
  const when = age < MINUTE ? t("just now") : min < 60 ? t`${min} min ago` : formatTimestamp(updatedMs);
  return (
    <span className={styles.updated} title={new Date(updatedMs).toLocaleString()}>
      {t`updated by the agent · ${when}`}
    </span>
  );
}

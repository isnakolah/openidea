/** Send again when code changes: what started it, and what each change brought. */
import { useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { Button, Icon, Spinner, T } from "@/ui";
import { formatMs } from "../../format";
import { countDiff, describeDiff, repeatsByItself, sendWaiting, useReload, type Resent } from "../reload";
import { apiRuns } from "../project";
import { parts, useApiRunning } from "./Parts";
import styles from "./EditLoop.module.css";

const NONE: readonly Resent[] = [];

/** The changes since it was turned on, and the one to look at: the newest until another is picked. */
export function useEditLoop(route: string) {
  const on = useReload((s) => !!s.on[route]);
  const log = useReload((s) => s.log[route]) ?? NONE;
  const [picked, setPicked] = useState<{ at: number; newest: number } | null>(null);
  const newest = log[0]?.at ?? 0;
  // A newer change is what someone editing wants to see.
  const shown = (picked?.newest === newest && log.find((r) => r.at === picked.at)) || (log[0] ?? null);
  return { on, log, shown, pick: (r: Resent) => setPicked({ at: r.at, newest }) };
}

/** What was sent after `shown`, or after the change before it when that one wasn't sent. */
export const loopResult = (log: readonly Resent[], shown: Resent | null) => {
  const from = shown ? log.indexOf(shown) : 0;
  const entry = log.slice(from).find((r) => r.sent);
  return entry?.sent
    ? {
        run: entry.sent.run,
        step: entry.sent.step,
        since: { before: entry.sent.before, note: countDiff(entry.fields) || describeDiff(entry.fields) },
      }
    : null;
};

export function LoopStrip({ route, method, shown }: { route: string; method: string; shown: Resent | null }) {
  const waiting = useReload((s) => s.waiting[route]);
  const taking = useReload((s) => s.taking);
  const elsewhere = useApiRunning() === "on" && !apiRuns();
  if (waiting)
    return (
      <div className={styles.strip} role="status">
        <Icon name="warning" size={16} />
        <span className={styles.text}>
          {tx`${waiting.file} changed. ${method} changes data, so it isn't sent by itself.`}
        </span>
        <Button size="small" onClick={() => sendWaiting(route)}>
          Send Again
        </Button>
      </div>
    );
  if (taking)
    return (
      <div className={clsx(styles.strip, parts.muted)} role="status">
        <Spinner size={14} />
        <span className={styles.text}>{tx`Waiting until the API has ${taking}…`}</span>
      </div>
    );
  if (!shown)
    return (
      <div className={clsx(styles.strip, parts.muted)} role="status">
        <Icon name="refresh" size={16} />
        <span className={styles.text}>
          {elsewhere
            ? tx("Sends again when you save. The API was started outside the IDE, so it has to reload by itself.")
            : tx("Sends again when you save a change to the code.")}
        </span>
      </div>
    );
  const took = shown.ms < 1000 ? formatMs(shown.ms) : `${(shown.ms / 1000).toFixed(1)} s`;
  return (
    <div className={styles.strip} role="status">
      <Icon name={shown.how ? "refresh" : "warning"} size={16} />
      <span className={clsx(styles.text, styles.sent, parts.ellipsis)}>
        {shown.how ? tx`Sent again after ${shown.file}` : shown.file}
      </span>
      <span className={styles.note}>
        {shown.how === "restarted"
          ? tx`restarted in ${took}`
          : shown.how === "reloaded"
            ? tx`reloaded in ${took}`
            : shown.what}
      </span>
    </div>
  );
}

export function LoopHistory({
  log,
  shown,
  method,
  onPick,
}: {
  log: readonly Resent[];
  shown: Resent | null;
  method: string;
  onPick: (r: Resent) => void;
}) {
  return (
    <section className={styles.history}>
      {log.length > 0 && (
        <>
          <div className={styles.title}>
            <T>Since you turned this on</T>
          </div>
          {log.map((r) => (
            <button
              key={r.at}
              type="button"
              className={styles.row}
              aria-pressed={r === shown}
              disabled={!r.sent}
              title={r.file}
              onClick={() => onPick(r)}
            >
              <span className={styles.time}>{new Date(r.at).toLocaleTimeString([], { hour12: false })}</span>
              <span className={styles.what}>{r.what}</span>
              {r.status !== null && <span className={styles.time}>{r.status}</span>}
            </button>
          ))}
        </>
      )}
      <div className={styles.foot}>
        {repeatsByItself(method) ? (
          <T>Only requests that read data repeat by themselves. Others ask first.</T>
        ) : (
          <T>This request changes data, so it asks before it is sent again.</T>
        )}
      </div>
    </section>
  );
}

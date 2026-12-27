/**
 * A pipeline step's log read in pages: the tail first, earlier pages as the person scrolls up (or
 * asks), only the lines in sight drawn, and a running step's new lines joined on Read Again.
 */
import clsx from "clsx";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import { Button, Spinner } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { readError } from "../api";
import { count as compact } from "../pages/numbers";
import { adoOps } from "./api";
import { earlierRange, fromPage, lineKind, mergeTail, prepend, withoutStamp, type LogBuffer } from "./logPages";
import styles from "./ops.module.css";

const LINE_PX = 18;
/** Earlier lines are read when the view comes this close to the top. */
const NEAR_TOP_PX = 4 * LINE_PX;
const QUOTED_LINES = 80;

export function PagedLog({
  org,
  project,
  run,
  logId,
  name,
  running,
}: {
  org: string;
  project: string;
  run: number;
  logId: number;
  /** The step's name. */
  name: string;
  running: boolean;
}) {
  const tx = useTx();
  const [buf, setBuf] = useState<LogBuffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** Lines put in front by the last earlier page, to keep the view where it was. */
  const added = useRef(0);
  const atEnd = useRef(true);
  const key = `${org}/${project}/${run}/${logId}`;

  const readTail = useCallback(
    (into: LogBuffer | null) => {
      let current = true;
      setBusy(true);
      adoOps.logPage(org, project, run, logId).then(
        (page) => {
          if (!current) return;
          setBuf(into ? mergeTail(into, page) : fromPage(page));
          setError(null);
          setBusy(false);
        },
        (e: unknown) => {
          if (!current) return;
          setError(readError(e));
          setBusy(false);
        },
      );
      return () => {
        current = false;
      };
    },
    [org, project, run, logId],
  );

  useEffect(() => {
    setBuf(null);
    atEnd.current = true;
    return readTail(null);
  }, [key, readTail]);

  const range = buf ? earlierRange(buf) : null;
  const head = range ? 1 : 0;
  const rows = (buf?.lines.length ?? 0) + head;
  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LINE_PX,
    overscan: 24,
  });

  const readEarlier = useCallback(() => {
    if (!buf || !range || earlier) return;
    setEarlier(true);
    adoOps.logPage(org, project, run, logId, range.start, range.end).then(
      (page) => {
        setBuf((was) => {
          if (!was) return was;
          const next = prepend(was, page);
          added.current = next.lines.length - was.lines.length;
          return next;
        });
        setEarlier(false);
      },
      (e: unknown) => {
        setError(readError(e));
        setEarlier(false);
      },
    );
  }, [buf, range, earlier, org, project, run, logId]);

  // The tail shows first, and stays in sight while new lines come if the view was at the end.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !buf) return;
    if (added.current > 0) {
      el.scrollTop += added.current * LINE_PX;
      added.current = 0;
    } else if (atEnd.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [buf]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < LINE_PX * 2;
    if (el.scrollTop < NEAR_TOP_PX && range) readEarlier();
  };

  const ask = () =>
    askLeadAbout({
      label: tx`Log of ${name} in run ${run}`,
      text: (buf?.lines ?? []).slice(-QUOTED_LINES).map(withoutStamp).join("\n"),
    });

  const last = buf ? buf.first + buf.lines.length - 1 : 0;
  return (
    <div className={styles.log}>
      <div className={styles.toolbar}>
        <span className={styles.muted}>
          {buf && buf.lines.length > 0
            ? buf.counted
              ? tx`Lines ${compact(buf.first)}–${compact(last)} of ${compact(buf.total)}`
              : tx`The last ${compact(buf.lines.length)} lines`
            : ""}
        </span>
        <span className={styles.grow} />
        {(busy || earlier) && <Spinner size={14} />}
        <Button size="small" variant="ghost" disabled={!buf?.lines.length} onClick={ask}>
          Ask the Lead about this log
        </Button>
        {running && (
          <Button size="small" variant="ghost" icon="refresh" disabled={busy} onClick={() => readTail(buf)}>
            Read Again
          </Button>
        )}
      </div>
      {error && (
        <p className={styles.danger} role="status">
          {tx`The log could not be read: ${error}`}
        </p>
      )}
      <div
        ref={scrollRef}
        className={styles.logScroll}
        tabIndex={0}
        role="log"
        aria-label={tx`Log of ${name}`}
        onScroll={onScroll}
      >
        {buf === null ? (
          !error && <p className={styles.logEdge}>{tx("Reading the log…")}</p>
        ) : !buf.lines.length ? (
          <p className={styles.logEdge}>{tx("The log is empty.")}</p>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((item) => {
              if (head && item.index === 0)
                return (
                  <div
                    key="earlier"
                    className={styles.logLine}
                    style={{ top: item.start, height: LINE_PX, lineHeight: `${LINE_PX}px` }}
                  >
                    <button type="button" className={styles.linkButton} disabled={earlier} onClick={readEarlier}>
                      {earlier
                        ? tx("Reading earlier lines…")
                        : tx`Read lines ${compact(range!.start)}–${compact(range!.end)}`}
                    </button>
                  </div>
                );
              const at = item.index - head;
              const line = buf.lines[at] ?? "";
              return (
                <div
                  key={buf.first + at}
                  className={clsx(styles.logLine, styles[`log-${lineKind(line)}`])}
                  style={{ top: item.start, height: LINE_PX, lineHeight: `${LINE_PX}px` }}
                >
                  <span className={styles.logNumber}>{buf.first + at}</span>
                  <span className={styles.logText}>{withoutStamp(line)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

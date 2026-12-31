/**
 * A container app's console and system logs as they arrive, from the Log Analytics workspace of its
 * environment: asked every 5 seconds from where the last batch ended, only while the card shows, the
 * window is in front and nobody paused it. Keeps the newest 5,000 lines; the filter and the system
 * switch replay those, a revision or replica picked reads again from Azure.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AzLogLine, AzLogSetup, AzReplica } from "@/platform/ipc";
import { Button, IconButton, Select } from "@/ui";
import { LogPane, type LogLine } from "@/ui/LogPane";
import { usePaneShown } from "@/workbench/contributions";
import { clock } from "../../shared/format";
import { readError } from "../api";
import { FilterBox, useListFilter } from "../band/ListTools";
import { askFirst } from "../parts/Confirm";
import type { AppTarget } from "../plans";
import { Card, Nothing } from "../pages/ResourceFrame";
import { useAzure } from "../store";
import { resources } from "./api";
import {
  appendRing,
  CATCH_UP_MS,
  isError,
  lineText,
  MAX_LOG_LINES,
  newLines,
  passes,
  POLL_MS,
  type LogFilter,
} from "./logLines";
import { containerLogsFollow } from "./plans";
import styles from "./resources.module.css";

const ALL = "*";
/** After a failed read, and while the workspace is not set up, ask less often. */
const RETRY_MS = 30_000;
const NOT_SET_UP_MS = 60_000;
const FILTER_DELAY_MS = 250;
const HIDE_SYSTEM = "hideSystem";

interface Status {
  setup: AzLogSetup | null;
  error: string | null;
  readAt: number | null;
  errors: number;
  since: string | null;
  lines: number;
}

const START: Status = { setup: null, error: null, readAt: null, errors: 0, since: null, lines: 0 };

function useVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

/** Mount with `key={env + name}`: another app starts a new stream. */
export function LogStream({
  env,
  name,
  target,
  replicas,
  prod,
}: {
  env: string;
  name: string;
  target: AppTarget | null;
  replicas: readonly AzReplica[];
  prod: boolean;
}) {
  const tx = useTx();
  const shown = usePaneShown();
  const visible = useVisible();
  const viewPaused = useAzure((s) => s.paused);
  const [paused, setPaused] = useState(false);
  const [revision, setRevision] = useState<string | null>(null);
  const [replica, setReplica] = useState<string | null>(null);
  const [filterText, setFilterText] = useListFilter(`app-logs:${env}:${name}`);
  const [applied, setApplied] = useState(filterText);
  const [status, setStatus] = useState<Status>(START);
  const [round, setRound] = useState(0);
  const ring = useRef<AzLogLine[]>([]);
  const cursor = useRef<string | null>(null);
  const lastRead = useRef(0);
  const listeners = useRef(new Set<(lines: readonly AzLogLine[]) => void>());

  useEffect(() => {
    const timer = setTimeout(() => setApplied(filterText), FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filterText]);

  const running = shown && visible && !paused && !viewPaused;

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      lastRead.current = Date.now();
      let wait = POLL_MS;
      try {
        const batch = await resources.appLogs(env, name, cursor.current, revision, replica);
        if (stopped) return;
        const fresh = newLines(ring.current, batch.lines);
        ring.current = appendRing(ring.current, fresh);
        if (batch.cursor) cursor.current = batch.cursor;
        for (const listener of listeners.current) listener(fresh);
        const all = ring.current;
        setStatus({
          setup: batch.setup,
          error: null,
          readAt: Date.now(),
          errors: all.filter(isError).length,
          since: all[0]?.at ?? null,
          lines: all.length,
        });
        wait = batch.setup.kind === "notSetUp" ? NOT_SET_UP_MS : batch.more ? CATCH_UP_MS : POLL_MS;
      } catch (e) {
        if (stopped) return;
        setStatus((s) => ({ ...s, error: readError(e) }));
        wait = RETRY_MS;
      }
      timer = setTimeout(() => void tick(), wait);
    };
    // Coming back after a pause asks at once, but never sooner than 5 seconds after the last read.
    timer = setTimeout(() => void tick(), Math.max(0, POLL_MS - (Date.now() - lastRead.current)));
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running, env, name, revision, replica, round]);

  /** A new revision or replica reads again from the newest lines. */
  const restart = (nextRevision: string | null, nextReplica: string | null) => {
    ring.current = [];
    cursor.current = null;
    lastRead.current = 0;
    setStatus((s) => ({ ...START, setup: s.setup }));
    setRevision(nextRevision);
    setReplica(nextReplica);
    setRound((r) => r + 1);
  };

  const revisions = [...new Set(replicas.map((r) => r.revision))].sort();
  const replicaChoices = replicas.filter((r) => !revision || r.revision === revision);
  const withReplica = !replica && replicas.length > 1;

  const start = useCallback(
    (onLine: (l: LogLine) => void, _onError: (message: string) => void, on: ReadonlySet<string>) => {
      const filter: LogFilter = { text: applied, console: true, system: !on.has(HIDE_SYSTEM) };
      const emit = (lines: readonly AzLogLine[]) => {
        for (const line of lines)
          if (passes(line, filter))
            onLine({
              stderr: line.stream === "stderr" || (line.source === "system" && line.level === "error"),
              text: lineText(line, withReplica),
            });
      };
      emit(ring.current);
      const all = listeners.current;
      all.add(emit);
      return () => {
        all.delete(emit);
      };
    },
    [applied, withReplica],
  );

  const follow = () => {
    if (!target) return;
    void askFirst(containerLogsFollow(target, { revision, replica, system: false }, 100), { prod });
  };

  const setup = status.setup;
  const sub =
    setup?.kind === "ready"
      ? tx("from Log Analytics, new lines every 5 seconds")
      : tx("console and system logs, from Log Analytics");
  const stateLine = viewPaused
    ? tx("The view is paused.")
    : paused
      ? tx("Paused. New lines wait in Azure until you resume.")
      : !visible || !shown
        ? tx("Stopped while nobody looks at it.")
        : status.readAt !== null
          ? tx`Read ${clock(status.readAt)}`
          : tx("Reading the logs…");

  return (
    <Card
      title={tx("Logs")}
      sub={sub}
      actions={
        <Button size="small" variant="ghost" icon="terminal" disabled={!target} onClick={follow}>
          Follow in Terminal…
        </Button>
      }
    >
      <div className={styles.tools}>
        <FilterBox value={filterText} onChange={setFilterText} label={tx("Filter the lines")} />
        {revisions.length > 1 && (
          <Select
            className={styles.select}
            aria-label={tx("Revision")}
            value={revision ?? ALL}
            onChange={(v) => restart(v === ALL ? null : v, null)}
            options={[
              { value: ALL, label: "All revisions" },
              ...revisions.map((r) => ({ value: r, label: r, verbatim: true })),
            ]}
          />
        )}
        {replicaChoices.length > 1 && (
          <Select
            className={styles.select}
            aria-label={tx("Replica")}
            value={replica ?? ALL}
            onChange={(v) => restart(revision, v === ALL ? null : v)}
            options={[
              { value: ALL, label: "All replicas" },
              ...replicaChoices.map((r) => ({ value: r.name, label: r.name, verbatim: true })),
            ]}
          />
        )}
      </div>
      {setup?.kind === "notSetUp" ? (
        <Nothing>{tx`These logs cannot be read here: ${setup.reason}`}</Nothing>
      ) : (
        <div className={styles.logs}>
          <LogPane
            sourceKey={`${round}\u0000${applied}\u0000${withReplica}`}
            live={running}
            ariaLabel={tx`Logs of ${name}`}
            toggles={[{ id: HIDE_SYSTEM, label: "Hide System Events" }]}
            start={start}
            actions={
              <IconButton
                icon={paused ? "resume" : "pause"}
                size="small"
                title={paused ? "Resume" : "Pause"}
                pressed={paused}
                onClick={() => setPaused(!paused)}
              />
            }
          />
        </div>
      )}
      <div className={styles.logFoot} role="status">
        <span>{stateLine}</span>
        {status.since && status.errors > 0 && (
          <span className={styles.bad}>
            {status.errors === 1
              ? tx`One error since ${clock(Date.parse(status.since))}`
              : tx`${status.errors} errors since ${clock(Date.parse(status.since))}`}
          </span>
        )}
        {status.lines >= MAX_LOG_LINES && <span>{tx("The newest 5,000 lines are kept.")}</span>}
        {status.error && <span className={styles.bad}>{status.error}</span>}
      </div>
    </Card>
  );
}

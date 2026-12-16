/** In the Debug window: which step of which flow is held, and what the server logged for that request alone. */
import { tx } from "@/platform/i18n";
import { basename } from "@/platform/project";
import { editorService, useDebugRunSessions } from "@/workbench/contributions";
import { Button, Icon, T } from "@/ui";
import { SqlText } from "@/ui/SqlText";
import { failed } from "../create";
import { debugAgain, requestLog, stopDebugging, useDebugging } from "../debug";
import { openFlow } from "../open";
import { webConfig } from "../project";
import { ownSteps, useRuns } from "../runs";
import { useOpenTrace } from "../trace";
import { parts } from "./Parts";
import styles from "./Debug.module.css";

export function DebugNotice({
  configId,
  paused,
  at: frame,
  showConsole,
}: {
  configId: string | null;
  paused: boolean;
  at: { path: string; line: number } | null;
  showConsole: () => void;
}) {
  const now = useDebugging((s) => s.now);
  const run = useRuns((s) => s.runs.find((r) => r.info.file === now?.path && r.info.only === null && !r.done));
  useDebugRunSessions((s) => s.sessions);
  const id = now ? (run?.traces.at(-1) ?? null) : null;
  const trace = useOpenTrace(id);
  if (!now || configId !== webConfig()?.id) return null;
  const at = run?.current == null ? now.step : Math.max(0, ownSteps(run).indexOf(run.current));
  const lines = requestLog(trace);
  return (
    <section className={styles.notice} aria-label={tx("Debugging a flow")} data-api-debug-notice>
      <div className={styles.noticeHead}>
        <Icon name="api-flow" size={16} className={parts.muted} />
        <button type="button" className={styles.link} onClick={() => openFlow(now.path, { step: at })}>
          {paused ? tx`Paused by step ${at + 1} of “${now.title}”` : tx`Running step ${at + 1} of “${now.title}”`}
        </button>
        <Button size="small" onClick={() => stopDebugging(now.path)}>
          Stop
        </Button>
        <Button size="small" onClick={() => void debugAgain().catch(failed("Debug This Step"))}>
          Send Again
        </Button>
      </div>
      {(lines.length > 0 || paused) && (
        <>
          <div className={styles.noticeHead}>
            <span className={styles.name}>
              <T>Server log, this request only</T>
            </span>
            {id && <span className={parts.muted}>{tx`trace ${id.slice(0, 8)}`}</span>}
            <Button size="small" variant="ghost" onClick={showConsole}>
              Show All Requests
            </Button>
          </div>
          <div className={styles.noticeLog}>
            {lines.map((l, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- a log only grows, and lines repeat
              <div key={i} className={parts.logLine}>
                <span className={parts.logTime}>{l.time}</span>
                <span className={parts.logText}>{l.sql ? <SqlText sql={l.text} /> : l.text}</span>
                {l.ms !== null && <span className={parts.muted}>{tx`${l.ms} ms`}</span>}
              </div>
            ))}
            {paused && frame && (
              <div className={parts.logLine}>
                <span className={parts.logTime} />
                <button
                  type="button"
                  className={styles.link}
                  onClick={() =>
                    void editorService().openFile(frame.path, { selection: { line: frame.line, col: 0 }, focus: true })
                  }
                >
                  {tx`Paused at ${`${basename(frame.path)}:${frame.line + 1}`}`}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

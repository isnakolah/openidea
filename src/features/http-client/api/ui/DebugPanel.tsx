/** On top of the Endpoints window while a step is debugged: where its flow is and what the request went through. */
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { editorService, useDebugRunSessions } from "@/workbench/contributions";
import { Icon, IconButton, T } from "@/ui";
import { formatMs } from "../../format";
import { stopDebugging, useDebugging } from "../debug";
import { openFlow } from "../open";
import { debugSession, useApi } from "../project";
import { useRuns } from "../runs";
import { Method, parts } from "./Parts";
import styles from "./Debug.module.css";

const showRow = (row: HTMLElement | null) => row?.scrollIntoView?.({ block: "nearest" });

export function DebugPanel() {
  const now = useDebugging((s) => s.now);
  const runs = useRuns((s) => s.runs);
  useDebugRunSessions((s) => s.sessions);
  const file = useApi((s) => s.flows.find((f) => f.path === now?.path));
  if (!now) return null;
  const run = runs.find((r) => r.info.file === now.path && r.info.only === null);
  const session = debugSession();
  const paused = !!session?.paused;
  const steps = file?.flow.steps ?? [];
  const own = run ? run.info.steps.flatMap((s, i) => (s.neededBy === null ? [i] : [])) : [];
  // Held earlier or elsewhere, by a breakpoint of the user's: this request hasn't come yet.
  const here = paused && run?.current != null && own.indexOf(run.current) === now.step;
  return (
    <section className={styles.panel} aria-label={tx("Debugging a flow")} data-api-debug>
      <div className={styles.head}>
        <button type="button" className={styles.title} onClick={() => openFlow(now.path, { step: now.step })}>
          {now.title}
        </button>
        {paused && <IconButton icon="resume" size="small" title="Resume" onClick={() => session?.resume()} />}
        <IconButton icon="stop" size="small" title="Stop" onClick={() => stopDebugging(now.path)} />
      </div>
      <ol className={styles.steps}>
        {steps.map((s, i) => {
          const index = own[i] ?? -1;
          const result = run?.results[index];
          const current = run?.current === index && index >= 0;
          const held = current && paused;
          return (
            <li
              // oxlint-disable-next-line react/no-array-index-key -- the steps of a run never move
              key={i}
              ref={current ? showRow : undefined}
              className={clsx(styles.step, current && styles.on)}
              aria-current={current ? "step" : undefined}
            >
              <span className={styles.number}>{i + 1}</span>
              <Method method={s.method} className={styles.verb} />
              <span className={styles.name}>{s.title}</span>
              <span className={parts.muted}>
                {held ? tx("paused") : result?.status != null ? formatMs(result.totalMs) : ""}
              </span>
              {held ? (
                <span className={styles.stop} />
              ) : result ? (
                <Icon
                  name={result.state === "passed" ? "check" : "test-failed"}
                  size={16}
                  className={result.state === "passed" ? parts.ok : parts.bad}
                />
              ) : (
                <span className={styles.waiting} />
              )}
            </li>
          );
        })}
      </ol>
      {now.through.length > 0 && (
        <div className={styles.through}>
          <b>
            <T>This request went through</T>
          </b>
          {now.through.map((t, i) => (
            <div key={`${t.path}:${t.line}:${t.label}`} className={styles.step}>
              <Icon
                name={t.filter ? "filter" : i === 0 && now.through.length > 1 ? "toolwindow-endpoints" : "api-flow"}
                size={16}
                className={parts.muted}
              />
              <button
                type="button"
                className={styles.link}
                title={t.path}
                onClick={() =>
                  void editorService().openFile(t.path, { selection: { line: t.line, col: 0 }, focus: true })
                }
              >
                {t.label}
              </button>
              <span className={parts.muted}>
                {here && t.filter ? tx("passed") : here && i === now.through.length - 1 ? tx("paused") : t.role}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className={styles.note}>
        <T>The flow waits while you debug; it won’t time out.</T>
      </p>
    </section>
  );
}

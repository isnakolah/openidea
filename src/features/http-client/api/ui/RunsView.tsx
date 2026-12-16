/** The Run window of flows: every flow and test on the left, the picked run as a waterfall on the right. */
import { useMemo, useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { editorService } from "@/workbench/contributions";
import { Button, EmptyState, Icon, IconButton, SplitGroup, SplitHandle, SplitPanel, T } from "@/ui";
import { formatMs } from "../../format";
import { runContext } from "../claude";
import { endpointOf, goneSteps } from "../cover";
import { openFlow, openRequest, selectStep, useShownRun } from "../open";
import { entries, useApi } from "../project";
import { lastResult, stepName, stopRun, unreached, useRuns, type Run } from "../runs";
import { runFlow, runAllFlows, stopAllFlows } from "../send";
import { hostLabel } from "../setup";
import { runTest, useFlowTests } from "../saveTest";
import { useTraces, type Trace } from "../trace";
import { asText, bars, details, runTotal, signInMs, startStep, ticks, type Span } from "../waterfall";
import { Answers, AskClaude, Method, parts, showAskMenu, useStateFor, type Asking } from "./Parts";
import styles from "./Runs.module.css";

const spanClass: Record<Span["kind"], string | undefined> = { api: styles.api, sql: styles.sql, signIn: styles.signIn };

/** What a bar says when pointed at. */
function spanText(kind: Span["kind"], from: number, to: number): string {
  const what = kind === "sql" ? "SQL" : kind === "signIn" ? tx("Signing in") : tx("API code");
  return tx`${what}, ${formatMs(to - from)}, from ${formatMs(from)}`;
}

function Waterfall({ run }: { run: Run }) {
  const traces = useTraces((s) => s.byId);
  const traceOf = (id: string | null): Trace | null => (id ? (traces[id] ?? null) : null);
  const [picked, setPicked] = useStateFor<number | null>(run.info.id, null);
  const [text, setText] = useState(false);
  const on = picked ?? startStep(run);
  const all = bars(run, traceOf);
  const total = runTotal(run);
  const marks = ticks(total);
  const end = marks.at(-1) || 1;
  const left = (ms: number) => `${(Math.max(0, ms) / end) * 100}%`;
  const width = (from: number, to: number) => `max(2px, calc(${((to - from) / end) * 100}% - 2px))`;
  const signing = signInMs(run);
  const hasSignIn = all.some((b) => b.spans.some((s) => s.kind === "signIn"));
  const select = (step: number) => {
    setPicked(step);
    const info = run.info.steps[step]!;
    if (run.info.file && info.file === run.info.file) selectStep(run.info.file, info.request);
  };
  const open = (step: number) => {
    const info = run.info.steps[step]!;
    if (run.info.only === null && run.info.file) return openFlow(run.info.file, { step: info.request });
    const e = endpointOf(entries(), info.method, info.url);
    if (e) openRequest(e);
  };
  const lines = (step: number) => {
    const info = run.info.steps[step]!;
    const e = endpointOf(entries(), info.method, info.url);
    return details(
      run,
      step,
      traceOf(run.results[step]?.traceId ?? null),
      e ? e.methodName || e.handler || e.url : null,
    );
  };
  const asking = (step: number): Asking => ({
    place: `run:${run.info.id}`,
    about: tx("this run"),
    hint: tx("With every request’s timing and its queries, the runs before it, and the selected one in full."),
    context: () => runContext(run, step),
    actions: [
      { label: "What Takes So Long?", to: "here", prompt: "What takes the most time in this run, and why?" },
      {
        label: "Make It Faster",
        to: "chat",
        prompt:
          "Make the slowest request of this run faster without changing its answer, then run it again and compare.",
      },
    ],
  });
  return (
    <div className={styles.fall}>
      <div className={styles.fallHead}>
        <b className={parts.ellipsis}>{run.info.title}</b>
        <span className={styles.note}>
          {signing > 1 ? tx`${formatMs(total)}, ${formatMs(signing)} of them signing in` : formatMs(total)}
          {run.info.agent && <>, {tx("sent by an agent")}</>}
        </span>
        <span className={parts.spacer} />
        <span className={styles.legend}>
          <i className={styles.api} /> <T>API code</T>
        </span>
        <span className={styles.legend}>
          <i className={styles.sql} /> SQL
        </span>
        {hasSignIn && (
          <span className={styles.legend}>
            <i className={styles.signIn} /> <T>Signing in</T>
          </span>
        )}
        <AskClaude {...asking(on)} />
        <IconButton
          icon="list"
          size="small"
          title={text ? "Show as Waterfall" : "Show as Text"}
          pressed={text}
          onClick={() => setText(!text)}
        />
      </div>
      <Answers place={`run:${run.info.id}`} />
      {text ? (
        <div className={styles.asText}>
          <pre tabIndex={0}>{asText(run, traceOf)}</pre>
          <Button size="small" icon="copy" onClick={() => void writeClipboardText(asText(run, traceOf))}>
            Copy
          </Button>
        </div>
      ) : (
        <div className={styles.rows} role="listbox" aria-label={run.info.title}>
          <div className={styles.axis} aria-hidden>
            <span />
            <span className={styles.track}>
              {marks.map((m, i) => (
                <span
                  key={m}
                  className={clsx(styles.mark, i === marks.length - 1 && styles.markLast)}
                  style={{ left: left(m) }}
                >
                  {i === marks.length - 1 ? formatMs(m) : m}
                </span>
              ))}
            </span>
            <span />
          </div>
          {run.info.steps.map((s, step) => {
            const result = run.results[step];
            const bar = all.find((b) => b.step === step);
            const live = run.current === step;
            return (
              // oxlint-disable-next-line react/no-array-index-key -- the steps of a run never move
              <div key={step}>
                <button
                  type="button"
                  role="option"
                  aria-selected={step === on}
                  className={clsx(styles.row, step === on && styles.on)}
                  onClick={() => select(step)}
                  onDoubleClick={() => open(step)}
                  onContextMenu={(e) => {
                    select(step);
                    showAskMenu(e, asking(step), [
                      { id: "open", label: "Open", icon: "api-flow", run: () => open(step) },
                      {
                        id: "copy",
                        label: "Copy as Text",
                        icon: "copy",
                        run: () => void writeClipboardText(asText(run, traceOf)),
                      },
                    ]);
                  }}
                >
                  <span className={styles.label} title={`${s.method} ${s.url}`}>
                    <Icon
                      name={
                        live
                          ? "run"
                          : result?.state === "passed"
                            ? "check"
                            : result?.state === "failed" && !unreached(result)
                              ? "test-failed"
                              : "api-uncovered"
                      }
                      size={16}
                      className={
                        result?.state === "passed" ? parts.ok : result?.state === "failed" ? parts.bad : parts.muted
                      }
                    />
                    <span className={parts.ellipsis}>{stepName(s)}</span>
                  </span>
                  <span className={styles.track}>
                    {marks.map((m) => (
                      <i key={m} className={styles.grid} style={{ left: left(m) }} />
                    ))}
                    {bar?.spans.map((x) => (
                      <i
                        key={x.from}
                        className={clsx(styles.bar, spanClass[x.kind])}
                        style={{ left: left(x.from), width: width(x.from, x.to) }}
                        title={spanText(x.kind, x.from, x.to)}
                      />
                    ))}
                  </span>
                  <span className={styles.ms}>
                    {result ? (result.status === null ? tx("not sent") : formatMs(result.totalMs)) : live ? "…" : ""}
                  </span>
                </button>
                {step === on &&
                  lines(step).map((d, i) => (
                    // oxlint-disable-next-line react/no-array-index-key -- a list that is replaced as a whole
                    <div key={i} className={clsx(styles.row, styles.detail)}>
                      <span className={clsx(styles.label, parts.mono)} title={d.label}>
                        <span className={parts.ellipsis}>{d.label}</span>
                      </span>
                      <span className={styles.track}>
                        {marks.map((m) => (
                          <i key={m} className={styles.grid} style={{ left: left(m) }} />
                        ))}
                        {d.at && (
                          <i
                            className={clsx(styles.bar, spanClass[d.kind])}
                            style={{ left: left(d.at.from), width: width(d.at.from, d.at.to) }}
                            title={spanText(d.kind, d.at.from, d.at.to)}
                          />
                        )}
                      </span>
                      <span className={styles.ms}>{formatMs(d.ms)}</span>
                    </div>
                  ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Group({
  title,
  note,
  state,
  children,
}: {
  title: string;
  note?: string;
  state: "passed" | "failed" | null;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" className={styles.group} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
        <span>{title}</span>
        <span className={clsx(styles.note, parts.ellipsis)}>{note}</span>
        <span className={parts.spacer} />
        {state && (
          <Icon
            name={state === "passed" ? "check" : "test-failed"}
            size={16}
            className={state === "passed" ? parts.ok : parts.bad}
          />
        )}
      </button>
      {open && children}
    </>
  );
}

export function RunsView() {
  const runs = useRuns((s) => s.runs);
  const results = useRuns((s) => s.flows);
  const sending = useRuns((s) => s.sending);
  const flows = useApi((s) => s.flows);
  const address = useApi((s) => s.address);
  const tests = useFlowTests();
  const asked = useShownRun((s) => s.id);
  const shown = runs.find((r) => r.info.id === asked) ?? runs[0] ?? null;
  const gone = useMemo(
    () => new Set(flows.filter((f) => goneSteps(f.flow, entries()).length).map((f) => f.path)),
    [flows],
  );
  const busy = flows.some((f) => sending[f.path] !== undefined);
  const singles = runs.filter((r) => r.info.only !== null || !flows.some((f) => f.path === r.info.file)).slice(0, 12);
  const list = flows.map((f) => ({
    f,
    run: runs.find((r) => r.info.file === f.path && r.info.only === null) ?? null,
    last: lastResult(results, f),
  }));
  const passed = list.filter((x) => x.last?.passed).length;
  const failedCount = list.filter((x) => x.last && !x.last.passed).length;
  const notRun = flows.length - passed - failedCount;
  const testList = Object.values(tests.byFlow);
  const testRuns = testList.map((t) => tests.runs[t.className]);
  const show = (id: string | undefined) => useShownRun.setState({ id: id ?? null });
  if (!runs.length && !flows.length)
    return (
      <EmptyState title="Nothing was sent yet">
        <T>Requests and flows you or Claude send show here, with what their time went into.</T>
      </EmptyState>
    );
  return (
    <div className={styles.view}>
      <div className={styles.tools}>
        <IconButton
          icon="rerun"
          size="small"
          title="Run All Flows"
          disabled={busy || !flows.length}
          onClick={() => void runAllFlows()}
        />
        <IconButton
          icon="stop"
          size="small"
          title="Stop"
          disabled={!Object.keys(sending).length}
          onClick={() => {
            stopAllFlows();
            for (const key of Object.keys(sending)) stopRun(key);
          }}
        />
        <span className={styles.note} role="status">
          {[
            passed ? tx`${passed} passed` : null,
            failedCount ? tx`${failedCount} failed` : null,
            notRun ? tx`${notRun} not run` : null,
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </div>
      <div className={styles.body}>
        <SplitGroup orientation="horizontal" storageKey="openidea.api.runs.split">
          <SplitPanel id="runs" minSize={180} defaultSize="30%">
            <div className={styles.list}>
              {flows.length > 0 && (
                <Group
                  title={tx("Flows, live API")}
                  note={hostLabel(address)}
                  state={failedCount ? "failed" : passed ? "passed" : null}
                >
                  {list.map(({ f, run, last }) => (
                    <button
                      key={f.path}
                      type="button"
                      className={clsx(styles.item, run && run === shown && styles.on)}
                      aria-pressed={!!run && run === shown}
                      onClick={() => (run ? show(run.info.id) : void runFlow(f.path).catch(() => undefined))}
                      onDoubleClick={() => openFlow(f.path)}
                      title={run ? undefined : tx("Run it")}
                    >
                      <Icon
                        name={
                          sending[f.path] !== undefined
                            ? "run"
                            : gone.has(f.path)
                              ? "warning"
                              : !last
                                ? "api-uncovered"
                                : last.passed
                                  ? "check"
                                  : "test-failed"
                        }
                        size={16}
                        className={
                          gone.has(f.path) ? parts.warn : !last ? parts.muted : last.passed ? parts.ok : parts.bad
                        }
                      />
                      <span className={styles.itemName}>{f.title}</span>
                      <span className={styles.note}>{last ? formatMs(last.totalMs) : tx("not run")}</span>
                    </button>
                  ))}
                </Group>
              )}
              {testList.length > 0 && (
                <Group
                  title={tx("Project tests, in process")}
                  state={
                    testRuns.some((r) => r && !r.running && !r.passed)
                      ? "failed"
                      : testRuns.some((r) => r?.passed)
                        ? "passed"
                        : null
                  }
                >
                  {testList.map((t) => {
                    const run = tests.runs[t.className];
                    return (
                      <button
                        key={t.path}
                        type="button"
                        className={styles.item}
                        title={run?.message ?? t.path}
                        onClick={() => void editorService().openFile(t.path, { focus: true })}
                        onDoubleClick={() => void runTest(t)}
                      >
                        <Icon
                          name={run?.running ? "run" : !run ? "api-uncovered" : run.passed ? "check" : "test-failed"}
                          size={16}
                          className={!run ? parts.muted : run.passed ? parts.ok : parts.bad}
                        />
                        <span className={styles.itemName}>{t.className}</span>
                        <span className={styles.note}>{run ? "" : tx("not run")}</span>
                      </button>
                    );
                  })}
                </Group>
              )}
              {singles.length > 0 && (
                <Group title={tx("Requests")} state={null}>
                  {singles.map((r) => {
                    // A flow that is being proven has no row of its own yet.
                    const flow = r.info.only === null;
                    const step = flow ? null : r.info.steps.at(-1);
                    const result = r.results.at(-1);
                    return (
                      <button
                        key={r.info.id}
                        type="button"
                        className={clsx(styles.item, r === shown && styles.on)}
                        aria-pressed={r === shown}
                        onClick={() => show(r.info.id)}
                      >
                        {r.info.agent ? (
                          <Icon name="agent-claude" size={16} label={tx("Sent by an agent")} />
                        ) : (
                          <Icon name="run" size={16} className={parts.muted} />
                        )}
                        {step ? (
                          <Method method={step.method} />
                        ) : (
                          <Icon name="api-flow" size={16} className={parts.muted} />
                        )}
                        <span className={styles.itemName}>{step ? stepName(step) : r.info.title}</span>
                        <span className={styles.note}>
                          {!flow ? (result?.status ?? "") : r.done ? (r.passed ? tx("passed") : tx("failed")) : "…"}
                        </span>
                      </button>
                    );
                  })}
                </Group>
              )}
            </div>
          </SplitPanel>
          <SplitHandle />
          <SplitPanel id="waterfall" minSize={260}>
            {shown ? <Waterfall run={shown} /> : <EmptyState title="Run a flow to see where its time goes" />}
          </SplitPanel>
        </SplitGroup>
      </div>
    </div>
  );
}

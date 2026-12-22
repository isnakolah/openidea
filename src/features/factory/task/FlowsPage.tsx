/** The API flows that prove a task: their steps, what each sent, got and caused, and where to go from it. */
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { highlightTokens } from "@/editor/lsp/markdown";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, isTauri, type CheckState, type TaskDetail, type TaskFlow } from "@/platform/ipc";
import { formatBinding, isMacHost } from "@/platform/keymap";
import { changesOf, type TableChange } from "@/platform/serverLog";
import { Button, EmptyState, Icon, listNavigate, Select, Spinner, SqlText, tooltipAttrs } from "@/ui";
import { tokenSpans, type SourceToken } from "@/ui/tokenSpans";
import { factoryClient } from "../client";
import { clock } from "../shared/format";
import { FileLabel } from "../shared/FileLabel";
import { personLabel } from "../shared/ui";
import { askKey, useFlowAsks } from "./flowActions";
import { useFlowRuns, type LiveRun } from "./flowRuns";
import {
  chosenFlow,
  coveredBy,
  failedStep,
  flowsOf,
  logOf,
  mismatchOf,
  queriesIn,
  requestText,
  responseText,
  routeOf,
  rowsQuery,
  sentText,
  sqlText,
  stepViews,
  summaryOf,
  testClock,
  timeline,
  type FlowRunData,
  type FlowStepView,
  type FlowSummary,
  type TimeBar,
} from "./flows";
import { useRead } from "./proof";
import { useTaskSubViewAt } from "./taskViews";
import styles from "./Flows.module.css";

const ICONS: Record<CheckState, { icon: string; look?: string; word: string }> = {
  passed: { icon: "check", look: styles.ok, word: "passed" },
  failed: { icon: "test-failed", look: styles.bad, word: "failed" },
  running: { icon: "", word: "running" },
  notRun: { icon: "step-pending", look: styles.faint, word: "not run" },
  noRunner: { icon: "warning", word: "cannot run here" },
};

function StateIcon({ state }: { state: CheckState }) {
  const { icon, look, word } = ICONS[state];
  const text = useTx()(word);
  return (
    <span className={clsx(styles.state, look)} role="img" aria-label={text}>
      {state === "running" ? <Spinner size={14} /> : <Icon name={icon} size={16} />}
    </span>
  );
}

const METHODS: Record<string, string | undefined> = {
  GET: styles.get,
  POST: styles.post,
  PUT: styles.put,
  PATCH: styles.put,
  DELETE: styles.delete,
};
const Method = ({ name }: { name: string }) => <span className={METHODS[name]}>{name}</span>;

const milliseconds = (ms: number) => `${Math.round(ms)} ms`;

const NO_RUNS: readonly LiveRun[] = [];

/** The runs made in this window that are newer than what the factory recorded. */
function useLiveRuns(detail: TaskDetail, flow: TaskFlow | null): readonly LiveRun[] {
  const runs = useFlowRuns((s) => (flow?.path ? (s.byPath[flow.path] ?? NO_RUNS) : NO_RUNS));
  const since = Math.max(flow?.run?.atMs ?? 0, detail.candidates.at(-1)?.atMs ?? 0);
  return useMemo(() => runs.filter((r) => r.startedMs > since), [runs, since]);
}

/** Text with line numbers, as the editor shows a file. */
function CodeBox({ text, language, label }: { text: string; language: string | null; label: string }) {
  const [colored, setColored] = useState<{ text: string; tokens: readonly SourceToken[] } | null>(null);
  useEffect(() => {
    let live = true;
    if (language && language !== "sql")
      highlightTokens(text, language).then(
        (tokens) => live && setColored({ text, tokens }),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [text, language]);
  const lines = text.split("\n").length;
  return (
    <div className={styles.code} role="group" aria-label={label} tabIndex={0}>
      <pre aria-hidden>{Array.from({ length: lines }, (_, i) => i + 1).join("\n")}</pre>
      <pre>
        {language === "sql" ? (
          <SqlText sql={text} />
        ) : (
          tokenSpans(text, 0, text.length, colored?.text === text ? colored.tokens : null)
        )}
      </pre>
    </div>
  );
}

function Section({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  const text = useTx()(title);
  return (
    <section aria-label={text}>
      <header className={styles.sectionHead}>
        <h3>{text}</h3>
        {side}
      </header>
      {children}
    </section>
  );
}

const Link = ({ children, onClick }: { children: string; onClick: () => void }) => (
  <button type="button" className={styles.link} onClick={onClick}>
    {useTx()(children)}
  </button>
);

function changeText({ table, kind, rows }: TableChange): string {
  if (rows === 1)
    return kind === "added"
      ? tx`1 row added to ${table}`
      : kind === "updated"
        ? tx`1 row changed in ${table}`
        : tx`1 row removed from ${table}`;
  return kind === "added"
    ? tx`${rows} rows added to ${table}`
    : kind === "updated"
      ? tx`${rows} rows changed in ${table}`
      : tx`${rows} rows removed from ${table}`;
}

const BARS: Record<TimeBar["kind"], string | undefined> = {
  signIn: styles.barSignIn,
  code: styles.barCode,
  sql: styles.barSql,
};
const LEVELS: Record<string, string | undefined> = { INFO: styles.info, WARN: styles.warn, ERROR: styles.bad };

/** What a step that was sent did. */
function StepRecord({ run, at, line }: { run: FlowRunData; at: number; line: number }) {
  const tx = useTx();
  const result = run.results[at];
  const exchange = run.exchanges[at] ?? null;
  const trace = run.traces[at] ?? null;
  const queries = useMemo(() => queriesIn(trace), [trace]);
  if (!result) return null;
  const mismatch = result.state === "failed" ? mismatchOf(result, exchange) : null;
  // What a step needs may be in another file, and there the line is another one.
  const own = run.steps[at]?.neededBy === null;
  const request = run.text !== null && own ? requestText(run.text, line) : exchange ? sentText(exchange.request) : null;
  const response = exchange?.response ? responseText(exchange.response.body) : null;
  const rows = rowsQuery(queries);
  const sql = sqlText(queries);
  const bars = timeline(result, trace, { signIn: tx("Sign-in"), api: tx("The API") });
  const log = logOf(trace);
  return (
    <>
      <Section title="Checks">
        {result.checks.length ? (
          <ul className={styles.checks}>
            {result.checks.map((c, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- two checks may have the same name
              <li key={`${c.name}:${i}`}>
                <StateIcon state={c.passed ? "passed" : "failed"} />
                <code>{c.name}</code>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.quiet}>{tx("This step checks nothing but that it is answered.")}</p>
        )}
        {[result.error, result.scriptError].map(
          (error) =>
            error && (
              <p key={error} className={clsx(styles.error, styles.bad)} role="alert">
                {error}
              </p>
            ),
        )}
        {mismatch && (
          <dl className={styles.mismatch}>
            <div className={styles.expected}>
              <dt>{tx("Expected")}</dt>
              <dd>{mismatch.expected}</dd>
            </div>
            <div className={styles.actual}>
              <dt>{tx("Actual")}</dt>
              <dd>{mismatch.actual}</dd>
            </div>
          </dl>
        )}
      </Section>
      {request !== null && (
        <Section title="Request">
          <CodeBox text={request} language="http" label={tx("Request")} />
        </Section>
      )}
      {response && (
        <Section title="Response">
          {response.text ? (
            <CodeBox text={response.text} language={response.json ? "json" : null} label={tx("Response")} />
          ) : (
            <p className={styles.quiet}>{tx("It answered without a body.")}</p>
          )}
          {exchange?.response?.truncated && (
            <p className={styles.quiet}>{tx("Only the beginning of the answer was kept.")}</p>
          )}
        </Section>
      )}
      {sql && (
        <Section
          title="SQL"
          side={
            <>
              <Link onClick={() => void executeAction("factory.flows.rows", { sql })}>Open in a Console</Link>
              {rows && <Link onClick={() => void executeAction("factory.flows.rows", { sql: rows })}>Show Rows</Link>}
            </>
          }
        >
          {changesOf(queries).map((c) => (
            <p key={`${c.kind}:${c.table}`} className={styles.change}>
              {changeText(c)}
            </p>
          ))}
          <CodeBox text={sql} language="sql" label={tx("SQL")} />
        </Section>
      )}
      {bars.length > 0 && (
        <Section
          title="Where the time went"
          side={<span className={styles.muted}>{milliseconds(result.totalMs ?? 0)}</span>}
        >
          <ul className={styles.bars}>
            {bars.map((b, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- the same statement may run twice
              <li key={i}>
                <span {...tooltipAttrs(b.name, undefined, true)}>{b.name}</span>
                <i aria-hidden>
                  <i
                    className={BARS[b.kind]}
                    style={{ left: `${b.from * 100}%`, width: `${Math.max(2, b.size * 100)}%` }}
                  />
                </i>
                <span>{milliseconds(b.ms)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {log.length > 0 && (
        <Section title="Server log">
          <ul className={styles.log}>
            {log.map((l, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- a line may be printed twice
              <li key={i}>
                <time>{timeOf(l.at)}</time>
                <span className={LEVELS[l.level]}>{l.level}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

const timeOf = (at: number) => {
  const d = new Date(at);
  return `${clock(at)}:${String(d.getSeconds()).padStart(2, "0")}.${String(d.getMilliseconds()).padStart(3, "0")}`;
};

function StepPane({
  detail,
  flow,
  steps,
  selected,
  env,
  loading,
}: {
  detail: TaskDetail;
  flow: TaskFlow;
  steps: readonly FlowStepView[];
  selected: number;
  env: string | null;
  /** What was recorded is being read. */
  loading: boolean;
}) {
  const tx = useTx();
  const step = steps[selected]!;
  const failed = failedStep(steps);
  const ref = { task: detail.card.id, file: flow.file, step: selected };
  const { run, at } = step;
  const result = run?.results[at] ?? null;
  const time = testClock(run?.exchanges[at] ?? null);
  const n = selected + 1;
  const act = (action: string, more: object = {}) => void executeAction(`factory.flows.${action}`, { ...ref, ...more });
  return (
    <div className={styles.pane}>
      <div className={styles.stepHead}>
        <h2>{`${n}. ${step.title}`}</h2>
        {result && (
          <>
            {result.status !== null && (
              <code className={clsx(styles.status, step.state === "failed" ? styles.bad : styles.ok)}>
                {`${result.status} ${result.statusText}`.trim()}
              </code>
            )}
            <code className={styles.meta}>
              {milliseconds(result.totalMs ?? 0)}
              {time && <span>{tx`clock ${time}`}</span>}
            </code>
          </>
        )}
      </div>
      <div className={styles.buttons}>
        <Button
          size="small"
          icon="rerun"
          disabled={!flow.path}
          onClick={() => act("run", { from: selected ? step.request : null, env })}
        >
          {tx`Rerun from Step ${n}`}
        </Button>
        <Button size="small" icon="debug" disabled={!flow.path} onClick={() => act("debug")}>
          Debug This Step
        </Button>
        <Button size="small" disabled={!flow.path} onClick={() => act("handler")}>
          Open Handler
        </Button>
        <Button size="small" icon="comment-add" onClick={() => act("ask")}>
          Ask the Team
        </Button>
      </div>
      {step.state === "running" ? (
        <p className={styles.quiet}>{tx("Waiting for the answer.")}</p>
      ) : !run && loading && step.state !== "notRun" ? (
        <Spinner />
      ) : !run ? (
        <p className={styles.quiet}>
          {failed !== null && failed < selected
            ? tx`Not run. The flow stopped at step ${failed + 1}.`
            : step.state === "notRun"
              ? tx("Not run yet")
              : tx("What this step sent and got is not on this computer.")}
        </p>
      ) : (
        <StepRecord run={run} at={at} line={step.line} />
      )}
    </div>
  );
}

function summaryText(s: FlowSummary, steps: number): string {
  switch (s.state) {
    case "running":
      return tx("Running");
    case "failed":
      return tx`Failed at step ${s.failedAt}`;
    case "passed":
      return tx`${s.passed} passed, ${milliseconds(s.ms)}`;
    case "partly":
      return tx`${s.passed} of ${steps} passed`;
    case "notRun":
      return tx("Not run yet");
  }
}

function Steps({
  steps,
  selected,
  onSelect,
}: {
  steps: readonly FlowStepView[];
  selected: number;
  onSelect: (step: number) => void;
}) {
  const tx = useTx();
  const list = useRef<HTMLOListElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const next = listNavigate(e.key, { items: steps, active: selected });
    if (next === null) return;
    e.preventDefault();
    onSelect(next);
    list.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  return (
    <ol ref={list} className={styles.steps} aria-label={tx("Steps")} onKeyDown={onKeyDown}>
      {steps.map((s, i) => (
        <li key={`${s.request}:${s.line}`}>
          <button
            type="button"
            className={clsx(styles.step, s.state === "notRun" && styles.dim)}
            aria-current={i === selected ? "step" : undefined}
            tabIndex={i === selected ? 0 : -1}
            onClick={() => onSelect(i)}
          >
            <StateIcon state={s.state} />
            <span className={styles.number}>{i + 1}</span>
            <span className={styles.name}>
              <span>{s.title}</span>
              <code>
                <Method name={s.method} /> {routeOf(s.url)}
              </code>
            </span>
            {s.status !== null && <code className={clsx(s.state === "failed" && styles.bad)}>{s.status}</code>}
            <span className={styles.time}>{s.ms === null ? "" : milliseconds(s.ms)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function Covered({ steps }: { steps: readonly FlowStepView[] }) {
  const tx = useTx();
  return (
    <section className={styles.covered} aria-label={tx("Endpoints it covers")}>
      <header className={styles.sectionHead}>
        <h3>{tx("Endpoints it covers")}</h3>
        <Link onClick={() => void executeAction("http.status")}>Endpoints</Link>
      </header>
      <ul>
        {coveredBy(steps).map((r) => (
          <li key={`${r.method} ${r.path}`}>
            <code className={styles.method}>
              <Method name={r.method} />
            </code>
            <code {...tooltipAttrs(r.path, undefined, true)}>{r.path}</code>
            <span className={styles.muted}>{r.steps === 1 ? tx("1 step") : tx`${r.steps} steps`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What stands in the way of the last run asked for here, or makes the recorded one say less. */
function Notice({
  detail,
  flow,
  live,
  unread,
}: {
  detail: TaskDetail;
  flow: TaskFlow;
  live: boolean;
  unread: string | null;
}) {
  const tx = useTx();
  const ref = { task: detail.card.id, file: flow.file };
  const asked = useFlowAsks((s) => s.byFlow[askKey(ref)]);
  if (asked?.state === "noApi")
    return (
      <div className={styles.notice} role="alert">
        <Icon name="warning" size={16} />
        <span>{tx("The API of this task isn't running, so the flow can't say anything about it.")}</span>
        <Button size="small" onClick={() => void executeAction("factory.flows.run", { ...ref, start: true })}>
          Start It and Run
        </Button>
      </div>
    );
  const text =
    asked?.state === "failed"
      ? tx`Can't run the flow: ${asked.why}`
      : unread !== null
        ? tx`Can't read what was recorded: ${unread}`
        : !flow.path
          ? tx("The flow's file is not on this computer.")
          : flow.run?.stale && !live
            ? flow.run.passed
              ? tx`It passed on try ${flow.run.candidate}. Nobody has run it on what was built since.`
              : tx`It failed on try ${flow.run.candidate}. Nobody has run it on what was built since.`
            : null;
  return text ? (
    <div className={styles.notice} role={asked?.state === "failed" ? "alert" : "status"}>
      <Icon name="info" size={16} />
      <span>{text}</span>
    </div>
  ) : null;
}

export function FlowsPage({ detail }: { detail: TaskDetail }) {
  const flows = flowsOf(detail);
  return flows.length ? (
    <Flows detail={detail} flows={flows} />
  ) : (
    <EmptyState title="No API flow proves this task">
      {tx("A check whose test is an .http file with steps shows here, with what every step sent and got.")}
    </EmptyState>
  );
}

function Flows({ detail, flows }: { detail: TaskDetail; flows: readonly TaskFlow[] }) {
  const tx = useTx();
  const asked = useTaskSubViewAt(detail.card.id);
  const [seen, setSeen] = useState(asked);
  const [picked, setPicked] = useState<{ flow?: string; step?: number; env?: string }>({});
  // A link into the view wins over what was picked before it.
  if (seen !== asked) {
    setSeen(asked);
    setPicked({});
  }
  const flow = flows.find((f) => f.file === picked.flow) ?? chosenFlow(flows, asked)!;
  const live = useLiveRuns(detail, flow);
  const digest = flow.run && !flow.run.stale ? flow.run.digest : null;
  const read = useRead(digest, () => factoryClient().flowRun(digest!));
  const recorded = useMemo((): FlowRunData | null => {
    if (!digest || read.state !== "ready") return null;
    const { text, result, exchanges, traces } = read.data;
    return { text, steps: result.run.steps, results: result.results, exchanges, traces, current: null, done: true };
  }, [digest, read]);
  const steps = useMemo(() => stepViews(flow, recorded, live), [flow, recorded, live]);
  const { path } = flow;
  const names = useRead(path && isTauri() ? path : null, () => call(commands.httpEnvironments(path, null)));
  const env = picked.env ?? flow.run?.env ?? null;
  const environments = [...new Set([...(env ? [env] : []), ...(names.state === "ready" ? names.data : [])])];
  const summary = summaryOf(steps);
  const own = picked.flow === undefined && asked?.step !== undefined ? asked.step : undefined;
  const selected = Math.min(picked.step ?? own ?? failedStep(steps) ?? 0, Math.max(steps.length - 1, 0));
  const mine = live.find((r) => r.agent === null);
  const by = mine
    ? tx`You, ${clock(mine.startedMs)}`
    : flow.run && !flow.run.stale
      ? tx`${personLabel(flow.run.by)}, ${clock(flow.run.atMs)}`
      : "";
  const run = () => void executeAction("factory.flows.run", { task: detail.card.id, file: flow.file, env });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || !path) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- ⌘↵ anywhere in the view runs the flow
    <div className={styles.view} onKeyDown={onKeyDown}>
      <div className={styles.toolbar} role="toolbar" aria-label={tx("Flow")}>
        <Icon name="api-flow" size={16} className={styles.muted} />
        <Select
          className={styles.select}
          aria-label="Flow"
          value={flow.file}
          options={flows.map((f) => ({ value: f.file, label: f.title, verbatim: true }))}
          onChange={(file) => setPicked((p) => ({ env: p.env, flow: file }))}
        />
        {environments.length > 0 && (
          <Select
            className={styles.select}
            aria-label="Environment"
            value={env}
            options={environments.map((name) => ({ value: name, label: name, verbatim: true }))}
            onChange={(name) => setPicked((p) => ({ ...p, env: name }))}
          />
        )}
        <Button
          size="small"
          icon="run"
          disabled={!path || summary.state === "running"}
          onClick={run}
          {...tooltipAttrs(tx("Run the flow"), formatBinding(isMacHost() ? "Meta+Enter" : "Ctrl+Enter"), true)}
        >
          Run
        </Button>
        <span className={clsx(styles.summary, summary.state === "failed" && styles.bad)} role="status">
          {summaryText(summary, steps.length)}
        </span>
        <span className={styles.by}>{by}</span>
        <FileLabel
          path={flow.file}
          title={tx("Open the flow's file")}
          onOpen={() =>
            void executeAction("factory.flows.openFile", { task: detail.card.id, file: flow.file, step: selected })
          }
        />
      </div>
      <Notice
        detail={detail}
        flow={flow}
        live={live.length > 0}
        unread={read.state === "failed" && digest ? read.why : null}
      />
      {steps.length > 0 && (
        <div className={styles.body}>
          <div className={styles.side}>
            <Steps
              steps={steps}
              selected={selected}
              onSelect={(step) => setPicked((p) => ({ ...p, flow: flow.file, step }))}
            />
            <Covered steps={steps} />
          </div>
          <StepPane
            detail={detail}
            flow={flow}
            steps={steps}
            selected={selected}
            env={env}
            loading={!!digest && read.state === "loading"}
          />
        </div>
      )}
    </div>
  );
}

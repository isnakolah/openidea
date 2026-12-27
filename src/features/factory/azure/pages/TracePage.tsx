/**
 * One request followed through every service it touched, as Application Insights recorded it: a
 * waterfall of its calls under the request that made them, coloured by kind, with an exception as
 * a point in time; the chosen step in full; and the request in a few sentences for the Lead.
 * Without an operation id it asks for one, and lists the environment's recent failed requests.
 */
import clsx from "clsx";
import { useMemo, useState, type FormEvent } from "react";
import { useTx } from "@/platform/i18n";
import type { AzSpan, AzSpanKind, AzTrace } from "@/platform/ipc";
import { Button, copyText, Input } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { when } from "../../shared/format";
import { azure } from "../api";
import { InLink } from "../parts/InLink";
import { Mark } from "../parts/Mark";
import { envOverview, go, useAzure, type TraceRoute } from "../store";
import { FailureList } from "./AppPage";
import { latency, timeOf } from "./numbers";
import { Card, Facts, Nothing, PageHead, Pill, ReadState, TopRow, useEnvLabel, useRead } from "./ResourceFrame";
import { appOfRole } from "./resourceModel";
import { operationIdOf, rootRequest, spanFailed, traceSummary, waterfall, type WaterfallRow } from "./traceLayout";
import styles from "./TracePage.module.css";

const KIND_WORDS: Readonly<Record<AzSpanKind, string>> = {
  request: "Request",
  dependency: "Call",
  exception: "Exception",
  trace: "Log",
};

/** What an operation id looks like, in the empty field. */
const EXAMPLE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";

/** Steps shown before the rest folds away (failures always show). */
const STEP_ROWS = 150;

const shortId = (id: string) => (id.length > 16 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id);

export function TracePage({ route }: { route: TraceRoute }) {
  return route.operationId ? (
    <Trace key={`${route.env}/${route.operationId}`} env={route.env} operationId={route.operationId} />
  ) : (
    <LookUp env={route.env} />
  );
}

/** Asks for the request to follow: its operation id, or a traceparent with it. */
function LookUp({ env }: { env: string }) {
  const tx = useTx();
  const label = useEnvLabel(env);
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const failures = useRead(() => azure.failures(env, 60), `failures:${env}:60`, true);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = operationIdOf(text);
    if (!id) {
      setWrong(true);
      return;
    }
    go({ page: "trace", env, operationId: id });
  };
  return (
    <section className={styles.page} aria-label={tx`Look up a request in ${label}`}>
      <TopRow
        env={env}
        here={tx("Look up a request")}
        onEnv={(next) => go({ page: "trace", env: next, operationId: "" })}
      />
      <PageHead title={tx("Look up a request")} line={tx`in the Application Insights of ${label}, the last 7 days`} />
      <form className={styles.lookUp} onSubmit={submit}>
        <label className={styles.field}>
          <span>{tx("Operation id or traceparent")}</span>
          <Input
            mono
            autoFocus
            invalid={wrong}
            value={text}
            placeholder={EXAMPLE_ID}
            aria-describedby="azure-trace-lookup-help"
            onChange={(e) => {
              setText(e.target.value);
              setWrong(false);
            }}
          />
        </label>
        <Button type="submit" variant="primary" disabled={!text.trim()}>
          Look Up
        </Button>
        <span
          id="azure-trace-lookup-help"
          className={clsx(styles.help, wrong && styles.wrong)}
          role={wrong ? "alert" : undefined}
        >
          {wrong
            ? tx("That is not an operation id or a traceparent.")
            : tx("The operation_Id of Application Insights, or the traceparent header a request was sent with.")}
        </span>
      </form>
      <Card title={tx("Failed requests")} sub={tx("the last hour, the most frequent first")}>
        <ReadState read={failures} reading={tx("Reading the failed requests…")}>
          {(list) => <FailureList env={env} failures={list} empty={tx("No failed requests in the last hour.")} />}
        </ReadState>
      </Card>
    </section>
  );
}

function Trace({ env, operationId }: { env: string; operationId: string }) {
  const tx = useTx();
  const label = useEnvLabel(env);
  const read = useRead(() => azure.trace(env, operationId), `trace:${env}:${operationId}`);
  const trace = read.value;
  const root = trace ? rootRequest(trace) : null;
  const started = timeOf(root?.timestamp ?? trace?.startedAt);
  const layout = useMemo(() => (trace ? waterfall(trace.spans) : null), [trace]);
  const failed = root ? spanFailed(root) : false;
  const title = root?.name ?? tx("Request");
  const line = layout
    ? [latency(root?.durationMs ?? layout.totalMs), label, started !== null ? when(started) : null]
        .filter(Boolean)
        .join(" · ")
    : undefined;
  const askLead = () => {
    if (!trace) return;
    askLeadAbout({ label: tx`Request ${shortId(operationId)} in ${label}`, text: traceSummary(trace, label) });
  };
  return (
    <section className={styles.page} aria-label={tx`Request ${operationId} in ${label}`}>
      <TopRow
        env={env}
        here={tx`Request ${shortId(operationId)}`}
        onEnv={(next) => go({ page: "trace", env: next, operationId })}
      />
      <PageHead
        state={root ? (failed ? "failing" : "healthy") : null}
        title={title}
        line={line}
        actions={
          <>
            {root?.resultCode && <Pill tone={failed ? "warning" : undefined}>{root.resultCode}</Pill>}
            <Button size="small" icon="copy" onClick={() => void copyText(operationId)}>
              Copy Operation Id
            </Button>
            {trace && <InLink to={{ page: "local", env, operationId }}>{tx("Replay on My Machine")}</InLink>}
            <Button size="small" disabled={!trace} onClick={askLead}>
              Ask the Lead about this request
            </Button>
          </>
        }
        meta={
          <>
            <span>
              {tx("Operation")} <span className={styles.mono}>{operationId}</span>
            </span>
            {root?.role && (
              <span>
                {tx("Role")} <RoleName env={env} role={root.role} />
              </span>
            )}
            <InLink to={{ page: "trace", env, operationId: "" }}>{tx("Look up another request")}</InLink>
          </>
        }
      />
      <ReadState read={read} reading={tx("Reading the request from Application Insights…")}>
        {(value) =>
          value.spans.length === 0 || !layout ? (
            <Card title={tx("Every step")}>
              <Nothing>
                {tx(
                  "Application Insights has nothing for this operation in the last 7 days. A request can take a few minutes to show up.",
                )}
              </Nothing>
            </Card>
          ) : (
            <Steps env={env} trace={value} rows={layout.rows} totalMs={layout.totalMs} ticks={layout.ticks} />
          )
        }
      </ReadState>
    </section>
  );
}

/** The app a cloud role name stands for, as a link to its page. */
function RoleName({ env, role }: { env: string; role: string }) {
  const app = useAzure((s) => appOfRole(envOverview(s, env)?.apps ?? [], role));
  return app ? (
    <InLink to={{ page: "app", env, name: app.name }}>{role}</InLink>
  ) : (
    <span className={styles.mono}>{role}</span>
  );
}

function Steps({
  env,
  trace,
  rows,
  totalMs,
  ticks,
}: {
  env: string;
  trace: AzTrace;
  rows: readonly WaterfallRow[];
  totalMs: number;
  ticks: readonly number[];
}) {
  const tx = useTx();
  const firstException = rows.find((r) => r.span.kind === "exception");
  const [picked, setPicked] = useState<string | null>(null);
  const [everyStep, setEveryStep] = useState(false);
  // A busy operation has hundreds of steps: the first ones, and every failure, until asked for all.
  const visible =
    everyStep || rows.length <= STEP_ROWS
      ? rows
      : rows.filter((r, i) => i < STEP_ROWS || r.span.success === false || r.span.kind === "exception");
  const hidden = rows.length - visible.length;
  const selected =
    rows.find((r) => r.span.id === picked)?.span ?? firstException?.span ?? rootRequest(trace) ?? rows[0]?.span ?? null;
  const exceptionAt = firstException ? firstException.left : null;
  return (
    <>
      <Card
        title={tx("Every step")}
        sub={rows.length === 1 ? tx("One item") : tx`${rows.length} items`}
        actions={
          <div className={styles.legend} aria-hidden="true">
            <span className={styles.legendItem}>
              <i className={clsx(styles.swatch, styles.request)} />
              {tx("Request")}
            </span>
            <span className={styles.legendItem}>
              <i className={clsx(styles.swatch, styles.dependency)} />
              {tx("Call")}
            </span>
            <span className={styles.legendItem}>
              <i className={clsx(styles.swatch, styles.trace)} />
              {tx("Log")}
            </span>
            {firstException && (
              <span className={styles.legendItem}>
                <i className={styles.exceptionLegend} />
                {tx`Exception at ${latency(firstException.span.startMs ?? 0)}`}
              </span>
            )}
          </div>
        }
      >
        <div className={styles.waterfall}>
          <div className={clsx(styles.wrow, styles.axisRow)} aria-hidden="true">
            <span>{tx("Step")}</span>
            <span className={styles.axis}>
              {ticks.map((t) => (
                <span key={t} className={styles.tick} style={{ left: `${(t / totalMs) * 100}%` }}>
                  {t === 0 ? "0" : latency(t)}
                </span>
              ))}
            </span>
            <span className={styles.took}>{tx("Took")}</span>
          </div>
          {visible.map((row) => (
            <StepRow
              key={row.span.id + row.span.startMs}
              row={row}
              ticks={ticks}
              totalMs={totalMs}
              exceptionAt={exceptionAt}
              selected={row.span === selected}
              onPick={() => setPicked(row.span.id)}
            />
          ))}
          {hidden > 0 && (
            <button type="button" className={styles.moreSteps} onClick={() => setEveryStep(true)}>
              {tx`Show ${hidden} more steps`}
            </button>
          )}
        </div>
      </Card>
      {selected && <StepDetail env={env} span={selected} />}
    </>
  );
}

function StepRow({
  row,
  ticks,
  totalMs,
  exceptionAt,
  selected,
  onPick,
}: {
  row: WaterfallRow;
  ticks: readonly number[];
  totalMs: number;
  exceptionAt: number | null;
  selected: boolean;
  onPick: () => void;
}) {
  const tx = useTx();
  const { span } = row;
  const failed = spanFailed(span);
  const kind = tx(KIND_WORDS[span.kind]);
  const took = row.point ? "" : latency(span.durationMs ?? 0);
  return (
    <button
      type="button"
      className={styles.wrow}
      aria-pressed={selected}
      aria-label={[kind, span.name, span.role, took, failed ? tx("failed") : ""].filter(Boolean).join(", ")}
      onClick={onPick}
    >
      <span className={styles.tree} style={{ paddingLeft: row.depth * 12 }}>
        <span className={styles.role}>{span.role}</span>
        <span className={styles.name}>{span.name || kind}</span>
      </span>
      <span className={styles.lane}>
        {ticks.map((t) => (
          <i key={t} className={styles.grid} style={{ left: `${(t / totalMs) * 100}%` }} />
        ))}
        {exceptionAt !== null && <i className={styles.exceptionLine} style={{ left: `${exceptionAt}%` }} />}
        {row.point ? (
          <i className={clsx(styles.point, styles[span.kind])} style={{ left: `${row.left}%` }} />
        ) : (
          <i
            className={clsx(styles.bar, styles[span.kind], failed && styles.failedBar)}
            style={{ left: `${row.left}%`, width: `${row.width}%` }}
          />
        )}
      </span>
      <span className={styles.took}>
        {failed && <Mark state="failing" iconOnly size={12} tip={null} />}
        {took}
      </span>
    </button>
  );
}

function StepDetail({ env, span }: { env: string; span: AzSpan }) {
  const tx = useTx();
  const at = timeOf(span.timestamp);
  const failed = spanFailed(span);
  const point = span.kind === "exception" || span.kind === "trace";
  return (
    <Card
      title={tx(KIND_WORDS[span.kind])}
      sub={<span className={styles.mono}>{span.name}</span>}
      actions={failed ? <Mark state="failing" /> : span.success === true ? <Mark state="healthy" /> : null}
    >
      <Facts
        rows={[
          !!span.role && [tx("Role"), <RoleName env={env} role={span.role} />],
          !!span.target && [tx("Target"), <span className={styles.mono}>{span.target}</span>],
          [tx("Started"), tx`${latency(span.startMs ?? 0)} after the request began`],
          !point && [tx("Took"), latency(span.durationMs ?? 0)],
          !!span.resultCode && [tx("Result"), span.resultCode],
          at !== null && [tx("At"), when(at)],
        ]}
      />
      {span.detail && <pre className={styles.detail}>{span.detail}</pre>}
    </Card>
  );
}

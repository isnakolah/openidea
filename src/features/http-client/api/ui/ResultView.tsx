/**
 * Everything one request did, in one view: what went wrong first, quiet parts in one line. The
 * panel, the request tab, a flow's step and Claude's requests all show this.
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { writeClipboardText } from "@/platform/clipboard";
import { groupQueries, readableLog } from "@/platform/serverLog";
import { statusLine } from "@/platform/statusCodes";
import { editorService, maybeDatabaseService, type EndpointEntry } from "@/workbench/contributions";
import { Button, Icon, IconButton, SegmentedControl, T } from "@/ui";
import { bodyKind, formatMs, formatSize, prettyBody } from "../../format";
import { resultContext, rowContext, serverError } from "../claude";
import { endpointOf } from "../cover";
import { fieldSubject, type Check, type FlowStep } from "../flowFile";
import { entries, useApi } from "../project";
import {
  changeText,
  checkLines,
  errorCode,
  fieldForColumn,
  jsonOf,
  matchesSaved,
  savedText,
  schemaResult,
  failedInBrief,
} from "../results";
import { isSecretColumn, shortAfter, useRowChanges, type RowChange } from "../rows";
import { loadExchange, troubleOf, unreached, useRuns, wentWell, type Run } from "../runs";
import { clock, sqlMs, useTrace } from "../trace";
import { answersOf, operationOf } from "../openapi";
import type { JsonLeaf } from "../jsonLines";
import { JsonView, pickable } from "./JsonView";
import { repeated, SqlList } from "./SqlList";
import { Answers, AskClaude, CodeText, Section, parts as styles, type ClaudeAction } from "./Parts";

/** The request a step of a run came from, as its file has it now. */
export function useStepSource(run: Run, step: number): FlowStep | null {
  const flows = useApi((s) => s.flows);
  const files = useApi((s) => s.files);
  const info = run.info.steps[step];
  return useMemo(() => {
    const file = [...flows, ...files].find((f) => f.path === (info?.file ?? run.info.file));
    const found = file?.flow.steps[info?.request ?? -1];
    return found && found.method === info?.method ? found : null;
  }, [flows, files, info, run.info.file]);
}

function ChangedRow({
  change,
  body,
  entry,
  place,
  onAddCheck,
  onPick,
}: {
  change: RowChange;
  body: unknown;
  entry: EndpointEntry | null;
  place: string;
  onAddCheck?: (check: Check) => void;
  /** The answer's field that holds a column, picked. */
  onPick?: (leaf: JsonLeaf) => void;
}) {
  const names = { added: tx("added"), updated: tx("updated"), removed: tx("removed") };
  const open = () => {
    const { source, schema, table } = change.table;
    // A removed row isn't there to show.
    if (change.kind === "removed") maybeDatabaseService()?.openTableData(source, schema, table);
    else maybeDatabaseService()?.openTableRow(source, schema, table, change.keyValues);
  };
  return (
    <div className={styles.row}>
      <div className={styles.rowHead}>
        <span className={clsx(styles.mono, styles.ellipsis)}>
          {change.table.table} {change.key}
        </span>
        <span className={styles.muted}>{names[change.kind]}</span>
        <span className={styles.spacer} />
        <Button size="small" variant="ghost" onClick={open}>
          Open in Database
        </Button>
        <AskClaude
          place={place}
          about={tx("this row")}
          hint={tx("With the columns before and after, and the code that wrote them.")}
          context={() => rowContext(change, entry)}
          actions={[
            { label: "Why Did This Change?", to: "here", prompt: "Why did this row change this way?" },
            {
              label: "Fix the Code",
              to: "chat",
              prompt: "This row isn't saved the way it should be. Find the code that writes it and fix it.",
            },
          ]}
        />
      </div>
      {change.columns.map((c) => {
        const secret = isSecretColumn(c.column);
        const show = (v: string | null) => (v === null ? "null" : secret ? "•••" : v);
        const field = secret ? null : fieldForColumn(c.column, body);
        const value = field ? (body as Record<string, unknown>)[field] : undefined;
        return (
          <div key={c.column} className={styles.rowColumn}>
            <span className={styles.ellipsis} title={c.column}>
              {c.column}
            </span>
            <span className={styles.rowValues}>
              {change.kind !== "added" && !change.unknown && (
                <>
                  <span className={clsx(styles.rowBefore, styles.bad)} title={show(c.before)}>
                    {show(c.before)}
                  </span>
                  <span className={styles.muted} aria-hidden>
                    →
                  </span>
                </>
              )}
              <span className={clsx(styles.ellipsis, styles.ok)} title={show(c.after)}>
                {change.kind === "removed"
                  ? tx("removed")
                  : secret
                    ? show(c.after)
                    : shortAfter(c.before, show(c.after))}
              </span>
              <span className={styles.spacer} />
              {onPick && field && value !== undefined && typeof value !== "object" && (
                <IconButton
                  icon="check"
                  size="small"
                  title="Check or Pass On"
                  onClick={() => onPick({ path: fieldSubject(field), value: JSON.stringify(value) })}
                />
              )}
              {onAddCheck && field && value !== undefined && typeof value !== "object" && (
                <IconButton
                  icon="plus"
                  size="small"
                  title="Add as Check"
                  onClick={() => onAddCheck({ subject: field, op: "is", value: JSON.stringify(value) })}
                />
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export type AnswerTab = "response" | "data" | "sql" | "log";

export interface ResultViewProps {
  run: Run;
  step: number;
  /** The panel's narrow form: one line per part, the body below. */
  compact?: boolean;
  /** What is missing to see more, said where the SQL would be. */
  notices?: ReactNode;
  /** The caller says itself how the request was signed in. */
  signInShown?: boolean;
  /** Side by side: what it did, and the response. */
  wide?: boolean;
  /** Without the status line, where the caller shows its own. */
  bare?: boolean;
  /** The earlier step that passes a value on, by 0-based place, for a run that didn't start at the first one. */
  passedBy?: (name: string) => number | null;
  actions?: ReactNode;
  onAddCheck?: (check: Check) => void;
  onSaveAsFlow?: () => void;
  /** The answer before a code change, as text: the response comes first, with what is new in it marked. */
  since?: { before: string | null; note: string } | null;
  /** One part at a time, each value of the response there to pick. */
  tabs?: {
    shown: AnswerTab;
    onShow: (tab: AnswerTab) => void;
    picked: string | null;
    onPick: (leaf: JsonLeaf) => void;
  };
}

export function ResultView({
  run,
  step,
  compact,
  notices,
  signInShown,
  wide,
  bare,
  passedBy,
  actions,
  onAddCheck,
  onSaveAsFlow,
  since,
  tabs,
}: ResultViewProps) {
  const result = run.results[step] ?? null;
  const info = run.info.steps[step]!;
  const exchange = useRuns((s) => (result?.exchange ? (s.exchanges[result.exchange] ?? null) : null));
  const trace = useTrace(result?.traceId);
  const rows = useRowChanges((s) => (result?.traceId ? (s.byTrace[result.traceId] ?? null) : null));
  const openapi = useApi((s) => s.openapi);
  const database = useApi((s) => s.setup?.database ?? null);
  const source = useStepSource(run, step);
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    if (result?.exchange && !exchange) void loadExchange(result.exchange);
  }, [result?.exchange, exchange]);
  const entry = useMemo(() => endpointOf(entries(), info.method, info.url), [info.method, info.url]);
  const response = exchange?.response ?? null;
  const kind = response?.body ? bodyKind(response.contentType, response.body) : "text";
  const text = useMemo(() => (response?.body ? prettyBody(kind, response.body) : ""), [response, kind]);
  const schema = useMemo(
    () => schemaResult(openapi, info.method, entry?.url ?? null, exchange),
    [openapi, info.method, entry, exchange],
  );
  if (!result) return null;
  const checks = checkLines(result, source, exchange);
  const failed = checks.filter((c) => !c.passed);
  const body = jsonOf(response?.body);
  const matches = matchesSaved(rows, exchange);
  const written = trace?.lines ? trace.changes : null;
  const saved = written && savedText(written);
  const groups = trace ? groupQueries(trace.queries) : [];
  const ms = trace ? sqlMs(trace.queries) : 0;
  const count = trace?.queries.length ?? 0;
  const own = trace?.lines ? readableLog(trace.lines) : [];
  // The request itself ends the log, as a server prints it; many write that line where the trace isn't.
  const path = exchange?.request.url.replace(/^\w+:\/\/[^/]+/, "").replace(/\?.*$/, "");
  const log =
    trace?.lines &&
    trace.endedAt !== null &&
    path &&
    !own.some((l) => l.text.includes(path) && /\b[1-5]\d\d\b/.test(l.text))
      ? [...own, { time: clock(trace.endedAt), text: `${info.method} ${path} ${result.status ?? ""}` }]
      : own;
  const error = result.status !== null && result.status >= 500 ? serverError(trace) : null;
  const code = errorCode(exchange);
  const op = entry && operationOf(openapi, info.method, entry.url);
  const documented =
    !!code &&
    !!openapi &&
    !!op &&
    answersOf(openapi, op).some((a) => a.status === result.status && a.codes.includes(code));
  const place = `result:${result.exchange ?? `${run.info.id}:${step}`}`;
  const context = () => resultContext(run, step);
  const bad = !wentWell(result);
  const actionsHere: ClaudeAction[] = bad
    ? [
        {
          label: failed.length ? "Explain Why It Failed" : "Why Did I Get This?",
          to: "here",
          prompt: "Why did this request get this answer?",
        },
        {
          label: "Fix the Code",
          to: "chat",
          prompt: "This request gets the wrong answer. Find the cause in the code and fix it, then send it again.",
        },
        ...(failed.length
          ? [
              {
                label: "Change the Check",
                to: "chat" as const,
                prompt: "The API is right and this check is wrong. Change the check in the flow.",
              },
            ]
          : []),
      ]
    : [
        { label: "Explain This Response", to: "here", prompt: "What does this response say?" },
        {
          label: "Add Checks",
          to: "chat",
          prompt: "Add the checks this request is missing, so it fails when the answer is wrong.",
        },
      ];
  const ask = (
    <AskClaude
      place={place}
      about={info.name ? `“${info.name}”` : tx("this response")}
      hint={tx("With the request, the response, its SQL and log, and the handler. Never passwords or tokens.")}
      context={context}
      actions={actionsHere}
    />
  );

  const schemaLine =
    schema === null ? null : schema.length === 0 ? (
      <div className={styles.check}>
        <Icon name="check" size={16} className={styles.ok} />
        <T>Matches the documented schema</T>
      </div>
    ) : (
      <div className={styles.check}>
        <Icon name="warning" size={16} />
        <span className={styles.checkText}>
          {schema.slice(0, 3).join("; ")}
          {schema.length > 3 && tx`, and ${schema.length - 3} more`}
        </span>
      </div>
    );
  const checkCount = checks.length;
  const passedText = checkCount === 1 ? tx("1 check passed") : tx`${checkCount} checks passed`;
  const checksNote = failed.length
    ? tx`${failed.length} of ${checkCount} failed`
    : checkCount
      ? compact
        ? schema?.length === 0
          ? tx`${passedText}, matches the schema`
          : passedText
        : tx("all pass")
      : schema?.length === 0
        ? tx("matches the schema")
        : tx("none yet");
  const schemaBad = (schema?.length ?? 0) > 0;
  const checksSection = (
    <Section
      key="checks"
      icon={failed.length ? "test-failed" : schemaBad ? "warning" : checkCount || schema ? "check" : "api-uncovered"}
      tone={failed.length ? undefined : schemaBad || (!checkCount && !schema) ? undefined : "ok"}
      title={
        compact && !failed.length && !schemaBad ? (
          checkCount || schema ? (
            checksNote
          ) : (
            tx("No checks yet")
          )
        ) : (
          <T>Checks</T>
        )
      }
      note={compact && !failed.length && !schemaBad ? undefined : checksNote}
      open={!compact || failed.length > 0 || schemaBad}
    >
      {checks.length > 0 || schemaLine || matches ? (
        <>
          {checks
            .toSorted((a, b) => Number(a.passed) - Number(b.passed))
            .map((c, i) => [c, i, compact && !c.passed ? failedInBrief(c) : null] as const)
            .map(([c, i, brief]) => (
              // oxlint-disable-next-line react/no-array-index-key -- hand-written tests may share a name
              <div key={`${c.label}:${i}`}>
                <div className={styles.check}>
                  <Icon
                    name={c.passed ? "check" : "test-failed"}
                    size={16}
                    className={c.passed ? styles.ok : undefined}
                  />
                  <span className={styles.checkText}>{brief?.whole ? brief.text : c.label}</span>
                </div>
                {brief ? (
                  !brief.whole && <div className={clsx(styles.mono, styles.bad, styles.checkSays)}>{brief.text}</div>
                ) : !c.passed && c.expected !== null ? (
                  <div className={styles.compare}>
                    <div className={styles.compareBox}>
                      <div>
                        <T>Expected</T>
                      </div>
                      <div className={styles.ok}>{c.expected}</div>
                    </div>
                    <div className={styles.compareBox}>
                      <div>
                        <T>Actual</T>
                      </div>
                      <div className={styles.bad}>{c.actual}</div>
                    </div>
                  </div>
                ) : (
                  !c.passed &&
                  c.message &&
                  // What a check says when it was given nothing to say.
                  c.message !== "assertion failed" && (
                    <div className={clsx(styles.mono, styles.bad, styles.checkSays)}>{c.message}</div>
                  )
                )}
              </div>
            ))}
          {matches && (
            <div className={styles.check}>
              <Icon name={matches.ok ? "check" : "warning"} size={16} className={matches.ok ? styles.ok : undefined} />
              <span className={styles.checkText}>
                {matches.ok
                  ? tx("The response matches what was saved")
                  : tx`${matches.field ?? ""} isn't what was saved`}
              </span>
            </div>
          )}
          {schemaLine}
        </>
      ) : undefined}
    </Section>
  );

  const usesSection = !compact && result.uses.length > 0 && (
    <Section key="uses" icon="arrow-right" title={<T>Values it used</T>} open={bad || result.uses.length < 4}>
      {result.uses.map((u) => {
        const from = u.from ?? passedBy?.(u.name) ?? null;
        return (
          <div key={u.name} className={styles.used}>
            <span className={styles.value}>{u.name}</span>
            <span className={clsx(styles.usedValue, styles.ellipsis)} title={u.secret ? undefined : u.value}>
              {u.secret ? `••••••••••••${u.value.slice(-6)}` : u.value}
            </span>
            <span className={styles.sectionNote}>
              {from === null ? tx("from the file") : tx`from step ${from + 1}`}
            </span>
          </div>
        );
      })}
    </Section>
  );

  const savedNote =
    saved ??
    (trace?.lines
      ? info.method === "GET"
        ? tx("nothing, read only")
        : trace.queries.length
          ? tx("nothing changed")
          : null
      : null);
  const savedRows = rows?.changes.length ? (
    <>
      {rows.changes.map((c) => (
        <ChangedRow
          key={`${c.table.table}:${c.key}:${c.kind}`}
          change={c}
          body={body}
          entry={entry}
          place={place}
          onAddCheck={tabs ? undefined : onAddCheck}
          onPick={tabs?.onPick}
        />
      ))}
    </>
  ) : saved && database && rows?.problem ? (
    <span className={styles.muted}>{tx`${database} couldn't be read: ${rows.problem}`}</span>
  ) : saved && database && rows && !rows.compared ? (
    <span className={styles.muted}>
      <T>Send it again to see each value before and after: this table is watched from now on.</T>
    </span>
  ) : written && written.length > 2 ? (
    written.map((c) => <div key={`${c.kind}${c.table}`}>{changeText(c)}</div>)
  ) : undefined;
  // In the panel the line names the queries too, and there is no SQL section of its own.
  const savedDetails =
    compact && count > 0 && !repeated(groups).length ? (
      <>
        {savedRows}
        <SqlList queries={trace!.queries} entry={entry} place={place} />
      </>
    ) : (
      savedRows
    );
  const savedSection = savedNote && (!compact || saved) && (
    <Section
      key="saved"
      icon="edit"
      title={compact ? saved : <T>Saved</T>}
      note={
        compact
          ? count
            ? tx`${count === 1 ? tx("1 query") : tx`${count} queries`}, ${formatMs(ms)}`
            : undefined
          : savedNote
      }
      open={!compact && !!(rows?.changes.length || rows?.problem || (written && written.length > 2))}
    >
      {savedDetails}
    </Section>
  );

  const sqlSection =
    (count > 0 && (!compact || repeated(groups).length > 0)) || (compact && !saved && count > 0) ? (
      <Section
        key="sql"
        icon={repeated(groups).length ? "warning" : "database"}
        title="SQL"
        note={tx`${count === 1 ? tx("1 query") : tx`${count} queries`}, ${formatMs(ms)}`}
        open={!compact}
        flush
      >
        <SqlList queries={trace!.queries} entry={entry} place={place} />
      </Section>
    ) : null;

  const logSection = !compact && (
    <Section
      key="log"
      icon="text-lines"
      title={<T>Server log</T>}
      note={
        trace?.lines === null
          ? tx("not available: start the API from here, with trace IDs in its log")
          : log.length === 1
            ? tx("1 line")
            : tx`${log.length} lines`
      }
      open={log.length > 0 && log.length <= 12}
    >
      {log.length > 0 ? (
        <>
          {log.map((l, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- log lines repeat; position is the identity
            <div key={i} className={styles.logLine}>
              {l.time && <span className={styles.logTime}>{l.time}</span>}
              <span className={styles.logText}>{l.text}</span>
            </div>
          ))}
        </>
      ) : undefined}
    </Section>
  );

  const headers = response && response.headers.length > 0 && (
    <Section
      key="headers"
      title={<span className={styles.muted}>{tx`${response.headers.length} headers`}</span>}
      open={false}
    >
      {response.headers.map(([k, v], i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a header may repeat (Set-Cookie)
        <div key={`${k}:${i}`} className={styles.logLine}>
          <span className={styles.logTime}>{k}</span>
          <span className={styles.logText}>{v}</span>
        </div>
      ))}
    </Section>
  );

  const copy = (
    <IconButton
      icon="copy"
      size="small"
      title="Copy Response"
      disabled={!text}
      onClick={() => void writeClipboardText(text)}
    />
  );
  const find = (
    <IconButton
      icon="search"
      size="small"
      title="Find in Response"
      pressed={finding}
      disabled={!text}
      onClick={() => {
        setFinding(!finding);
        tabs?.onShow("response");
      }}
    />
  );
  const values = !!tabs && kind === "json" && !finding && since?.before == null && pickable(response?.body ?? "");
  const bodyView = values ? (
    <JsonView text={response?.body ?? ""} label={tx("Response body")} picked={tabs.picked} onPick={tabs.onPick} />
  ) : text ? (
    <CodeText
      text={text}
      language={kind === "json" ? "JSON" : kind === "html" ? "HTML" : kind === "xml" ? "XML" : null}
      finding={finding}
      onFind={setFinding}
      label={tx("Response body")}
      before={since?.before}
    />
  ) : (
    <div className={clsx(tabs ? styles.noBody : styles.sectionBody, styles.muted)}>
      {response ? tx("The answer has no body") : (result.error ?? "")}
    </div>
  );
  const responseSection = compact ? (
    <section key="response" className={styles.section}>
      {bodyView}
    </section>
  ) : (
    <Section
      key="response"
      icon={wide ? "md-code-block" : undefined}
      title={<T>Response</T>}
      note={wide ? undefined : tx`${statusLine(result.status, result.statusText)}, ${formatSize(result.size)}`}
      open={wide || !failed.length}
      actions={
        <>
          {find}
          {copy}
        </>
      }
      flush
    >
      {bodyView}
    </Section>
  );

  const head = !bare && (
    <div className={styles.statusHead}>
      <span className={clsx(styles.statusText, wentWell(result) ? styles.ok : styles.bad)}>
        {result.status === null ? tx("Not sent") : statusLine(result.status, result.statusText)}
      </span>
      <span className={clsx(styles.sectionNote, styles.ellipsis)}>
        {result.status !== null && [formatMs(result.totalMs), since?.note || formatSize(result.size)].join(", ")}
      </span>
      <span className={styles.spacer} />
      {actions}
      {onSaveAsFlow && <IconButton icon="api-flow" size="small" title="Save as Flow" onClick={onSaveAsFlow} />}
      {(compact || tabs) && find}
      {copy}
      {ask}
    </div>
  );

  // It met no API: the one thing to say is why, and what would have been checked is noise.
  if (unreached(result))
    return bare ? null : (
      <div className={styles.statusHead}>
        <span className={clsx(styles.statusText, styles.bad)}>
          <T>Not sent</T>
        </span>
        <span className={clsx(styles.sectionNote, styles.ellipsis)} title={result.error ?? undefined}>
          {troubleOf(result) === "certificate" ? tx("its certificate isn’t trusted") : tx("the API isn’t running")}
        </span>
        <span className={styles.spacer} />
        {actions}
      </div>
    );

  const errorSection = (error || (result.error && !troubleOf(result)) || result.scriptError) && (
    <Section key="error" icon="error" title={<T>{error ? "Server error" : "Error"}</T>} open>
      <div className={clsx(styles.mono, styles.checkText)}>{error?.message ?? result.error ?? result.scriptError}</div>
      {error?.frames.slice(0, 4).map((f) => (
        <div key={`${f.path}:${f.line}`} className={styles.logLine}>
          <button
            type="button"
            className={styles.askItem}
            onClick={() =>
              void editorService().openFile(f.path, { selection: { line: f.line - 1, col: 0 }, focus: true })
            }
          >
            <span className={styles.ellipsis}>
              {f.symbol} {f.path.slice(f.path.lastIndexOf("/") + 1)}:{f.line}
            </span>
          </button>
        </div>
      ))}
    </Section>
  );
  const codeLine = code && (result.status ?? 0) >= 400 && op && (
    <div key="code" className={clsx(styles.check, styles.sectionBody)}>
      <Icon name={documented ? "info" : "warning"} size={16} />
      <span className={styles.checkText}>
        {documented ? tx`${code} is a documented error` : tx`${code} isn't in the OpenAPI document`}
      </span>
    </div>
  );

  // What one request needed first may have been what signed in.
  const signIns = (run.info.only === null ? [result] : run.results.slice(0, step + 1)).map((r) => r?.signIn);
  const signIn = signInShown ? null : signIns.find((s) => s && s.action !== "reused");
  const stepNo = info.request + 1;
  const signInLine = signIn && !result.error && (
    <Section
      key="signIn"
      icon="check"
      tone="ok"
      title={
        signIn.action === "refreshed" ? tx`Refreshed the ${signIn.profile} token` : tx`Signed in as ${signIn.profile}`
      }
      note={run.info.only === null ? tx`before step ${stepNo}` : formatMs(signIn.ms ?? 0)}
    />
  );

  // What went wrong comes first.
  const did = [
    errorSection,
    signInLine,
    failed.length || schemaBad ? checksSection : null,
    failed.length || schemaBad ? codeLine : null,
    usesSection && bad ? usesSection : null,
    repeated(groups).length ? sqlSection : null,
    !compact ? savedSection : null,
    !(failed.length || schemaBad) ? checksSection : null,
    !(failed.length || schemaBad) ? codeLine : null,
    compact ? savedSection : null,
    !repeated(groups).length ? sqlSection : null,
    notices && <Fragment key="notices">{notices}</Fragment>,
    logSection,
    usesSection && !bad ? usesSection : null,
  ];
  const answers = (
    <Answers
      key="answers"
      place={place}
      context={context}
      fix={
        bad
          ? { label: "Fix the Code", to: "chat", prompt: "Fix what you just explained, then send the request again." }
          : undefined
      }
    />
  );
  if (tabs) {
    const unseen = tx("Not seen: start the API from here, with trace IDs in its log.");
    const nothing = (words: string) => (
      <div className={clsx(styles.sectionBody, styles.muted, styles.none)}>{words}</div>
    );
    return (
      <div className={styles.tabbed}>
        {head}
        <div className={styles.tabs}>
          <SegmentedControl<AnswerTab>
            aria-label="Answer"
            value={tabs.shown}
            options={[
              { value: "response", label: "Response" },
              { value: "data", label: "Data" },
              { value: "sql", label: count ? tx`SQL ${count}` : "SQL" },
              { value: "log", label: "Log" },
            ]}
            onChange={tabs.onShow}
          />
        </div>
        <div className={styles.tabBody} data-answer-tab={tabs.shown}>
          {answers}
          {tabs.shown === "response" && (
            <>
              {errorSection}
              <div className={styles.plainBody}>{bodyView}</div>
              {codeLine}
              {(checkCount > 0 || schemaLine || matches) && checksSection}
              {usesSection}
              {signInLine}
              {headers}
            </>
          )}
          {tabs.shown === "data" && (
            <>
              {saved && <div className={styles.dataLine}>{saved}</div>}
              {savedRows && <div className={styles.dataRows}>{savedRows}</div>}
              {!saved && !savedRows && nothing(trace?.lines ? (savedNote ?? tx("nothing changed")) : unseen)}
              {notices}
            </>
          )}
          {tabs.shown === "sql" && (
            <>
              {count > 0 ? (
                <>
                  <div className={styles.dataLine}>
                    {tx`${count === 1 ? tx("1 query") : tx`${count} queries`}, ${formatMs(ms)}`}
                  </div>
                  <SqlList queries={trace!.queries} entry={entry} place={place} />
                </>
              ) : (
                nothing(trace?.lines ? tx("It asked the database nothing.") : unseen)
              )}
              {notices}
            </>
          )}
          {tabs.shown === "log" && (
            <>
              {log.length ? (
                <div className={styles.dataRows}>
                  {log.map((l, i) => (
                    // oxlint-disable-next-line react/no-array-index-key -- log lines repeat; position is the identity
                    <div key={i} className={styles.logLine}>
                      {l.time && <span className={styles.logTime}>{l.time}</span>}
                      <span className={styles.logText}>{l.text}</span>
                    </div>
                  ))}
                </div>
              ) : (
                nothing(trace?.lines ? tx("It logged nothing.") : unseen)
              )}
              {notices}
            </>
          )}
        </div>
      </div>
    );
  }
  if (wide)
    return (
      <div className={styles.wide}>
        {head}
        {answers}
        <div className={styles.columns}>
          <div className={styles.column}>{did}</div>
          <div className={styles.column}>
            {responseSection}
            {headers}
          </div>
        </div>
      </div>
    );
  return (
    <div className={clsx(compact && styles.compact)}>
      {head}
      {answers}
      {since && !bad ? [responseSection, did] : [did, responseSection]}
      {headers}
    </div>
  );
}

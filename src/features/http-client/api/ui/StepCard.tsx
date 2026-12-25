/** One request of a file: a line of what it is and did last, which opens in place into its form. */
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { startPointerDrag } from "@/ui/pointerDrag";
import { Button, Icon, IconButton, Input, Select, T } from "@/ui";
import { editorService, maybeAgentsService, type EndpointEntry } from "@/workbench/contributions";
import { formatMs } from "../../format";
import { resultContext, serverError } from "../claude";
import { usersOf } from "../create";
import { failureOf, type Failure } from "../failure";
import { shownCheck, type Check, type FlowStep, type PassOn } from "../flowFile";
import { shortResult, type StepRun } from "../flowRun";
import { changeStep, whyNot } from "../httpEdit";
import { checkResults, stepThen } from "../httpRun";
import { checksIn } from "../sent";
import type { HttpStep } from "../httpFile";
import { webConfig } from "../project";
import { jsonOf, rejectedFields, valueAt } from "../results";
import { unreached, useRuns } from "../runs";
import { useTrace } from "../trace";
import { HIDDEN, isSecretName } from "../values";
import { CheckRow, subjectsOf } from "./ChecksEditor";
import { FAILED_STEP } from "./asking";
import { Answers, AskClaude, Method, parts, useStateFor } from "./Parts";
import { RequestForm } from "./RequestForm";
import type { StepsDoc, Written } from "./stepsDoc";
import { UrlValues, ValueInput } from "./Values";
import form from "./Form.module.css";
import styles from "./Editor.module.css";
import chips from "./Values.module.css";

export const STEP_DRAG = "application/x-openidea-api-step";
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export type StepState = "live" | "waiting" | "passed" | "failed" | "idle";

export function stateOf(last: StepRun | null): StepState {
  if (!last) return "idle";
  if (last.live) return "live";
  if (!last.result) return last.run.done ? "idle" : "waiting";
  if (unreached(last.result) || last.result.state === "skipped") return "idle";
  return last.result.state === "failed" ? "failed" : "passed";
}

const MARKS: Record<StepState, { icon: string; label?: string }> = {
  live: { icon: "run", label: "Running" },
  waiting: { icon: "api-uncovered", label: "Waiting" },
  passed: { icon: "check", label: "Passed" },
  failed: { icon: "test-failed", label: "Failed" },
  idle: { icon: "api-uncovered" },
};

const goTo = (e: EndpointEntry) =>
  void editorService().openFile(e.path, { selection: { line: e.line, col: e.col }, focus: true });

/** A button that can't work now says why on hover, which a disabled one alone doesn't. */
function Reasoned({ why, children }: { why: string | null; children: ReactNode }) {
  return why ? (
    <span title={why} className={styles.reasoned}>
      {children}
    </span>
  ) : (
    children
  );
}

function FailedBox({
  failure,
  last,
  entry,
  place,
  noDebug,
  onDebug,
}: {
  failure: Failure;
  last: StepRun;
  entry: EndpointEntry | null;
  place: string;
  noDebug: string | null;
  onDebug: () => void;
}) {
  const noStart =
    noDebug ?? (webConfig() ? null : tx("No run configuration starts this API. Choose one in API Setup."));
  const noHandler = entry ? null : tx("No endpoint in this project answers this request.");
  const noClaude = maybeAgentsService() ? null : tx("No agent is set up.");
  return (
    <div className={styles.failed} role="alert">
      <b>{failure.says}</b>
      {failure.detail && <div className={parts.muted}>{failure.detail}</div>}
      <div className={styles.failedActions}>
        <Reasoned why={noStart}>
          <Button size="small" icon="debug" disabled={!!noStart} onClick={onDebug}>
            Debug This Step
          </Button>
        </Reasoned>
        <Reasoned why={noHandler}>
          <Button size="small" icon="external-link" disabled={!entry} onClick={() => entry && goTo(entry)}>
            Open Handler
          </Button>
        </Reasoned>
        {noClaude ? (
          <Reasoned why={noClaude}>
            <Button size="small" icon="agent-claude" disabled>
              Ask Claude
            </Button>
          </Reasoned>
        ) : (
          <AskClaude
            place={place}
            about={tx("this step")}
            hint={tx("With this step, the one before it, their SQL and log, and the handler")}
            context={() => resultContext(last.run, last.step)}
            actions={FAILED_STEP}
          >
            Ask Claude
          </AskClaude>
        )}
      </div>
    </div>
  );
}

/** The address as one line: `POST /orders`. */
function RequestField({
  step,
  known,
  onChange,
  onSubmit,
}: {
  step: FlowStep;
  known: ReturnType<StepsDoc["known"]>;
  onChange: (step: FlowStep) => void;
  onSubmit: () => void;
}) {
  const hosted = /^\{\{host\}\}(?=\/|$)/.test(step.url);
  return (
    <div className={styles.address}>
      <Select
        value={step.method}
        aria-label="Method"
        options={[...new Set([...METHODS, step.method])].map((m) => ({ value: m, label: m, verbatim: true }))}
        onChange={(method) => onChange({ ...step, method })}
      />
      <ValueInput
        known={known}
        className={styles.addressUrl}
        aria-label="URL"
        value={hosted ? step.url.slice(8) : step.url}
        onChange={(e) => {
          const url = e.target.value.trimStart();
          onChange({
            ...step,
            url: url.startsWith("/") && (hosted || !step.url.startsWith("/")) ? `{{host}}${url}` : url,
          });
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          e.stopPropagation();
          onSubmit();
        }}
      />
    </div>
  );
}

function Checks({
  step,
  written,
  text,
  last,
  body,
  fresh,
  onChange,
}: {
  step: FlowStep;
  /** The step as the file has it, while `step` holds what is typed. */
  written: HttpStep;
  /** The file's. */
  text: string;
  last: StepRun | null;
  body: unknown;
  fresh: number | null;
  onChange: (checks: Check[]) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const exchange = useExchange(last);
  const results =
    last?.result && !unreached(last.result)
      ? checkResults(written, last.result, stepThen(last.run, written, text))
      : [];
  const went = checksIn(written.checks, step.checks).map((at) => results[at] ?? null);
  const subjects = subjectsOf(body);
  const add = () => {
    onChange([
      ...step.checks,
      step.checks.some((c) => c.subject === "status")
        ? { subject: subjects.find((s) => !step.checks.some((c) => c.subject === s)) ?? "body", op: "isSet", value: "" }
        : { subject: "status", op: "is", value: String(last?.result?.status ?? 200) },
    ]);
    setEditing(step.checks.length);
  };
  return (
    <Part label="Checks" title="Add Check" onAdd={add}>
      {step.checks.map((c, i) => {
        const r = went[i];
        const was = r && !r.passed ? valueAt(exchange, c.subject) : undefined;
        return editing === i ? (
          <CheckRow
            // oxlint-disable-next-line react/no-array-index-key -- two checks may be equal while one is being typed
            key={i}
            check={c}
            subjects={subjects}
            onChange={(check) => onChange(step.checks.map((x, at) => (at === i ? check : x)))}
            onRemove={() => {
              setEditing(null);
              onChange(step.checks.filter((_, at) => at !== i));
            }}
          />
        ) : (
          // oxlint-disable-next-line react/no-array-index-key -- two checks may be equal while one is being typed
          <div key={i} className={clsx(styles.partRow, fresh === i && styles.fresh)}>
            <Icon
              name={r ? (r.passed ? "check" : "test-failed") : "api-uncovered"}
              size={16}
              label={r ? tx(r.passed ? "Passed" : "Failed") : undefined}
              className={r?.passed ? parts.ok : r ? undefined : parts.muted}
            />
            <button type="button" className={styles.partText} title={tx("Edit Check")} onClick={() => setEditing(i)}>
              {shownCheck(c, step).replace(/^Status/, "status")}
            </button>
            {was !== undefined && (
              <span className={clsx(parts.bad, parts.mono, parts.ellipsis)}>
                {tx`was ${isSecretName(c.subject) ? HIDDEN : typeof was === "string" ? was : JSON.stringify(was)}`}
              </span>
            )}
            <span className={parts.spacer} />
            <IconButton
              icon="close"
              size="small"
              title="Remove Check"
              onClick={() => onChange(step.checks.filter((_, at) => at !== i))}
            />
          </div>
        );
      })}
    </Part>
  );
}

function Part({
  label,
  title,
  onAdd,
  children,
}: {
  label: string;
  title: string;
  onAdd: () => void;
  children: ReactNode[];
}) {
  return (
    <div className={styles.part} role="group" aria-label={tx(label)}>
      <span className={form.label}>{tx(label)}</span>
      <div className={styles.partRows}>
        {children}
        {!children.length && <span className={clsx(parts.muted, styles.partNone)}>{tx("none")}</span>}
      </div>
      <IconButton icon="plus" size="small" title={title} onClick={onAdd} />
    </div>
  );
}

function PassesOn({
  step,
  steps,
  index,
  last,
  body,
  fresh,
  onChange,
}: {
  step: FlowStep;
  steps: readonly FlowStep[];
  index: number;
  last: StepRun | null;
  body: unknown;
  fresh: number | null;
  onChange: (passes: PassOn[]) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const exchange = useExchange(last);
  const add = () => {
    const from = subjectsOf(body).find((s) => !step.passes.some((p) => p.from === s)) ?? "id";
    onChange([
      ...step.passes,
      {
        from,
        name:
          from
            .split(".")
            .at(-1)!
            .replace(/[^\w.-]/g, "") || "value",
      },
    ]);
    setEditing(step.passes.length);
  };
  return (
    <Part label="Passes on" title="Pass On a Value" onAdd={add}>
      {step.passes.map((p, i) => {
        const users = usersOf(steps, index, p.name);
        const value = valueAt(exchange, p.from);
        const set = (by: Partial<PassOn>) => onChange(step.passes.map((x, j) => (j === i ? { ...x, ...by } : x)));
        return (
          // oxlint-disable-next-line react/no-array-index-key -- two values may be the same while one is being typed
          <div key={i} className={clsx(styles.partRow, fresh === i && styles.fresh)}>
            {editing === i ? (
              <>
                <Input
                  mono
                  className={styles.passInput}
                  aria-label="Field of the response"
                  value={p.from}
                  onChange={(e) => set({ from: e.target.value })}
                />
                <span aria-hidden className={parts.muted}>
                  →
                </span>
                <Input
                  mono
                  className={styles.passInput}
                  aria-label="Name for later steps"
                  value={p.name}
                  onChange={(e) => set({ name: e.target.value.replace(/[^\w.-]/g, "") })}
                />
              </>
            ) : (
              <>
                <button type="button" className={styles.partText} title={tx("Edit")} onClick={() => setEditing(i)}>
                  {p.from} <span className={parts.muted}>→</span> <span className={chips.chip}>{p.name}</span>
                </button>
                {value !== undefined && typeof value !== "object" && (
                  <span className={clsx(parts.mono, parts.muted, parts.ellipsis)}>
                    {isSecretName(p.from) || isSecretName(p.name) ? HIDDEN : JSON.stringify(value)}
                  </span>
                )}
                <span className={clsx(styles.partNote, parts.ellipsis)}>
                  {users.length
                    ? tx`used by ${users.length === 1 ? tx`step ${users[0]! + 1}` : tx`steps ${users.map((u) => u + 1).join(", ")}`}`
                    : tx("not used yet")}
                </span>
              </>
            )}
            <span className={parts.spacer} />
            <IconButton
              icon="close"
              size="small"
              title="Remove"
              onClick={() => {
                setEditing(null);
                onChange(step.passes.filter((_, j) => j !== i));
              }}
            />
          </div>
        );
      })}
    </Part>
  );
}

function useExchange(last: StepRun | null) {
  const id = last?.result?.exchange ?? null;
  return useRuns((s) => (id ? (s.exchanges[id] ?? null) : null));
}

function StepBody({
  doc,
  at,
  entry,
  written,
  notices,
  onDebug,
}: {
  doc: StepsDoc;
  at: number;
  entry: EndpointEntry | null;
  written: Written | null;
  notices?: ReactNode;
  onDebug: () => void;
}) {
  const last = doc.results[at] ?? null;
  const step = doc.file.steps[at]!;
  // What was typed stays in the fields until the text has it, or with the reason why it can't.
  const [held, setHeld] = useStateFor<{ next: FlowStep; why: string | null } | null>(`${at}\n${doc.file.text}`, null);
  const shown: FlowStep = held ? { ...step, ...held.next } : step;
  const set = (next: FlowStep) => {
    const written = doc.edit((file) => changeStep(file, at, next));
    setHeld({ next, why: written ? null : (whyNot(next) ?? tx("This can't be written in a request file.")) });
  };
  const exchange = useExchange(last);
  const trace = useTrace(last?.result?.traceId);
  const known = doc.known(at);
  const answer = exchange?.response?.body ?? null;
  const body = jsonOf(answer);
  const logged = (last?.result?.status ?? 0) >= 500 ? (serverError(trace)?.message ?? null) : null;
  const failure = last ? failureOf(last.result, step, exchange, logged) : null;
  const place = `${doc.place}:${at}`;
  const submit = () => doc.run({ only: at });
  const hidden = step.carries.filter((l) => l.trim());
  return (
    <div className={styles.open}>
      {notices}
      <Answers place={place} />
      {failure && last && (
        <FailedBox failure={failure} last={last} entry={entry} place={place} noDebug={doc.noDebug} onDebug={onDebug} />
      )}
      <div className={styles.fields}>
        <div className={styles.part}>
          <span className={form.label}>
            <T>Request</T>
          </span>
          <RequestField step={shown} known={known} onChange={set} onSubmit={submit} />
        </div>
        {held?.why && (
          <div className={styles.why} role="alert">
            {held.why} <T>It isn’t written yet.</T>
          </div>
        )}
        <RequestForm
          entry={entry}
          step={shown}
          steps={doc.file.steps}
          signedIn={doc.signedIn(shown)}
          wide
          inFlow
          rejected={rejectedFields(exchange)}
          lastBody={answer}
          known={known}
          onChange={set}
          onSubmit={submit}
        />
        <Checks
          step={shown}
          written={step}
          text={doc.file.text}
          last={last}
          body={body}
          fresh={written?.step === at && written.kind === "check" ? written.index : null}
          onChange={(checks) => set({ ...shown, checks })}
        />
        <PassesOn
          step={shown}
          steps={doc.file.steps}
          index={at}
          last={last}
          body={body}
          fresh={written?.step === at && written.kind === "pass" ? written.index : null}
          onChange={(passes) => set({ ...shown, passes })}
        />
        {hidden.length > 0 && (
          <div className={styles.part}>
            <span className={form.label}>
              <T>Source only</T>
            </span>
            <button
              type="button"
              className={clsx(styles.partText, parts.muted)}
              title={tx("Show Source")}
              onClick={() => doc.showSource(at)}
            >
              {hidden[0]!.trim()}
              {hidden.length > 1 && ` +${hidden.length - 1}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function StepCard({
  doc,
  at,
  open,
  current,
  entry,
  gone,
  runsFirst,
  written,
  notices,
  grip,
  onOpen,
  onMenu,
  onKeyDown,
  onDebug,
}: {
  doc: StepsDoc;
  at: number;
  open: boolean;
  /** The one the arrows go on from. */
  current: boolean;
  entry: EndpointEntry | null;
  /** No endpoint has its route any more. */
  gone: boolean;
  runsFirst: boolean;
  written: Written | null;
  notices?: ReactNode;
  /** It can be dragged to another place. */
  grip: boolean;
  onOpen: (open: boolean) => void;
  onMenu: (e: MouseEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onDebug: () => void;
}) {
  const step = doc.file.steps[at]!;
  const last = doc.results[at] ?? null;
  const box = useRef<HTMLElement>(null);
  const trace = useTrace(last?.result?.traceId);
  const state = stateOf(last);
  const mark = MARKS[state];
  const result = last?.result && state !== "idle" ? last.result : null;
  const effect = shortResult(last, trace, step);
  const says = effect === String(result?.status) ? "" : effect;
  useEffect(() => {
    if (open) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  return (
    <section
      ref={box}
      role="listitem"
      className={clsx(styles.step, open && styles.stepOpen)}
      data-step={at}
      aria-label={step.title}
    >
      <div className={styles.rail} aria-hidden={!mark.label || undefined}>
        {gone ? (
          <Icon name="warning" size={16} label={tx("route changed")} />
        ) : (
          <Icon
            name={mark.icon}
            size={16}
            label={mark.label && tx(mark.label)}
            className={state === "passed" ? parts.ok : state === "failed" ? parts.bad : parts.muted}
          />
        )}
      </div>
      <div className={styles.main}>
        <div className={styles.row} onContextMenu={onMenu}>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={open}
            tabIndex={current ? 0 : -1}
            data-step-row={at}
            onClick={() => onOpen(!open)}
            onKeyDown={onKeyDown}
            onPointerDown={(e) =>
              grip && startPointerDrag(e, e.currentTarget.parentElement!, { type: STEP_DRAG, payload: String(at) })
            }
          >
            <Method method={step.method} className={styles.verb} />
            <span className={styles.name} title={step.title}>
              {step.title}
            </span>
            {!open && <UrlValues url={urlShown(step.url)} known={doc.known(at)} className={styles.path} />}
          </button>
          {runsFirst && <span className={styles.first}>{tx("runs first")}</span>}
          {says && <span className={clsx(styles.effect, parts.ellipsis)}>{says}</span>}
          {result && <span className={styles.ms}>{formatMs(result.totalMs)}</span>}
          {result?.status != null && (
            <span className={clsx(styles.status, state === "failed" ? parts.bad : parts.ok)}>{result.status}</span>
          )}
          <IconButton icon="more" size="small" title={tx`More for ${step.title}`} onClick={onMenu} />
          <IconButton
            icon="run"
            size="small"
            title={tx`Run ${step.title}`}
            disabled={doc.sending}
            onClick={() => doc.run({ only: at })}
          />
        </div>
        {!open && <Answers place={`${doc.place}:${at}`} />}
        {open && <StepBody doc={doc} at={at} entry={entry} written={written} notices={notices} onDebug={onDebug} />}
      </div>
    </section>
  );
}

const urlShown = (url: string) => url.replace(/^\{\{host\}\}(?=\/)/, "");

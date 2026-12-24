/** A request as a form: its fields from the OpenAPI document, what it needs, headers and checks. */
import { useMemo, useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { SegmentedControl, T } from "@/ui";
import type { EndpointEntry } from "@/workbench/contributions";
import type { FlowStep } from "../flowFile";
import { shownCheck } from "../flowFile";
import { fieldValue, formFields, printHeaders, readBody, readHeaders, setBodyText, setField } from "../form";
import { isNested, setNested } from "../nested";
import { fieldsOf, operationOf } from "../openapi";
import { useApi } from "../project";
import { jsonOf } from "../results";
import { useRuns } from "../runs";
import { seenFields } from "../seen";
import { whereFrom } from "../values";
import { ChecksEditor, subjectsOf } from "./ChecksEditor";
import { FieldRow, labelWidth } from "./FieldRow";
import { jsonHeight, NestedField } from "./NestedField";
import { useStateFor } from "./Parts";
import { SourceEditor } from "./SourceEditor";
import { ValueChip, type Known } from "./Values";
import styles from "./Form.module.css";

const NONE: Readonly<Record<string, string>> = {};

export function RequestForm({
  entry,
  step,
  steps,
  signedIn,
  onChange,
  onSubmit,
  asJson: given,
  onJson,
  wide,
  inFlow,
  rejected = NONE,
  lastBody,
  known,
}: {
  /** The endpoint, when the code has one for this request. */
  entry: EndpointEntry | null;
  step: FlowStep;
  /** The file's requests, to name what this one needs. */
  steps: readonly FlowStep[];
  /** "Sign in" belongs to what it needs. */
  signedIn: boolean;
  onChange: (step: FlowStep) => void;
  onSubmit: () => void;
  /** The body as JSON. The form keeps it itself when nobody else asks. */
  asJson?: boolean;
  onJson?: (on: boolean) => void;
  wide?: boolean;
  /** The flow editor has the checks, and shows what each step uses, itself. */
  inFlow?: boolean;
  /** What the API said about each field, by lower-case name. */
  rejected?: Readonly<Record<string, string>>;
  lastBody?: string | null;
  /** The values its `{{names}}` stand for. */
  known?: Known;
}) {
  const openapi = useApi((s) => s.openapi);
  const [editing, setEditing] = useState<"headers" | "checks" | null>(null);
  const route = entry?.url ?? "";
  const documented = useMemo(() => {
    const op = entry && operationOf(openapi, step.method, entry.url);
    return openapi && op ? fieldsOf(openapi, op) : null;
  }, [openapi, entry, step.method]);
  const runs = useRuns((s) => s.runs);
  const exchanges = useRuns((s) => s.exchanges);
  const seen = useMemo(
    () => (documented || !entry ? [] : seenFields(entry, runs, exchanges).names),
    [documented, entry, runs, exchanges],
  );
  const fields = useMemo(() => formFields(step, route, documented, seen), [step, route, documented, seen]);
  const [own, setOwn] = useStateFor(`${step.method} ${route || step.id}`, false);
  const asJson = given ?? own;
  const body = useMemo(() => readBody(step.body), [step.body]);
  const textBody = asJson || body === null;
  const shown = fields.filter(
    (f) =>
      !(textBody && f.in === "body") &&
      // Headers have a line of their own; a required one is asked for.
      (f.in !== "header" || f.required),
  );
  const needs = [
    ...(signedIn ? [tx("Sign in")] : []),
    ...step.needs.map((id) => steps.find((s) => s.id === id)?.title ?? id),
  ];
  const headers = step.headers.filter(([k]) => !/^content-type$/i.test(k));
  const hasBody = textBody && (step.body.trim() !== "" || !/^(?:GET|HEAD|DELETE)$/.test(step.method));
  const subjects = useMemo(() => subjectsOf(jsonOf(lastBody)), [lastBody]);
  const row = (f: (typeof shown)[number]) =>
    f.in === "body" && f.name && isNested(f, body?.[f.name]) ? (
      <NestedField
        key={`${route}:${f.name}`}
        field={f}
        value={body?.[f.name]}
        path={[f.name]}
        rejected={rejected}
        onChange={(path, value) => onChange(setNested(step, path, value))}
        onSubmit={onSubmit}
      />
    ) : (
      <FieldRow
        key={`${f.in}:${f.name}`}
        field={f}
        value={fieldValue(step, route, f)}
        problem={rejected[f.name.toLowerCase()]}
        known={known}
        onChange={(text) => onChange(setField(step, route, f, text))}
        onSubmit={onSubmit}
      />
    );
  // Those with a field of their own say it there.
  const told = new Set(
    shown.flatMap((f) => /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(fieldValue(step, route, f))?.[1] ?? []),
  );
  const others = [...(known?.values.values() ?? [])].filter((v) => !told.has(v.name) && !/^(?:host|baseUrl)$/i.test(v.name));
  const inPath = shown.filter((f) => f.in === "path");
  return (
    <div className={clsx(styles.form, wide && styles.wide)} style={labelWidth(shown)} data-api-form>
      {inPath.map(row)}
      {(hasBody || shown.some((f) => f.in === "body")) && (
        <div className={styles.bodyHead}>
          <span className={styles.label}>
            <T>Body</T>
          </span>
          <SegmentedControl
            aria-label="Body"
            value={textBody ? "json" : "form"}
            options={[
              { value: "form", label: "Form", disabled: body === null, detail: "Each value in its own field" },
              { value: "json", label: "JSON", detail: "The whole body as JSON" },
            ]}
            onChange={(v) => (onJson ?? setOwn)(v === "json")}
          />
        </div>
      )}
      {shown.filter((f) => f.in === "body").map(row)}
      {hasBody && (
        <div className={styles.text} style={{ height: jsonHeight(step.body) }}>
          <SourceEditor
            value={step.body}
            language="json"
            path="body.json"
            label={tx("Request body")}
            onChange={(text) => onChange(setBodyText(step, text))}
            onSubmit={onSubmit}
          />
        </div>
      )}
      {shown.filter((f) => f.in !== "path" && f.in !== "body").map(row)}
      {others.map((v) => (
        <div key={v.name} className={styles.field}>
          <span className={clsx(styles.label, styles.mono)} title={`{{${v.name}}}`}>
            {v.name}
          </span>
          <span className={styles.stands}>
            <ValueChip value={v} />
            <span className={clsx(styles.label, styles.small)} title={whereFrom(v, known!.steps)}>
              {whereFrom(v, known!.steps)}
            </span>
          </span>
        </div>
      ))}
      {needs.length > 0 && (
        <div className={styles.field}>
          <span className={styles.label}>
            <T>Needs</T>
          </span>
          <span className={clsx(styles.mono, styles.label)} title={needs.join(", ")}>
            {needs.join(", ")}
          </span>
        </div>
      )}
      <div className={styles.field}>
        <span className={styles.label}>
          <T>Headers</T>
        </span>
        <button
          type="button"
          className={styles.line}
          aria-expanded={editing === "headers"}
          title={tx("Edit Headers")}
          onClick={() => setEditing(editing === "headers" ? null : "headers")}
        >
          {headers.length ? (
            headers.map(([k, v]) => `${k}: ${v}`).join(", ")
          ) : (
            <span className={styles.empty}>{tx("none")}</span>
          )}
        </button>
        {editing === "headers" && (
          <div className={clsx(styles.text, styles.open)}>
            <HeadersText headers={step.headers} onChange={(next) => onChange({ ...step, headers: next })} />
          </div>
        )}
      </div>
      {!inFlow && (
        <div className={styles.field}>
          <span className={styles.label}>
            <T>Checks</T>
          </span>
          <button
            type="button"
            className={styles.line}
            aria-expanded={editing === "checks"}
            title={tx("Edit Checks")}
            onClick={() => setEditing(editing === "checks" ? null : "checks")}
          >
            {step.checks.length ? (
              step.checks.map((c) => shownCheck(c, step).replace(/^Status/, "status")).join(", ")
            ) : (
              <span className={styles.empty}>{tx("none")}</span>
            )}
          </button>
          {editing === "checks" && (
            <div className={styles.open}>
              <ChecksEditor
                checks={step.checks}
                subjects={subjects}
                onChange={(checks) => onChange({ ...step, checks })}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** `Name: value` lines. Kept as typed here, so a half-written line isn't lost. */
function HeadersText({
  headers,
  onChange,
}: {
  headers: [string, string][];
  onChange: (h: [string, string][]) => void;
}) {
  const [text, setText] = useState(() => printHeaders(headers));
  return (
    <textarea
      className={clsx(styles.headersText, styles.mono)}
      rows={Math.max(2, headers.length + 1)}
      spellCheck={false}
      aria-label={tx("Headers")}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(readHeaders(e.target.value));
      }}
    />
  );
}

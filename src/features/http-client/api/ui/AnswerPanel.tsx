/** What the chosen step got back, beside it: pick a value to check it or pass it on. */
import { useState, type ReactNode } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { formatBinding, hostBinding } from "@/platform/keymap";
import { Button, IconButton, Spinner, T } from "@/ui";
import type { Check } from "../flowFile";
import type { StepRun } from "../flowRun";
import { addCheck, addPass, applyEdits, type Edits } from "../httpEdit";
import type { HttpFile } from "../httpFile";
import { stepIsStale } from "../httpRun";
import type { JsonLeaf } from "../jsonLines";
import { troubleOf } from "../runs";
import { isSecretName, passName } from "../values";
import { TraceNotice } from "./Notices";
import { parts, useStateFor } from "./Parts";
import { ResultView, type AnswerTab, type ResultViewProps } from "./ResultView";
import { Elapsed, RunTrouble } from "./SendState";
import type { StepsDoc, Written } from "./stepsDoc";
import styles from "./Editor.module.css";

/** `null` has no literal the form can compare, but "is not set" says it. */
const checkOf = ({ path, value }: JsonLeaf): Check =>
  value === "null" ? { subject: path, op: "isNotSet", value: "" } : { subject: path, op: "is", value };

function Picked({
  doc,
  at,
  leaf,
  onWritten,
}: {
  doc: StepsDoc;
  at: number;
  leaf: JsonLeaf;
  onWritten: (w: Written) => void;
}) {
  const [wrote, setWrote] = useStateFor<{ says: string; texts: [string, string] } | null>(`${at}\n${leaf.path}`, null);
  // After another change, Undo here would take back that one.
  const done = wrote?.texts.includes(doc.file.text) ? wrote.says : null;
  const step = doc.file.steps[at]!;
  const check = checkOf(leaf);
  const checked = step.checks.some((c) => c.subject === check.subject && c.op === check.op && c.value === check.value);
  const passed = step.passes.find((p) => p.from === leaf.path);
  const secret = isSecretName(leaf.path);
  const taken = new Set(doc.file.steps.flatMap((s) => s.passes.map((p) => p.name)));
  const name = passed?.name ?? passName(leaf.path, step, taken);
  const write = (w: Written, make: (file: HttpFile) => Edits, says: string) => {
    let texts: [string, string] | null = null;
    const made = doc.edit((file) => {
      const edits = make(file);
      if (edits) texts = [file.text, applyEdits(file.text, edits)];
      return edits;
    });
    if (!made || !texts) return;
    setWrote({ says, texts });
    onWritten(w);
  };
  return (
    <div className={styles.foot}>
      <span className={styles.footText} role="status" title={`${leaf.path} ${leaf.value}`}>
        {done ?? (
          <>
            <b>{leaf.path}</b> {secret ? tx("looks like a secret") : tx`is ${leaf.value}`}
          </>
        )}
      </span>
      {done && (
        <>
          <IconButton icon="undo" size="small" title="Undo" onClick={() => (doc.undo(), setWrote(null))} />
          <IconButton icon="file-http" size="small" title="Show Source" onClick={() => doc.showSource(at)} />
        </>
      )}
      <span
        className={clsx((checked || secret) && styles.reasoned)}
        title={secret ? tx("A secret isn't written in the file.") : checked ? tx("Already checked") : undefined}
      >
        <Button
          size="small"
          disabled={checked || secret}
          onClick={() =>
            write(
              { step: at, kind: "check", index: step.checks.length },
              (file) => addCheck(file, at, check),
              tx`Added to the checks of “${step.title}”`,
            )
          }
        >
          Check This
        </Button>
      </span>
      <span
        className={clsx(passed && styles.reasoned)}
        title={passed ? tx`Passed on as ${passed.name}` : tx`Later steps get it as ${name}`}
      >
        <Button
          size="small"
          disabled={!!passed}
          onClick={() =>
            write(
              { step: at, kind: "pass", index: step.passes.length },
              (file) => addPass(file, at, { from: leaf.path, name }),
              tx`Passed on as ${name}`,
            )
          }
        >
          Pass On
        </Button>
      </span>
    </div>
  );
}

export function AnswerPanel({
  doc,
  at,
  node,
  since,
  below,
  onSaveAsFlow,
  onWritten,
  runAll,
}: {
  doc: StepsDoc;
  at: number;
  /** Shown instead of an answer: a question before it is sent, why it couldn't be. */
  node?: ReactNode;
  since?: ResultViewProps["since"];
  below?: ReactNode;
  onSaveAsFlow?: () => void;
  onWritten: (w: Written) => void;
  runAll: () => void;
}) {
  const last: StepRun | null = doc.results[at] ?? null;
  const step = doc.file.steps[at];
  const [tab, setTab] = useState<AnswerTab>("response");
  const id = last?.result?.exchange ?? null;
  const [leaf, setLeaf] = useStateFor<JsonLeaf | null>(id, null);
  let body: ReactNode;
  if (node) body = <div className={styles.answerNode}>{node}</div>;
  else if (!step) body = null;
  else if (last?.live || (last && !last.result && !last.run.done))
    body = (
      <div className={styles.idle} role="status">
        <Spinner size={14} />
        <span className={parts.muted}>
          {last.live ? (
            <>
              <T>Sending</T> {last.run.info.startedMs !== null && <Elapsed from={last.run.info.startedMs} />}
            </>
          ) : (
            <T>Waiting for the step before it</T>
          )}
        </span>
      </div>
    );
  else if (last?.result && troubleOf(last.result))
    body = (
      <RunTrouble
        result={last.result}
        profile={last.run.info.steps[last.step]?.profile ?? null}
        run={runAll}
      />
    );
  else if (last?.result?.state === "skipped")
    body = (
      <div className={clsx(styles.idle, parts.muted)}>
        <T>Not sent: a step before it failed.</T>
      </div>
    );
  else if (last?.result)
    body = (
      <>
        {stepIsStale(last.run, step, doc.file.text) && (
          <div className={clsx(styles.stale, parts.muted)}>
            <T>The request changed since this answer.</T>
          </div>
        )}
        <ResultView
          key={`${last.run.info.id}:${last.step}`}
          run={last.run}
          step={last.step}
          since={since}
          passedBy={(name) => {
            const by = doc.file.steps.slice(0, at).findLastIndex((s) => s.passes.some((p) => p.name === name));
            return by < 0 ? null : by;
          }}
          notices={<TraceNotice result={last.result} />}
          onSaveAsFlow={onSaveAsFlow}
          tabs={{ shown: tab, onShow: setTab, picked: leaf?.path ?? null, onPick: setLeaf }}
        />
        {leaf ? (
          <Picked doc={doc} at={at} leaf={leaf} onWritten={onWritten} />
        ) : (
          (tab === "response" || tab === "data") &&
          id && (
            <div className={clsx(styles.foot, parts.muted)}>
              <T>Select a value to check it or pass it on.</T>
            </div>
          )
        )}
      </>
    );
  else
    body = (
      <div className={styles.idle}>
        <span className={parts.muted}>
          <T>Not sent yet.</T>
        </span>
        <Button size="small" disabled={doc.sending} onClick={() => doc.run({ only: at })}>
          Send
        </Button>
        <span className={clsx(parts.muted, parts.sectionNote)}>
          {tx`${formatBinding(hostBinding("Meta+Enter"))} to send`}
        </span>
      </div>
    );
  return (
    <section className={styles.answer} aria-label={tx("Answer")}>
      {body}
      {below && <div className={styles.below}>{below}</div>}
    </section>
  );
}

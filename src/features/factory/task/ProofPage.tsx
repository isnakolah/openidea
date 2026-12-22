/** Recorded evidence, opened at the moment that matters: what it proves first, the raw record last. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { Proof } from "@/platform/ipc";
import { Icon, Spinner } from "@/ui";
import { bytes } from "../shared/format";
import { proofFailed, proofInFull, proofName } from "../shared/proof-name";
import { Tag } from "../shared/ui";
import { useFactory } from "../store";
import { resultsOf, runOf, stepsOf, type RunResult } from "./log";
import { Card, CheckRow } from "./parts";
import { parsePatch } from "./patch";
import { PatchView } from "./PatchView";
import { mediaSource, useProof } from "./proof";
import styles from "./task.module.css";

function Recording({ src, proof }: { src: string; proof: Proof }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el || proof.momentMs === null) return;
    const seek = () => void (el.currentTime = proof.momentMs! / 1000);
    if (el.readyState >= 1) seek();
    else el.addEventListener("loadedmetadata", seek, { once: true });
    return () => el.removeEventListener("loadedmetadata", seek);
  }, [proof]);
  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption -- a screen recording without speech
    <video ref={video} className={styles.media} src={src} controls aria-label={proofName(proof)} />
  );
}

function Fold({ title, start = false, children }: { title: string; start?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <section className={styles.fold}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        {title}
      </button>
      {open && children}
    </section>
  );
}

/** Results shown at once; what failed comes first. */
const SHOWN = 20;

function Results({ results }: { results: readonly RunResult[] }) {
  const tx = useTx();
  const passed = results.filter((r) => r.ok).length;
  const all = passed === results.length;
  const [open, setOpen] = useState(false);
  const long = results.length > SHOWN + 5;
  return (
    <Card
      tone={all ? undefined : "bad"}
      icon={
        <span className={all ? styles.passed : styles.failed}>
          <Icon name={all ? "check" : "warning"} size={14} />
        </span>
      }
      title={tx`${passed} of ${results.length} passed`}
      side={
        long && (
          <button type="button" className={styles.link} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? tx("Show Less") : tx("Show All")}
          </button>
        )
      }
    >
      <ul className={styles.checks}>
        {(long && !open ? results.slice(0, SHOWN) : results).map((r) => (
          <li key={`${r.ok} ${r.text} ${r.note}`} className={`${styles.check} ${r.ok ? styles.passed : styles.failed}`}>
            <Icon name={r.ok ? "check" : "close"} size={12} />
            <span>{r.text}</span>
            <em>{[r.note, r.times > 1 && `×${r.times}`].filter(Boolean).join(" · ")}</em>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** A log: its results as a list, and the command and the output as they were for whoever wants them. */
function Log({ text }: { text: string }) {
  const tx = useTx();
  const run = useMemo(() => runOf(text), [text]);
  const output = run ? run.output : text;
  const results = useMemo(() => resultsOf(output), [output]);
  return (
    <>
      {results.length > 0 && <Results results={results} />}
      {output ? (
        <Fold title={tx("Output")} start={results.length === 0}>
          <pre className={styles.log}>{output}</pre>
        </Fold>
      ) : (
        <p className={styles.quiet}>{tx("The run printed nothing.")}</p>
      )}
      {run && (
        <Fold title={tx("Command")}>
          <pre className={styles.log}>{stepsOf(run.command)}</pre>
        </Fold>
      )}
    </>
  );
}

/** The checks of the task this is evidence for. */
function Proves({ proof, task }: { proof: Proof; task: number }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(task));
  const checks = detail?.checks.filter((c) => c.proof.some((p) => p.digest === proof.digest)) ?? [];
  if (!checks.length) return null;
  return (
    <Card title={checks.length === 1 ? tx("The check it answers") : tx`The ${checks.length} checks it answers`}>
      <ul className={styles.checks}>
        {checks.map((c) => (
          <CheckRow key={c.id} check={c} whole />
        ))}
      </ul>
    </Card>
  );
}

export function ProofPage({ proof, task }: { proof: Proof; task: number }) {
  const tx = useTx();
  const loaded = useProof(proof);
  const media = loaded.state === "ready" ? mediaSource(loaded.data) : null;
  const text = loaded.state === "ready" ? loaded.data.text : null;
  const [outcome, ...facts] = (proof.detail ?? "").split(", ");
  const passed = outcome === "passed";
  const failed = proofFailed(proof);
  return (
    <div className={styles.document}>
      <h1 title={proofInFull(proof)}>{proofName(proof)}</h1>
      <div className={styles.tags}>
        {(passed || failed) && <Tag tone={passed ? "success" : "danger"}>{passed ? tx("Passed") : tx("Failed")}</Tag>}
        <span>
          {[
            ...(passed ? facts : [proof.detail]).map((f) => f?.replace(/^(commit [0-9a-f]{7})[0-9a-f]+$/, "$1")),
            bytes(proof.bytes),
            tx("Recorded by the factory"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      {proof.kind !== "log" && <Proves proof={proof} task={task} />}
      {!proof.available ? (
        <p>{tx("The recorded file is no longer on this machine. Its result is still in the history.")}</p>
      ) : loaded.state === "loading" ? (
        <div className={styles.waiting}>
          <Spinner size={18} />
        </div>
      ) : loaded.state === "failed" ? (
        <p role="alert">{tx`Can't open it: ${loaded.why}`}</p>
      ) : media?.type === "video" ? (
        <Recording src={media.src} proof={proof} />
      ) : media ? (
        <img className={styles.media} src={media.src} alt={proofName(proof)} />
      ) : proof.kind === "diff" && text ? (
        parsePatch(text).map((f) => (
          <section key={f.path} className={styles.proposed}>
            <h2>
              <small>{f.path}</small>
            </h2>
            <PatchView file={f} />
          </section>
        ))
      ) : text ? (
        <Log text={text} />
      ) : (
        <p>
          {tx("This kind of file can’t be shown here. It is kept at")} <code>{loaded.data.path}</code>
        </p>
      )}
      {proof.kind === "log" && <Proves proof={proof} task={task} />}
    </div>
  );
}

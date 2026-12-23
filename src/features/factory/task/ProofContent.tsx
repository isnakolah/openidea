/** What was recorded, whatever it is: a recording, a picture, a diff, a run or another text. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { Proof } from "@/platform/ipc";
import { Icon, Spinner } from "@/ui";
import { bytes } from "../shared/format";
import { worded } from "../shared/hostWords";
import { proofFailed, proofName } from "../shared/proof-name";
import { Tag } from "../shared/ui";
import { resultsOf, runOf, stepsOf, type RunResult } from "./log";
import { Card } from "./parts";
import { parsePatch } from "./patch";
import { PatchView } from "./PatchView";
import { mediaSource, useProof } from "./proof";
import styles from "./proof.module.css";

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
    <video ref={video} className={styles.media} src={src} controls aria-label={worded(proofName(proof))} />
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
        <span className={all ? styles.good : styles.bad}>
          <Icon name={all ? "check" : "warning"} size={14} />
        </span>
      }
      title={tx`${passed} of ${results.length} passed`}
      side={
        long && (
          <button type="button" className={styles.more} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? tx("Show Less") : tx("Show All")}
          </button>
        )
      }
    >
      <ul className={styles.results}>
        {(long && !open ? results.slice(0, SHOWN) : results).map((r) => (
          <li key={`${r.ok} ${r.text} ${r.note}`} className={r.ok ? styles.good : styles.bad}>
            <Icon name={r.ok ? "check" : "close"} size={12} />
            <span>{r.text}</span>
            <em>{[r.note, r.times > 1 && `×${r.times}`].filter(Boolean).join(" · ")}</em>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** A log: its results as a list unless they are `listed` already, then the command and the output as they were. */
function Log({ text, listed }: { text: string; listed: boolean }) {
  const tx = useTx();
  const run = useMemo(() => runOf(text), [text]);
  const output = run ? run.output : text;
  const results = useMemo(() => resultsOf(output), [output]);
  return (
    <>
      {!listed && results.length > 0 && <Results results={results} />}
      {output ? (
        <Fold title={tx("Output")} start={!listed && results.length === 0}>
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

const wentWell = (detail: string | undefined) => detail === "passed" || detail === "exit code 0";

/** How it went, how big it is and who recorded it. */
export function ProofFacts({ proof }: { proof: Proof }) {
  const tx = useTx();
  const [outcome, ...facts] = (proof.detail ?? "").split(", ");
  const passed = wentWell(outcome);
  const failed = proofFailed(proof);
  return (
    <div className={styles.facts}>
      {(passed || failed) && <Tag tone={passed ? "success" : "danger"}>{passed ? tx("Passed") : tx("Failed")}</Tag>}
      <span>
        {[
          ...(passed ? facts : [outcome, ...facts]).map((f) =>
            worded((f ?? "").replace(/^(commit [0-9a-f]{7})[0-9a-f]+$/, "$1")),
          ),
          bytes(proof.bytes),
          tx("Recorded by the factory"),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
  );
}

/** `listed`: the results of a run are shown beside it already. */
export function ProofContent({ proof, listed = false }: { proof: Proof; listed?: boolean }) {
  const tx = useTx();
  const loaded = useProof(proof);
  if (!proof.available)
    return (
      <p className={styles.quiet}>
        {tx("The recorded file is no longer on this machine. Its result is still in the history.")}
      </p>
    );
  if (loaded.state === "loading")
    return (
      <div className={styles.waiting}>
        <Spinner size={18} />
      </div>
    );
  if (loaded.state === "failed") return <p role="alert">{tx`Can't open it: ${loaded.why}`}</p>;
  const media = mediaSource(loaded.data);
  if (media?.type === "video") return <Recording src={media.src} proof={proof} />;
  if (media) return <img className={styles.media} src={media.src} alt={worded(proofName(proof))} />;
  const { text, path } = loaded.data;
  if (proof.kind === "diff" && text)
    return parsePatch(text).map((f) => (
      <section key={f.path} className={styles.file}>
        <small>{f.path}</small>
        <PatchView file={f} />
      </section>
    ));
  if (text) return <Log text={text} listed={listed} />;
  return (
    <p>
      {tx("This kind of file can’t be shown here. It is kept at")} <code>{path}</code>
    </p>
  );
}

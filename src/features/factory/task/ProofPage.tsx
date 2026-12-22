/** Recorded evidence, opened at the moment that matters. */
import { useEffect, useRef } from "react";
import { useTx } from "@/platform/i18n";
import type { Proof } from "@/platform/ipc";
import { Spinner } from "@/ui";
import { bytes } from "../shared/format";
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
    <video ref={video} className={styles.media} src={src} controls aria-label={proof.title} />
  );
}

export function ProofPage({ proof }: { proof: Proof }) {
  const tx = useTx();
  const loaded = useProof(proof);
  const media = loaded.state === "ready" ? mediaSource(loaded.data) : null;
  const text = loaded.state === "ready" ? loaded.data.text : null;
  return (
    <div className={styles.document}>
      <h1>{proof.title}</h1>
      <p className={styles.quiet}>
        {[proof.detail, bytes(proof.bytes), tx("Recorded by the factory")].filter(Boolean).join(" · ")}
      </p>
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
        <img className={styles.media} src={media.src} alt={proof.title} />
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
        <pre className={styles.log}>{text}</pre>
      ) : (
        <p>
          {tx("This kind of file can’t be shown here. It is kept at")} <code>{loaded.data.path}</code>
        </p>
      )}
    </div>
  );
}

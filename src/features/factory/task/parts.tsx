/** Pieces the pages of a task are made of. */
import clsx from "clsx";
import type { ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { CheckState, Proof, TaskCheck } from "@/platform/ipc";
import { Icon, Spinner, tooltipAttrs } from "@/ui";
import { worded } from "../shared/hostWords";
import { proofName } from "../shared/proof-name";
import { CodeText } from "../shared/ui";
import { mediaSource, useProof } from "./proof";
import styles from "./task.module.css";

export function Card({
  tone,
  icon,
  title,
  side,
  children,
}: {
  tone?: "bad" | "warn" | "good";
  icon?: ReactNode;
  title: ReactNode;
  side?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className={clsx(styles.card, tone && styles[tone])}>
      <header>
        {icon}
        <b>{title}</b>
        {side && <span>{side}</span>}
      </header>
      {children}
    </section>
  );
}

const CHECK: Record<CheckState, { icon: string; word: string; look?: string }> = {
  passed: { icon: "check", word: "passed", look: styles.passed },
  failed: { icon: "close", word: "failed", look: styles.failed },
  running: { icon: "", word: "running" },
  notRun: { icon: "step-pending", word: "not run" },
  noRunner: { icon: "warning", word: "cannot run here", look: styles.warned },
};

/** A check in two lines at most, all of it in the tooltip; `whole` where it is what the page is about. */
export function CheckRow({
  check,
  state = check.state,
  whole = state === "failed",
}: {
  check: TaskCheck;
  state?: CheckState;
  whole?: boolean;
}) {
  const tx = useTx();
  const { icon, word, look } = CHECK[state];
  const proof = state === "passed" || state === "failed" ? check.proof.find((p) => p.available) : undefined;
  return (
    <li className={clsx(styles.check, look)} data-check={state}>
      {state === "running" ? <Spinner size={12} /> : <Icon name={icon} size={12} />}
      <span className={whole ? undefined : styles.short} {...(whole ? {} : tooltipAttrs(check.text, undefined, true))}>
        <CodeText>{check.text}</CodeText>
        {whole && check.test && <small className={styles.quiet}>{tx`Its test: ${check.test}`}</small>}
        {whole && check.untested && <small className={styles.quiet}>{tx`No test: ${check.untested}`}</small>}
      </span>
      {proof ? (
        <button
          type="button"
          className={styles.link}
          onClick={() => void executeAction("factory.task.proof", { proof })}
        >
          {tx(word)}
        </button>
      ) : (
        <em>{tx(word)}</em>
      )}
    </li>
  );
}

/** Recorded evidence as a picture; says so when it can't be shown. */
export function ProofPicture({ proof, mark }: { proof: Proof; mark?: boolean }) {
  const tx = useTx();
  const loaded = useProof(proof);
  if (!proof.available) return <p className={styles.quiet}>{tx("This picture is no longer on this machine.")}</p>;
  if (loaded.state === "loading")
    return (
      <div className={styles.waiting}>
        <Spinner size={16} />
      </div>
    );
  const media = loaded.state === "ready" ? mediaSource(loaded.data) : null;
  if (!media)
    return (
      <p className={styles.quiet}>
        {loaded.state === "failed" ? tx`Can't show the picture: ${loaded.why}` : tx("This is not a picture.")}
      </p>
    );
  return (
    <button
      type="button"
      className={clsx(styles.picture, mark && styles.pictureFailed)}
      aria-label={tx`Open ${worded(proofName(proof))}`}
      onClick={() => void executeAction("factory.task.proof", { proof })}
    >
      <img src={media.src} alt={worded(proofName(proof))} />
    </button>
  );
}

/** Pieces the pages of a task are made of. */
import clsx from "clsx";
import type { ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { CheckState, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Icon, Kbd, Spinner } from "@/ui";
import { MessageText } from "../shared/Message";
import { CodeText } from "../shared/ui";
import { goBack } from "./open";
import { checkState } from "./places";
import { mediaSource, useProof } from "./proof";
import styles from "./task.module.css";

/** Returns to what was left, from anywhere in a task. */
export function BackToWork() {
  const tx = useTx();
  const keys = shortcutLabel("navigate.back");
  return (
    <Button size="small" variant="ghost" onClick={() => void goBack()}>
      {tx("Back to Work")}
      {keys && <Kbd>{keys}</Kbd>}
    </Button>
  );
}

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

export function CheckRow({ check, state = check.state }: { check: TaskCheck; state?: CheckState }) {
  const tx = useTx();
  const { icon, word, look } = CHECK[state];
  const proof = state === "passed" || state === "failed" ? check.proof.find((p) => p.available) : undefined;
  return (
    <li className={clsx(styles.check, look)} data-check={state}>
      {state === "running" ? <Spinner size={12} /> : <Icon name={icon} size={12} />}
      <span>
        <CodeText>{check.text}</CodeText>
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

export function ChecksCard({
  detail,
  letter,
  title,
  side,
  note,
}: {
  detail: TaskDetail;
  letter?: string;
  title: ReactNode;
  side?: ReactNode;
  note?: ReactNode;
}) {
  return (
    <Card title={title} side={side}>
      <ul className={styles.checks}>
        {detail.checks.map((c) => (
          <CheckRow key={c.id} check={c} state={checkState(c, letter)} />
        ))}
      </ul>
      {note && <p className={styles.quiet}>{note}</p>}
    </Card>
  );
}

/** Names and values in two columns; an empty value leaves its line out. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  const tx = useTx();
  return (
    <dl className={styles.facts}>
      {rows.map(
        ([name, value]) =>
          value != null &&
          value !== "" && (
            <div key={name}>
              <dt>{tx(name)}</dt>
              <dd>{typeof value === "string" ? <MessageText text={value} /> : value}</dd>
            </div>
          ),
      )}
    </dl>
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
      aria-label={tx`Open ${proof.title}`}
      onClick={() => void executeAction("factory.task.proof", { proof })}
    >
      <img src={media.src} alt={proof.title} />
    </button>
  );
}

/** Lines that lead somewhere: what changed, the proof, the conversation. */
export function Ways({
  rows,
}: {
  rows: readonly { icon: string; label: string; detail: string; run?: () => void; look?: "warn" }[];
}) {
  return (
    <ul className={styles.ways}>
      {rows.map((r) => (
        <li key={r.label}>
          <Icon name={r.icon} size={14} />
          {r.run ? (
            <button type="button" className={styles.link} onClick={r.run}>
              {r.label}
            </button>
          ) : (
            <span>{r.label}</span>
          )}
          <small className={clsx(r.look === "warn" && styles.warned)}>{r.detail}</small>
        </li>
      ))}
    </ul>
  );
}

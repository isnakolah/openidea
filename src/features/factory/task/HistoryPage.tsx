/** Everything that happened to a task, beside what changed between its candidates. */
import { useMemo } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Icon } from "@/ui";
import { ProofChip } from "../shared/Message";
import { clock, day, duration, money } from "../shared/format";
import { Avatar, personLabel, TaskRef } from "../shared/ui";
import { PatchFiles } from "./ChangesPage";
import { traceOf } from "./history";
import { showMessage, showTab } from "./open";
import { Card, ProofPicture } from "./parts";
import { pictureOf } from "./places";
import styles from "./task.module.css";

function Trace({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const trace = useMemo(() => traceOf(detail), [detail]);
  return (
    <ol className={styles.trace}>
      {trace.map((e, i) => {
        const member = detail.people.find((m) => m.name === e.who);
        const today = day(e.atMs);
        const newDay = i > 0 && today !== day(trace[i - 1]!.atMs);
        return (
          <li key={e.id}>
            {newDay && <h4>{today}</h4>}
            <button type="button" onClick={() => void showMessage(e.id)}>
              <time>{clock(e.atMs)}</time>
              {e.who === "Factory" ? (
                <span className={styles.factoryMark}>
                  <Icon name="check" size={12} />
                </span>
              ) : (
                <Avatar name={e.who} member={member} size="small" />
              )}
              <span>{e.text}</span>
            </button>
            {(e.candidate || e.proof.length > 0 || e.links.length > 0 || e.access) && (
              <div>
                {e.candidate && (
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() =>
                      void showTab({ task: detail.card.id, view: "changes", letter: e.candidate!, against: null }, true)
                    }
                  >
                    {tx`Candidate ${e.candidate}`}
                  </button>
                )}
                {e.proof.map((p) => (
                  <button
                    key={p.digest}
                    type="button"
                    className={styles.link}
                    onClick={() => void executeAction("factory.task.proof", { proof: p })}
                  >
                    {p.title}
                  </button>
                ))}
                {e.links.map((id) => (
                  <TaskRef key={id} id={id} />
                ))}
                {e.access && <code>{e.access}</code>}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Two rounds side by side: their pictures, the check that turned, and the files between them. */
function Rounds({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const to = detail.candidates.at(-1);
  const from = detail.candidates.at(-2);
  if (!to) return <p className={styles.quiet}>{tx("No candidate was handed over yet.")}</p>;
  const round = detail.rounds.find((r) => r.number === to.round);
  const pictures = [from, to].flatMap((c) => {
    const proof = c && pictureOf(detail, c.letter);
    return c && proof ? [{ candidate: c, proof }] : [];
  });
  return (
    <>
      <h1>
        {from ? tx`What changed between ${from.letter} and ${to.letter}` : tx`What candidate ${to.letter} changed`}
      </h1>
      <p className={styles.quiet}>
        {to.files === 1 ? tx("1 file") : tx`${to.files} files`}, +{to.added} −{to.removed}
        {round?.costUsd != null && ` · ${money(round.costUsd)}`}
        {round?.readyMs != null && ` · ${tx`ready ${duration(round.readyMs - round.askedMs)} after it was asked`}`}
      </p>
      {pictures.length > 0 && (
        <div className={styles.pair}>
          {pictures.map(({ candidate, proof }) => (
            <figure key={candidate.letter}>
              <figcaption>
                <b>{tx`Candidate ${candidate.letter}`}</b> <code>{candidate.commit.slice(0, 7)}</code>
              </figcaption>
              <ProofPicture proof={proof} mark={candidate.state === "returned" || candidate.state === "replaced"} />
            </figure>
          ))}
        </div>
      )}
      {round && round.changed.length > 0 && (
        <Card title={tx("Since the last round")}>
          {round.changed.map((c) => (
            <p key={c.what} className={styles.turned}>
              <span>{c.what}</span>
              {c.before !== null && <span className={styles.failed}>{c.before}</span>}
              {c.before !== null && c.after !== null && <Icon name="arrow-right" size={12} />}
              {c.after !== null && <span className={styles.passed}>{c.after}</span>}
            </p>
          ))}
          {round.rechecked.length > 0 && (
            <p className={styles.quiet}>{tx`Checked again: ${round.rechecked.join(", ")}`}</p>
          )}
        </Card>
      )}
      <PatchFiles detail={detail} letter={to.letter} against={from?.letter ?? null} folded />
    </>
  );
}

export function HistoryPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { card, messages } = detail;
  const first = messages[0];
  const last = messages.at(-1);
  const people = detail.people.filter((m) => m.replacedBy);
  return (
    <div className={styles.columns}>
      <div>
        <h1>{tx`History of #${card.id}`}</h1>
        <p className={styles.quiet}>
          {[
            first && last && tx`${clock(first.atMs)} to ${clock(last.atMs)}`,
            card.returns === 1 ? tx("sent back once") : card.returns > 1 ? tx`sent back ${card.returns} times` : null,
            card.state === "done" ? money(card.costUsd) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <Trace detail={detail} />
        {people.map((m) => (
          <p key={m.name} className={styles.quiet}>
            {tx`${personLabel(m.replacedBy!)} replaced ${personLabel(m.name, m)}`}
          </p>
        ))}
        {detail.cleanup && (
          <p
            className={styles.quiet}
          >{tx`Worktree cleaned up ${clock(detail.cleanup.atMs)}. Conversation and proof kept.`}</p>
        )}
      </div>
      <div>
        <Rounds detail={detail} />
        {detail.landing && (
          <div className={styles.proofs}>
            {messages
              .flatMap((m) => (m.candidate === detail.landing!.candidate ? m.proof : []))
              .map((p) => (
                <ProofChip key={p.digest} proof={p} />
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Everything that happened to a task, beside what changed between its candidates. */
import { useMemo, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Icon } from "@/ui";
import { MessageView, ProofTag } from "../shared/Message";
import { clock, day, duration, money } from "../shared/format";
import { CodeText, TaskRef } from "../shared/ui";
import { PatchFiles } from "./ChangesPage";
import { groupsOf, traceOf, type TraceEntry } from "./history";
import { openTaskSubView } from "./taskViews";
import { Card, CheckRow, ProofPicture } from "./parts";
import { checkState, pictureOf, proofOf } from "./places";
import styles from "./task.module.css";

/** One line of the record; opened, the message as it was written. */
function Entry({ entry: e, detail }: { entry: TraceEntry; detail: TaskDetail }) {
  const [open, setOpen] = useState(false);
  const extra = e.proof.length > 0 || e.links.length > 0 || (e.access !== null && !e.text.includes(e.access));
  const whole = open ? detail.messages.find((m) => m.id === e.id) : undefined;
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <time>{clock(e.atMs)}</time>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        <span>{e.text}</span>
      </button>
      {whole && <MessageView message={whole} members={detail.people} />}
      {extra && !open && (
        <div>
          {e.proof.map((p) => (
            <ProofTag key={p.digest} proof={p} />
          ))}
          {e.links.map((id) => (
            <TaskRef key={id} id={id} />
          ))}
          {e.access && !e.text.includes(e.access) && <code>{e.access}</code>}
        </div>
      )}
    </li>
  );
}

/** Talk on the way, in one line until somebody wants to read it. */
function Folded({ entries, detail }: { entries: readonly TraceEntry[]; detail: TaskDetail }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const count = entries.length;
  if (open) return entries.map((e) => <Entry key={e.id} entry={e} detail={detail} />);
  return (
    <li className={styles.folded}>
      <button type="button" aria-expanded={false} onClick={() => setOpen(true)}>
        <time>{clock(entries[0]!.atMs)}</time>
        <Icon name="chevron-right" size={12} />
        <span>{tx`${count} messages of the team`}</span>
      </button>
    </li>
  );
}

function Trace({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const groups = useMemo(() => groupsOf(traceOf(detail)), [detail]);
  const starts = groups.map(({ rows: [first] }) => (Array.isArray(first) ? first[0]! : first!));
  return groups.map((g, i) => {
    const today = day(starts[i]!.atMs);
    const newDay = i > 0 && today !== day(starts[i - 1]!.atMs);
    return (
      <section key={starts[i]!.id} className={styles.chapter}>
        {(g.candidate !== null || newDay) && (
          <h2>
            {g.candidate !== null && (
              <button
                type="button"
                className={styles.link}
                onClick={() =>
                  void openTaskSubView(detail.card.id, "changes", { letter: g.candidate!, against: null })
                }
              >
                {tx`Try ${g.candidate}`}
              </button>
            )}
            {newDay && <small>{today}</small>}
          </h2>
        )}
        <ol className={styles.trace}>
          {g.rows.map((r) =>
            Array.isArray(r) ? (
              <Folded key={r[0]!.id} entries={r} detail={detail} />
            ) : (
              <Entry key={r.id} entry={r} detail={detail} />
            ),
          )}
        </ol>
      </section>
    );
  });
}

/** How the checks stand on `letter`: a line when all is well, else what is not, with the rest one click away. */
function Checked({ detail, letter }: { detail: TaskDetail; letter: string }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const checks = detail.checks.map((check) => ({ check, state: checkState(check, letter) }));
  if (!checks.length) return null;
  const passed = checks.filter((c) => c.state === "passed").length;
  const shown = all ? checks : checks.filter((c) => c.state !== "passed");
  return (
    <Card
      tone={passed === checks.length ? "good" : undefined}
      icon={passed === checks.length ? <Icon name="check" size={12} /> : undefined}
      title={tx`${passed} of ${checks.length} checks passed`}
      side={
        passed > 0 && (
          <button type="button" className={styles.link} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? tx("Show Less") : tx("Show All")}
          </button>
        )
      }
    >
      {shown.length > 0 && (
        <ul className={styles.checks}>
          {shown.map(({ check, state }) => (
            <CheckRow key={check.id} check={check} state={state} />
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Two rounds side by side: their pictures, the check that turned, and the files between them. */
function Rounds({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const to = detail.candidates.at(-1);
  const from = detail.candidates.at(-2);
  const against = from?.letter ?? "";
  if (!to) return <p className={styles.quiet}>{tx("Nothing was built yet.")}</p>;
  const round = detail.rounds.find((r) => r.number === to.round);
  const pictures = [from, to].flatMap((c) => {
    const proof = c && pictureOf(detail, c.letter);
    return c && proof ? [{ candidate: c, proof }] : [];
  });
  const recorded = proofOf(detail, to.letter).filter((p) => !pictures.some((s) => s.proof.digest === p.digest));
  return (
    <>
      <h1>{from ? tx`What changed from try ${against} to ${to.letter}` : tx("What changed")}</h1>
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
                <b>{tx`Try ${candidate.letter}`}</b> <code>{candidate.commit.slice(0, 7)}</code>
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
              <span title={c.what}>
                <CodeText>{c.what}</CodeText>
              </span>
              {c.before !== null && <span className={styles.failed}>{c.before}</span>}
              {c.before !== null && c.after !== null && <Icon name="arrow-right" size={12} />}
              {c.after !== null && <span className={styles.passed}>{c.after}</span>}
            </p>
          ))}
        </Card>
      )}
      <Checked detail={detail} letter={to.letter} />
      <PatchFiles detail={detail} letter={to.letter} against={from?.letter ?? null} folded />
      {recorded.length > 0 && (
        <section className={styles.recorded}>
          <h2>{tx("Recorded")}</h2>
          <div>
            {recorded.map((p) => (
              <ProofTag key={p.digest} proof={p} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

export function HistoryPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { card, messages } = detail;
  const first = messages[0];
  const last = messages.at(-1);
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
        {detail.cleanup && (
          <p
            className={styles.quiet}
          >{tx`Worktree cleaned up ${clock(detail.cleanup.atMs)}. Conversation and proof kept.`}</p>
        )}
      </div>
      <div>
        <Rounds detail={detail} />
      </div>
    </div>
  );
}

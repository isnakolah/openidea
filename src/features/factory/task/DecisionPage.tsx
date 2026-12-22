/** One decision with everything needed to make it: what changes, why, the proposal and what it touches. */
import { useMemo } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { MessageText, ProofChip } from "../shared/Message";
import { Avatar, CodeText, Note, personLabel, TaskRef } from "../shared/ui";
import { useFactory } from "../store";
import { BackToWork, Card, ChecksCard, ProofPicture } from "./parts";
import { parsePatch } from "./patch";
import { PatchView } from "./PatchView";
import { waitingDecision } from "./places";
import styles from "./task.module.css";

/** "Today: the card is checked at the end." reads as a card with that heading. */
const headed = (line: string) => /^([^:#`]{2,28}): (.+)$/s.exec(line);
const aboutTask = (line: string) => /^#(\d+):? (.+)$/s.exec(line);

function Proposed({ diff }: { diff: string }) {
  const tx = useTx();
  const files = useMemo(() => parsePatch(diff), [diff]);
  return files.map((f) => (
    <section key={f.path} className={styles.proposed}>
      <h2>
        {tx("Proposed change")}{" "}
        <small>
          {f.path} · +{f.added} −{f.removed} · {tx("not applied")}
        </small>
      </h2>
      <PatchView file={f} />
    </section>
  ));
}

/** What the pull request's description will say: the outcome, the ticket and the checks that proved it. */
function Described({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  return (
    <section className={styles.lines}>
      <h2>{tx("Description")}</h2>
      {detail.goal && (
        <p>
          <CodeText>{detail.goal}</CodeText>
        </p>
      )}
      {detail.ticket && <p className={styles.quiet}>{tx`Ticket: ${detail.ticket.key}`}</p>}
      <ChecksCard detail={detail} title={tx("Checks")} />
    </section>
  );
}

export function DecisionPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const all = useFactory((s) => s.factory?.decisions);
  const cards = useFactory((s) => s.factory?.cards);
  const decision = waitingDecision(detail, all ?? []);
  if (!decision)
    return (
      <>
        <Note tone="info" action={<BackToWork />}>
          {tx("This was decided. The conversation has the answer.")}
        </Note>
        <div className={styles.document}>
          <h1>{detail.card.title}</h1>
          <p>
            <CodeText>{detail.goal}</CodeText>
          </p>
        </div>
      </>
    );
  const sides = decision.impact.flatMap((l) => headed(l) ?? []).length ? decision.impact.filter((l) => headed(l)) : [];
  const about = decision.impact.filter((l) => aboutTask(l));
  const rest = decision.impact.filter((l) => !sides.includes(l) && !about.includes(l));
  const named = new Set(about.map((l) => Number(aboutTask(l)![1])));
  const waits = decision.blocks.filter((id) => !named.has(id) && id !== detail.card.id);
  const picture = decision.proof.find((p) => p.kind === "screenshot" && p.available);
  const others = decision.proof.filter((p) => p !== picture);
  const recommended = decision.options.find((o) => o.recommended);
  const by = detail.people.find((m) => m.name === decision.by);
  return (
    <>
      <Note tone="info" action={<BackToWork />}>
        {tx`You are looking at #${detail.card.id}. Nothing has been changed yet.`}
      </Note>
      <div className={styles.document}>
        <h1>{decision.why ?? decision.question}</h1>
        {sides.length > 0 && (
          <div className={styles.sides}>
            {sides.map((l) => {
              const [, title, text] = headed(l)!;
              return (
                <Card key={l} title={title}>
                  {text!.split("\n").map((p, i) => (
                    // oxlint-disable-next-line react/no-array-index-key -- paragraphs of one text; position is the identity
                    <p key={i} className={i ? styles.quiet : undefined}>
                      {p}
                    </p>
                  ))}
                </Card>
              );
            })}
          </div>
        )}
        {decision.kind === "pullRequest" && <Described detail={detail} />}
        {picture && <ProofPicture proof={picture} />}
        {decision.recommendation && (
          <section className={styles.lines}>
            <h2>
              {recommended
                ? tx`${personLabel(decision.by, by)} recommends: ${recommended.label}`
                : tx`${personLabel(decision.by, by)} recommends`}
            </h2>
            <p className={styles.said}>
              <Avatar name={decision.by} member={by} size="small" />
              <span>
                <MessageText text={decision.recommendation} />
              </span>
            </p>
          </section>
        )}
        {others.length > 0 && (
          <div className={styles.proofs}>
            {others.map((p) => (
              <ProofChip key={p.digest} proof={p} />
            ))}
          </div>
        )}
        {decision.diff && <Proposed diff={decision.diff} />}
        <div className={styles.sides}>
          {(about.length > 0 || waits.length > 0) && (
            <section className={styles.lines}>
              <h2>{tx("What it affects")}</h2>
              <ul className={styles.affects}>
                {about.map((l) => {
                  const [, id, text] = aboutTask(l)!;
                  return (
                    <li key={l}>
                      <TaskRef id={Number(id)} />
                      <span>{text}</span>
                    </li>
                  );
                })}
                {waits.map((id) => (
                  <li key={id}>
                    <TaskRef id={id} />
                    <span>{tx`${cards?.find((c) => c.id === id)?.title ?? ""} waits for the answer.`}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {rest.length > 0 && (
            <section className={styles.lines}>
              <h2>{tx("What comes with it")}</h2>
              <ul>
                {rest.map((l) => (
                  <li key={l}>
                    <span>
                      <MessageText text={l} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

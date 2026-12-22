/** Retrospectives: where the time went, what came back, and at most a few proposals to approve. */
import { useCallback, useEffect, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { BriefLine, FactorySnapshot, Retro, RetroProposal } from "@/platform/ipc";
import { Button, EmptyState, Select, Spinner, T } from "@/ui";
import { factoryClient } from "../client";
import { day, duration } from "../shared/format";
import { LinkedText, Tag, TaskRef } from "../shared/ui";
import { useFactory } from "../store";
import { Problem, Section } from "./parts";
import { change } from "./state";
import styles from "./manage.module.css";

function Brief({ lines, none }: { lines: readonly BriefLine[]; none: string }) {
  const tx = useTx();
  if (lines.length === 0) return <p className={styles.muted}>{tx(none)}</p>;
  return (
    <ul className={styles.lines}>
      {lines.map((l, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines can repeat
        <li key={i}>
          <span>
            <LinkedText>{l.text}</LinkedText>
          </span>
        </li>
      ))}
    </ul>
  );
}

const Tasks = ({ ids }: { ids: readonly number[] }) =>
  ids.map((id, i) => (
    <span key={id}>
      {i > 0 && ", "}
      <TaskRef id={id} />
    </span>
  ));

interface ProposalProps {
  proposal: RetroProposal;
  number: number;
  onAnswer: (approve: boolean) => Promise<void>;
}

function Proposal({ proposal: p, number, onAnswer }: ProposalProps) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const answer = (approve: boolean) => {
    setBusy(true);
    void onAnswer(approve).finally(() => setBusy(false));
  };
  return (
    <article className={styles.proposal} aria-label={p.title}>
      <h4>
        <span className={styles.muted}>{number}</span> {p.title}
      </h4>
      <p>
        <LinkedText>{p.why}</LinkedText>
      </p>
      <div className={styles.answers}>
        {p.approved === null ? (
          <>
            <Button
              size="small"
              variant={number === 1 ? "primary" : "secondary"}
              disabled={busy}
              onClick={() => answer(true)}
            >
              Approve
            </Button>
            <Button size="small" variant="ghost" disabled={busy} onClick={() => answer(false)}>
              Decline
            </Button>
          </>
        ) : (
          <Tag tone={p.approved ? "success" : "quiet"}>{p.approved ? "Approved" : "Declined"}</Tag>
        )}
        <span className={styles.grow} />
        {p.from.length > 0 && (
          <span className={styles.muted}>
            {tx("From")} <Tasks ids={p.from} />
          </span>
        )}
      </div>
    </article>
  );
}

function Review({
  retro,
  onAnswer,
}: {
  retro: Retro;
  onAnswer: (p: RetroProposal, approve: boolean) => Promise<void>;
}) {
  const tx = useTx();
  const most = Math.max(...retro.time.map((t) => t.ms), 1);
  const open = retro.proposals.filter((p) => p.approved === null).length;
  return (
    <div className={styles.two}>
      <div>
        <Section title="Where the time went">
          <div className={styles.times}>
            {retro.time.map((t) => (
              <div key={t.what}>
                <span>{tx(t.what)}</span>
                <i>
                  <i style={{ width: `${(t.ms / most) * 100}%` }} />
                </i>
                <span>{duration(t.ms)}</span>
              </div>
            ))}
          </div>
        </Section>
        <Section title="Sent back, and why">
          <Brief lines={retro.returns} none="Nothing was sent back." />
        </Section>
        <Section title="Found too late">
          <Brief lines={retro.foundLate} none="Nothing was found after it was accepted." />
        </Section>
        <Section title="How the model choices worked out">
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{tx("Work")}</th>
                <th>{tx("Model")}</th>
                <th>{tx("Tasks")}</th>
                <th data-end="">{tx("Sent back")}</th>
                <th data-end="">{tx("Cost")}</th>
              </tr>
            </thead>
            <tbody>
              {retro.models.map((m) => (
                <tr key={`${m.work}:${m.model}`}>
                  <td>{m.work}</td>
                  <td>{m.model}</td>
                  <td>
                    <Tasks ids={m.tasks} />
                  </td>
                  <td data-end="">{m.sentBack}</td>
                  <td data-end="">{m.costUsd === null ? tx("Unknown") : `$${m.costUsd.toFixed(2)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        {retro.limitsHit.length > 0 && (
          <Section title="Limits that were reached">
            <Brief lines={retro.limitsHit} none="" />
          </Section>
        )}
        {retro.access.length > 0 && (
          <Section title="Access that was asked for">
            <Brief lines={retro.access} none="" />
          </Section>
        )}
      </div>
      <div>
        <Section
          title="Proposals"
          note={open > 0 ? tx("Each becomes a linked task only if you approve it.") : undefined}
        >
          {retro.proposals.length === 0 ? (
            <p className={styles.muted}>
              <T>Nothing worth changing was found.</T>
            </p>
          ) : (
            retro.proposals.map((p, i) => (
              <Proposal key={p.id} proposal={p} number={i + 1} onAnswer={(approve) => onAnswer(p, approve)} />
            ))
          )}
        </Section>
        <Agreed />
      </div>
    </div>
  );
}

/** What was agreed earlier and what the team learned stand in Health, with what each of them changed. */
function Agreed() {
  const tx = useTx();
  return (
    <div className={styles.answers}>
      <span className={styles.muted}>{tx("What was agreed earlier, what the team learned and what it changed:")}</span>
      <Button size="small" onClick={() => void executeAction("factory.health.open")}>
        Open Health
      </Button>
    </div>
  );
}

export function RetroSection({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [retros, setRetros] = useState<Retro[] | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(
    () =>
      factoryClient()
        .retros()
        .then(
          (list) => (setRetros(list), setError(null)),
          (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
        ),
    [],
  );
  useEffect(() => void read(), [read]);
  const sorted = [...(retros ?? [])].sort((a, b) => b.toMs - a.toMs);
  const retro = sorted.find((r) => r.id === shown) ?? sorted[0];
  const make = async () => {
    setBusy(true);
    try {
      const made = await factoryClient().retroMake(sorted[0]?.toMs ?? null);
      await read();
      setShown(made.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const finished = factory.cards.some((c) => c.state === "done");
  const button = (
    <Button size="small" disabled={busy || !finished} onClick={() => void make()}>
      Look Back Now
    </Button>
  );
  if (!retros && !error)
    return (
      <EmptyState title="Reading the retrospectives…">
        <Spinner size={14} />
      </EmptyState>
    );
  if (!retro)
    return (
      <EmptyState title={error ?? "No retrospective yet"} actions={button}>
        {!error && (
          <T>
            One is made after every ten finished tasks, when the goal is met, or when you ask. It looks at finished
            tasks only.
          </T>
        )}
      </EmptyState>
    );
  return (
    <div className={styles.pane}>
      <div className={styles.answers}>
        {sorted.length > 1 ? (
          <Select
            aria-label="Retrospective"
            value={retro.id}
            options={sorted.map((r) => ({
              value: r.id,
              label: `${r.title}, ${day(r.fromMs)} – ${day(r.toMs)}`,
              verbatim: true,
            }))}
            onChange={setShown}
          />
        ) : (
          <b>{`${retro.title}, ${day(retro.fromMs)} – ${day(retro.toMs)}`}</b>
        )}
        <span className={styles.muted}>
          {retro.askedBy === "You"
            ? tx`${retro.done} tasks done · asked for by you`
            : tx`${retro.done} tasks done · made by the factory`}
        </span>
        <span className={styles.grow} />
        {busy && <Spinner size={14} />}
        {button}
      </div>
      {error && <Problem>{error}</Problem>}
      <Review
        key={retro.id}
        retro={retro}
        onAnswer={async (p, approve) => {
          if (await change({ type: "answerProposal", proposal: p.id, approve })) await read();
        }}
      />
    </div>
  );
}

/** The same retrospective outside the Factory tab: in the Plan tab. */
export function RetroPane() {
  const factory = useFactory((s) => s.factory);
  return factory ? <RetroSection factory={factory} /> : null;
}

/** Before and after a round: the same moves played on two candidates, and what changed between them. */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import { Button, Icon, SegmentedControl, Spinner } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { frameAt, sameMoves, telling } from "./clip";
import { ClipTrack, usePlayer } from "./ClipView";
import { Bar, CandidateChip, clockOf } from "./parts";
import { Picture } from "./Picture";
import { lastRound, pairOf, stepsOf, versionOf, type Step } from "./place";
import { act, errorText, usePlace } from "./source";
import styles from "./Game.module.css";

type Side = "before" | "after" | "both";

export function RoundView() {
  const tx = useTx();
  const { detail, factory, clips } = usePlace();
  const [side, setSide] = useState<Side>("both");
  const pair = detail && pairOf(detail);
  const before = pair && clips.get(pair.before.proof.digest);
  const after = pair && clips.get(pair.after.proof.digest);
  const player = usePlayer(pair?.after.proof.digest ?? "", after?.durationMs ?? 0, after ? telling(after) : 0);
  if (!detail || !pair) return null;
  const round = detail.rounds.find((r) => r.number === pair.after.candidate.round) ?? lastRound(detail);
  const earlier = versionOf(detail, factory, pair.before.candidate);
  const newest = Math.max(0, ...(factory?.versions.map((v) => v.number) ?? []));
  const became = versionOf(detail, factory, pair.after.candidate);
  const half = (which: Exclude<Side, "both">) => {
    const clip = which === "before" ? before : after;
    const words = which === "before" ? tx("Before") : tx("After");
    const what =
      which === "before"
        ? earlier === null
          ? tx`Candidate ${pair.before.candidate.letter}`
          : tx`Version ${earlier}`
        : became === null
          ? tx`Candidate ${pair.after.candidate.letter}, for Version ${newest + 1}`
          : tx`Version ${became}`;
    return clip ? (
      <Picture
        key={which}
        className={styles.half}
        src={frameAt(clip, player.ms)}
        alt={`${words}: ${what}`}
        pill={
          <>
            <b>{words}</b> · {what}
          </>
        }
      />
    ) : (
      <div key={which} className={styles.half}>
        {clip === undefined ? <Spinner size={16} /> : tx("This recording is not a clip of the game")}
      </div>
    );
  };
  return (
    <>
      <Bar state={tx`Round ${pair.after.candidate.round} of #${detail.card.id}`}>
        <SegmentedControl<Side>
          aria-label="Compare"
          value={side}
          options={[
            { value: "before", label: "Before" },
            { value: "after", label: "After" },
            { value: "both", label: "Side by Side" },
          ]}
          onChange={setSide}
        />
        <CandidateChip candidate={pair.after.candidate} />
      </Bar>
      <div className={styles.pair}>
        {side !== "after" && half("before")}
        {side !== "before" && half("after")}
      </div>
      {after && (
        <ClipTrack clip={after} player={player}>
          {before && (
            <span className={styles.time}>
              {sameMoves(before, after) ? tx("Same moves in both") : tx("The moves differ")}
            </span>
          )}
        </ClipTrack>
      )}
      <div className={styles.strip}>
        <section>
          {round && round.changed.length > 0 && (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{tx("What changed")}</th>
                  <th>{tx("Before")}</th>
                  <th>{tx("After")}</th>
                </tr>
              </thead>
              <tbody>
                {round.changed.map((line) => (
                  <tr key={line.what}>
                    <td>{line.what}</td>
                    <td>{line.before}</td>
                    <td>
                      <b>{line.after}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        {round && (
          <section>
            <p className={styles.took}>
              {round.readyMs !== null && (
                <b>{tx`Ready ${Math.max(1, Math.round((round.readyMs - round.askedMs) / 60_000))} min after you asked`}</b>
              )}
              {round.costUsd !== null && <span>{tx`Round ${round.number} cost $${round.costUsd.toFixed(2)}`}</span>}
            </p>
            <Steps steps={stepsOf(detail, round)} />
            <Criterion round={round.number} />
          </section>
        )}
      </div>
    </>
  );
}

function Steps({ steps }: { steps: Step[] }) {
  const tx = useTx();
  const people = usePlace((s) => s.detail?.people);
  const name = (who: string) => people?.find((m) => m.name === who)?.label ?? who;
  const words = {
    pinned: (s: Step) => tx`You pinned “${s.text}”`,
    handed: (s: Step) => tx`${name(s.who)} handed over candidate ${s.text}`,
    tested: (s: Step) => tx`${name(s.who)} played it: ${s.text}`,
  };
  return (
    <dl className={styles.steps}>
      {steps.map((s) => (
        <div key={`${s.atMs}${s.what}`}>
          <dt>{clockOf(s.atMs)}</dt>
          <dd>{words[s.what](s)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Makes what was asked in the round a check every later version must pass. */
function Criterion({ round }: { round: number }) {
  const tx = useTx();
  const { detail, task } = usePlace();
  const asked = detail?.messages.find((m) => m.pin && m.round === round);
  if (!asked || task === null || detail?.checks.some((c) => c.text === asked.text)) return null;
  const add = () =>
    act({ type: "addCriterion", task, text: asked.text, message: asked.id }).catch((e: unknown) =>
      notifications().notify({ level: "error", title: tx("The criterion was not added"), body: errorText(e) }),
    );
  return (
    <div className={styles.card}>
      <h3>
        <Icon name="check" size={14} /> {tx`Add as criterion: ${asked.text}`}
      </h3>
      <p>{tx("Your request becomes a lasting check. Every later version must pass it.")}</p>
      <Button size="small" onClick={() => void add()}>
        {tx("Add as Criterion")}
      </Button>
    </div>
  );
}

/** A Tester's clip: what was played on each candidate, to watch, pause and pin comments on. */
import { useEffect, useState } from "react";
import { useTx } from "@/platform/i18n";
import { EmptyState, IconButton, SegmentedControl, Spinner } from "@/ui";
import { usePaneShown } from "@/workbench/contributions";
import { frameAt, telling, type Clip } from "./clip";
import { addDraft, useComments } from "./comments";
import { timeOf } from "./model";
import { Bar, CandidateChip, Checks, Tag, Where } from "./parts";
import { Picture } from "./Picture";
import type { Place } from "./pins";
import { checksOn, clipsOf, firstClip, passedOf, versionOf, type CandidateClip } from "./place";
import { usePlace } from "./source";
import { Track } from "./Track";
import { usePins } from "./usePins";
import styles from "./Game.module.css";

/** Plays `durationMs` from where it stands; starts at `from` whenever `key` changes. */
export function usePlayer(key: string, durationMs: number, from: number) {
  const shown = usePaneShown();
  const id = `${key}/${from}`;
  const [now, setNow] = useState({ id, ms: from, playing: false });
  const { ms, playing } = now.id === id ? now : { ms: from, playing: false };
  useEffect(() => {
    if (!playing || !shown) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const passed = now - last;
      last = now;
      setNow((was) => {
        const next = Math.min(durationMs, was.ms + passed);
        return was.id === id ? { id, ms: next, playing: next < durationMs } : was;
      });
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [id, playing, shown, durationMs]);
  return {
    ms,
    playing,
    toggle: () => setNow({ id, ms: !playing && ms >= durationMs ? 0 : ms, playing: !playing }),
    seek: (to: number) => setNow({ id, ms: to, playing: false }),
    pause: () => setNow({ id, ms, playing: false }),
  };
}

export function ClipView() {
  const tx = useTx();
  const { detail, factory, clips } = usePlace();
  const pinning = useComments((s) => s.pinning);
  const pins = usePins();
  const [letter, setLetter] = useState<string | null>(null);
  const all = detail ? clipsOf(detail) : [];
  const chosen = all.find((c) => c.candidate.letter === letter) ?? firstClip(all, detail?.rounds.at(-1)?.number);
  const clip = chosen && clips.get(chosen.proof.digest);
  const player = usePlayer(chosen?.proof.digest ?? "", clip?.durationMs ?? 0, clip ? telling(clip) : 0);
  const { ms, playing, pause } = player;
  useEffect(() => {
    if (pinning) pause();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only when pinning starts
  }, [pinning]);
  if (!detail || !chosen) return null;

  const testerWord = factory?.kind.testerWord ?? tx("Tester");
  const { candidate } = chosen;
  const version = versionOf(detail, factory, candidate);
  const pin = (place: Place) =>
    addDraft({ place, target: null, momentMs: Math.round(ms), version, surface: "clip", still: null });
  const failed = clip?.marks.findLast((m) => m.ok === false && m.ms <= ms + 1);
  const pill = playing
    ? null
    : pinning
      ? tx`Paused at ${timeOf(ms)}. Click anything to pin a comment.`
      : failed
        ? tx`Paused at ${timeOf(ms)}: ${failed.label}`
        : tx`Paused at ${timeOf(ms)}`;

  return (
    <>
      <Bar
        controls={
          clip && (
            <IconButton
              size="small"
              icon={playing ? "pause" : "run"}
              title={playing ? tx("Pause the Clip") : tx("Play the Clip")}
              onClick={player.toggle}
            />
          )
        }
        state={pinning ? tx("Paused by you") : tx`Clip from the ${testerWord}`}
      >
        <IconButton size="small" icon="comment-pin" action="game.pin" pressed={pinning} />
        {all.length > 1 ? (
          <SegmentedControl
            aria-label="Which Candidate to Look At"
            value={candidate.letter}
            options={all.map((c) => ({ value: c.candidate.letter, label: tx`Candidate ${c.candidate.letter}` }))}
            onChange={setLetter}
          />
        ) : (
          <CandidateChip candidate={candidate} />
        )}
        <ClipWhere chosen={chosen} />
      </Bar>
      <div className={styles.stage}>
        {clip ? (
          <Picture
            src={frameAt(clip, ms)}
            alt={tx`The game in the clip “${clip.name}”`}
            pins={pinning ? pins : undefined}
            onPin={pinning ? pin : undefined}
            pill={pill}
          />
        ) : clip === null ? (
          <EmptyState title={tx("This recording is not a clip of the game")} />
        ) : (
          <Spinner size={16} />
        )}
      </div>
      {clip && <ClipTrack clip={clip} player={player} />}
      {!pinning && (
        <div className={styles.strip}>
          {all.slice(-2).map((c) => (
            <CandidateChecks key={c.candidate.letter} of={c} />
          ))}
        </div>
      )}
    </>
  );
}

export function ClipTrack({
  clip,
  player,
  children,
}: {
  clip: Clip;
  player: ReturnType<typeof usePlayer>;
  children?: React.ReactNode;
}) {
  const tx = useTx();
  return (
    <Track
      ms={player.ms}
      durationMs={clip.durationMs}
      // A failed check often falls on the mark of the value that failed it.
      marks={clip.marks
        .filter((m) => !m.label.includes("expected"))
        .map((m) => ({ ms: m.ms, label: m.label, bad: m.ok === false }))}
      playing={player.playing}
      onPlay={player.toggle}
      playTitle={player.playing ? tx("Pause the Clip") : tx("Play the Clip")}
      onSeek={player.seek}
    >
      {children}
    </Track>
  );
}

function ClipWhere({ chosen: { candidate } }: { chosen: CandidateClip }) {
  const tx = useTx();
  const { detail, factory } = usePlace();
  if (!detail) return null;
  const { landing } = detail;
  const version = versionOf(detail, factory, candidate);
  if (candidate.state === "returned")
    return (
      <Where title={tx`This is the clip that sent candidate ${candidate.letter} back.`}>
        {landing && landing.candidate !== candidate.letter
          ? tx`The clip that sent ${candidate.letter} back · ${landing.candidate} is Version ${landing.version}`
          : tx`The clip that sent ${candidate.letter} back`}
      </Where>
    );
  return version === null ? null : <Where>{tx`This is Version ${version}`}</Where>;
}

function CandidateChecks({ of: { candidate, proof } }: { of: CandidateClip }) {
  const tx = useTx();
  const { detail, factory, clips } = usePlace();
  if (!detail) return null;
  const lines = checksOn(detail, candidate, clips.get(proof.digest));
  const version = versionOf(detail, factory, candidate);
  const count = tx`${passedOf(lines)} of ${lines.length}`;
  return (
    <section>
      <header>
        <h2>{tx`Candidate ${candidate.letter}`}</h2>
        {candidate.state === "returned" ? (
          <Tag tone="bad">
            {tx("Sent back")} · {count}
          </Tag>
        ) : (
          <Tag tone={passedOf(lines) === lines.length ? "good" : "quiet"}>
            {version === null ? count : `${tx`Version ${version}`} · ${count}`}
          </Tag>
        )}
      </header>
      <Checks lines={lines} />
    </section>
  );
}

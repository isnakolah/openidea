/**
 * The running game. On macOS its picture is a native view over the placeholder that takes no
 * mouse, so the placeholder gets clicks and keys and hands them on; elsewhere, and for a
 * teammate's game, pictures of it show. A game that stands still shows as a picture too, so its
 * last minute can be looked through and comments pinned on it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { GameInfo } from "@/platform/ipc";
import { Badge, Button, Chip, EmptyState, IconButton, Select, Spinner } from "@/ui";
import { notifications, usePaneShown } from "@/workbench/contributions";
import { addDraft, changeDraft, useComments } from "./comments";
import { useFlight } from "./flight";
import { useGameFrame, useInput } from "./live";
import { usePictures, type GameLog } from "./live-pictures";
import { SPEEDS, timeOf } from "./model";
import { gameNative } from "./native";
import { Bar, CandidateChip, Checks, Where } from "./parts";
import { Picture } from "./Picture";
import { middleOf, type Place } from "./pins";
import { checksOn, current, testerOf } from "./place";
import { ask, errorText, usePlace } from "./source";
import { rewind, setSizeSource, setSpeed, shot, useGame } from "./store";
import { Track } from "./Track";
import { usePins } from "./usePins";
import { VersionsTable, RestoredNote } from "./Versions";
import styles from "./Game.module.css";

const LIST_MS = 3000;

/** The game a teammate plays for this task right now. */
function useWatched(enabled: boolean): GameInfo | null {
  const { source, detail } = usePlace();
  const session = detail ? testerOf(detail)?.session : undefined;
  const [found, setFound] = useState<GameInfo | null>(null);
  useEffect(() => {
    if (!enabled || !session) return;
    let live = true;
    const look = () =>
      source.games().then(
        (all) => {
          const game = all.findLast((g) => g.owner === session) ?? null;
          if (live) setFound((was) => (was?.id === game?.id ? was : game));
        },
        () => live && setFound(null),
      );
    void look();
    const timer = setInterval(() => void look(), LIST_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [enabled, session, source]);
  return enabled && found?.owner === session ? found : null;
}

/** What the host-run game printed, and whether it ended. */
function hearLog(log: GameLog) {
  const { pictures, game, phase } = useGame.getState();
  if (!pictures || game === null || phase !== "running") return;
  useGame.setState({ output: log.lines.map((l, i) => ({ ...l, seq: i + 1 })) });
  if (log.running) return;
  useGame.setState({ phase: "exited", game: null, message: null, paused: false });
  void gameNative.close(game).catch(() => {});
}

const complain = (title: string) => (e: unknown) =>
  notifications().notify({ level: "warning", title, body: errorText(e) });

export function PlayView({ versions }: { versions?: boolean }) {
  const tx = useTx();
  const { phase, message, game, pictures, output, claude, takeFocus, paused, speed, stale, kept } = useGame();
  const { detail, factory, task } = usePlace();
  const pinning = useComments((s) => s.pinning);
  const shown = usePaneShown();
  const testing = detail?.card.state === "testing";
  const watched = useWatched(testing && game === null && shown);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState(0);
  const busy = phase === "building" || phase === "starting";
  const tester = detail && testerOf(detail);
  const testerWord = factory?.kind.testerWord ?? tx("Tester");

  // The picture of a game that stands still, taken again after every step.
  const [taken, setTaken] = useState<{ game: number; png: string } | null>(null);
  const still = paused && taken?.game === game ? taken.png : null;
  useEffect(() => {
    if (game === null || !paused) return;
    let live = true;
    shot(game).then(
      (png) => live && setTaken({ game, png: `data:image/png;base64,${png}` }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [game, paused, steps]);
  // The next standstill is another moment.
  useEffect(() => () => setTaken(null), [game, paused]);

  const flight = useFlight(game, paused, steps);
  const cover = useGameFrame(pictures ? null : game, stage, shown && !(paused && still));
  const own = usePictures(pictures ? game : null, shown && !paused, hearLog);
  const theirs = usePictures(watched?.id ?? null, shown);
  const input = useInput(game, stage);

  useEffect(() => {
    if (!stage) return;
    setSizeSource(() => {
      const r = stage.getBoundingClientRect();
      return { width: r.width * devicePixelRatio, height: r.height * devicePixelRatio };
    });
  }, [stage]);

  // Run Game and Show Game put the keyboard in the game, once there is one.
  useEffect(() => {
    if (!takeFocus || !shown || game === null) return;
    const el = surface.current?.querySelector<HTMLElement>("[role=application]");
    if (!el) return;
    el.focus();
    useGame.setState({ takeFocus: false });
  }, [takeFocus, shown, game]);

  // A comment is pinned on a game that stands still.
  useEffect(() => {
    if (pinning && game !== null && !paused) void executeAction("game.pause");
  }, [pinning, game, paused]);

  const version = factory?.versions.find((v) => v.current)?.number ?? null;
  const gameMs = flight?.gameMs ?? null;
  const looking = flight?.tick ?? null;
  const pin = useCallback(
    (place: Place) => {
      if (game === null) return;
      const id = addDraft({ place, target: null, momentMs: gameMs, version, surface: "game", still: null });
      const { x, y } = middleOf(place);
      // Only the present can be asked what is where; an earlier picture is only a picture.
      if (looking !== null) return;
      ask(game, "pick", { x, y }).then(
        ({ value }) => {
          const { path, text } = (value ?? {}) as { path?: string; text?: string };
          if (path) changeDraft(id, { target: text ? `${path} (“${text}”)` : path });
        },
        () => {},
      );
      if (task !== null)
        gameNative.still(game).then(
          (digest) => changeDraft(id, { still: digest }),
          () => {},
        );
    },
    [game, gameMs, version, looking, task],
  );
  const pins = usePins();

  const words = {
    idle: tx("Not running"),
    building: tx("Compiling…"),
    starting: tx("Starting…"),
    running: paused ? tx("Paused by you") : tx("Running"),
    failed: tx("Didn't start"),
    exited: tx("Ended"),
  }[phase];
  const candidate = detail && current(detail);
  const watching = watched !== null && game === null;
  const picture = paused ? (flight?.picture ?? still) : own;
  const overlay = game !== null && (pictures || paused);
  const pill =
    paused && still
      ? [
          gameMs === null ? tx("Paused") : tx`Paused at ${timeOf(gameMs)}`,
          ...(pinning ? [tx("Click anything to pin a comment.")] : []),
        ].join(pinning ? ". " : "")
      : null;

  return (
    <>
      <Bar
        controls={
          watching ? null : (
            <>
              <IconButton size="small" icon={game === null ? "run" : "restart"} action="game.run" disabled={busy} />
              {game !== null && (
                <>
                  <IconButton size="small" icon="stop" action="game.stop" />
                  <IconButton
                    size="small"
                    icon={paused ? "resume" : "pause"}
                    action="game.pause"
                    title={paused ? tx("Go On") : tx("Pause")}
                  />
                  <IconButton
                    size="small"
                    icon="step-over"
                    action="game.step"
                    onClick={() => void executeAction("game.step").then(() => setSteps((n) => n + 1))}
                  />
                </>
              )}
            </>
          )
        }
        state={
          <>
            {busy && <Spinner size={12} />}
            {watching ? tx`${testerWord} is playing` : words}
          </>
        }
      >
        {claude && <Badge tone="claude">{tx("Claude is using the game")}</Badge>}
        {stale && <Badge tone="warning">{tx("The last version that worked")}</Badge>}
        {game !== null && (
          <>
            <Select
              aria-label={tx("Speed")}
              value={String(speed)}
              options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×`, verbatim: true }))}
              onChange={(value) => void setSpeed(Number(value)).catch(complain(tx("The speed did not change")))}
            />
            <IconButton size="small" icon="comment-pin" action="game.pin" pressed={pinning} />
          </>
        )}
        {testing && candidate ? (
          <CandidateChip candidate={candidate} />
        ) : (
          version !== null && <Chip>{tx`Version ${version}`}</Chip>
        )}
        {watching && tester && (
          <Where
            title={tx`You are looking at exactly what ${tester.label} is testing. Later edits do not change this.`}
          >
            {tx`Exactly what ${tester.label} is testing`}
          </Where>
        )}
      </Bar>
      {versions && <RestoredNote />}
      {game !== null && message && (
        <pre className={styles.problem} role="alert">
          {message}
        </pre>
      )}
      {kept && <KeptNote />}
      {game !== null && pictures && !paused && (
        <p className={styles.remark}>
          {tx("Shown as pictures, a few each second: the live picture needs macOS and a game on this computer.")}
        </p>
      )}
      <div ref={setStage} className={styles.stage}>
        <div ref={surface} className={styles.surface}>
          {watching ? (
            <Picture src={theirs} alt={tx`The game as ${tester?.label ?? testerWord} plays it`} />
          ) : overlay ? (
            <Picture
              src={picture}
              alt={tx("The game")}
              pins={paused ? pins : undefined}
              onPin={paused && pinning ? pin : undefined}
              pill={pill}
              surface={paused ? undefined : { tabIndex: 0, role: "application", "aria-label": tx("Game"), ...input }}
            />
          ) : game !== null ? (
            <div className={styles.surface} tabIndex={0} role="application" aria-label={tx("Game")} {...input}>
              {cover && <img className={styles.still} src={cover} alt="" />}
            </div>
          ) : (
            !busy && (
              <EmptyState
                title={phase === "failed" ? tx("The game didn't start") : tx("The game isn't running")}
                actions={
                  <Button size="small" variant="primary" onClick={() => void executeAction("game.run")}>
                    {tx("Run Game")}
                  </Button>
                }
              >
                {message && <pre className={styles.problem}>{message}</pre>}
              </EmptyState>
            )
          )}
        </div>
      </div>
      {paused && flight && (
        <Track
          ms={flight.ms}
          durationMs={flight.durationMs}
          marks={flight.marks}
          playing={false}
          onPlay={null}
          playTitle=""
          onSeek={flight.seek}
        >
          <Button
            size="small"
            disabled={flight.tick === null}
            onClick={() => {
              if (flight.tick !== null)
                rewind(flight.tick).then(() => setSteps((n) => n + 1), complain(tx("The game did not go back")));
            }}
          >
            {tx("Go Back to Here")}
          </Button>
        </Track>
      )}
      {testing && detail && candidate && !versions && (
        <div className={styles.strip}>
          <section>
            <h2>{tx`Checks on candidate ${candidate.letter}`}</h2>
            <Checks lines={checksOn(detail, candidate, null)} />
          </section>
          <section>
            <h2>{tx("How this is tested")}</h2>
            <p>
              {tx`The ${testerWord} presses the same keys a player would. Every run is recorded, so the proof is a clip you can play and pause.`}
            </p>
          </section>
        </div>
      )}
      {versions && <VersionsTable />}
      {!task && output.length > 0 && <Output />}
    </>
  );
}

/** What a new version could not take over, said once. */
function KeptNote() {
  const tx = useTx();
  const kept = useGame((s) => s.kept);
  const gone = useMemo(() => [...(kept?.missing ?? []), ...(kept?.lost ?? [])], [kept]);
  if (!kept) return null;
  const names = gone.slice(0, 4).join(", ");
  return (
    <div className={styles.kept} role="status">
      <span>
        {tx("The game goes on where it was. Timers in code, tweens, sounds and random numbers start again.")}
        {gone.length > 0 && ` ${gone.length > 4 ? tx`Not kept: ${names} and more` : tx`Not kept: ${names}`}`}
      </span>
      <IconButton size="small" icon="close" title={tx("Close")} onClick={() => useGame.setState({ kept: null })} />
    </div>
  );
}

function Output() {
  const tx = useTx();
  const output = useGame((s) => s.output);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [output]);
  return (
    <div ref={log} className={styles.output} role="log" aria-label={tx("Game Output")} tabIndex={0}>
      {output.map((line) => (
        <div key={line.seq} className={line.error ? styles.error : undefined}>
          {line.text}
        </div>
      ))}
    </div>
  );
}

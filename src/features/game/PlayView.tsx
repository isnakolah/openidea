/**
 * The running game. On macOS its picture is a native view over the placeholder that takes no
 * mouse, so the placeholder gets clicks and keys and hands them on; elsewhere, and for a
 * team's game, pictures of it show. A game that stands still shows as a picture too, so its
 * last minute can be looked through and comments pinned on it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { GameInfo } from "@/platform/ipc";
import { Badge, Button, Chip, EmptyState, IconButton, Select, Spinner, T } from "@/ui";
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
import { checksOn, current, nameOfTask, playerOf, watchedOf, type Watched } from "./place";
import { ask, errorText, usePlace } from "./source";
import { playVersion, rewind, setSizeSource, setSpeed, shot, useGame } from "./store";
import { Track } from "./Track";
import { usePins } from "./usePins";
import { VersionsTable, RestoredNote } from "./Versions";
import styles from "./Game.module.css";

/** A play test is over in seconds. */
const LIST_MS = 1000;
/** The end of a play test stays in view this long, or until the next one starts. */
const LINGER_MS = 5000;

/** The game that is played right now: for the tab's task, or anywhere in the project without one. */
function useWatched(enabled: boolean): (Watched & { over?: boolean }) | null {
  const { source, detail, factory, task } = usePlace();
  const [games, setGames] = useState<GameInfo[]>([]);
  const [last, setLast] = useState<{ task: number | null; watched: Watched; atMs: number } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const seen = (all: GameInfo[]) => {
      if (!live) return;
      setGames(all);
      const watched = watchedOf(all, detail, factory);
      const atMs = Date.now();
      setLast((l) => (watched ? { task, watched, atMs } : l && atMs - l.atMs < LINGER_MS ? l : null));
    };
    const look = () => source.games().then(seen, () => seen([]));
    void look();
    const timer = setInterval(() => void look(), LIST_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [enabled, source, detail, factory, task]);
  return useMemo(() => {
    const now = enabled ? watchedOf(games, detail, factory) : null;
    if (now || !enabled) return now;
    return last?.watched.test && last.task === task ? { ...last.watched, over: true } : null;
  }, [enabled, games, detail, factory, last, task]);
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
  const { phase, message, game, trial, pictures, output, claude, takeFocus, paused, speed, stale, kept } = useGame();
  const { detail, factory, task } = usePlace();
  const pinning = useComments((s) => s.pinning);
  const shown = usePaneShown();
  const testing = detail?.card.state === "testing";
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState(0);
  const busy = phase === "building" || phase === "starting";
  const player = detail && playerOf(detail);
  const watched = useWatched((task === null || !!player) && game === null && !busy && shown);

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
  const theirs = usePictures(watched?.game ?? null, shown);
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
  // The project has no game of its own before the first version; then the cards at work, else `null`.
  const unbuilt =
    factory && task === null && factory.versions.length === 0 && phase === "idle"
      ? factory.cards.filter((c) => c.state === "building" || c.state === "testing")
      : null;
  const gameMs = flight?.gameMs ?? null;
  // Not the tick to go back to: the first pictures have none.
  const looking = flight?.looking ?? null;
  const pin = useCallback(
    (place: Place) => {
      if (game === null) return;
      // A candidate is no version yet.
      const id = addDraft({
        place,
        target: null,
        momentMs: gameMs,
        version: trial ? null : version,
        surface: "game",
        still: null,
      });
      const { x, y } = middleOf(place);
      if (task !== null)
        gameNative.still(game, looking).then(
          (digest) => changeDraft(id, { still: digest }),
          () => {},
        );
      // Only the present can be asked what is where; an earlier picture is only a picture.
      if (looking !== null) return;
      ask(game, "pick", { x, y }).then(
        ({ value }) => {
          const { path, text } = (value ?? {}) as { path?: string; text?: string };
          if (path) changeDraft(id, { target: text ? `${path} (“${text}”)` : path });
        },
        () => {},
      );
    },
    [game, gameMs, version, looking, task, trial],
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
  const playCandidate = candidate && detail && (
    <Button
      size="small"
      variant={watching ? "secondary" : "primary"}
      icon="run"
      disabled={busy}
      onClick={() => void executeAction("game.playCandidate", { task: detail.card.id, letter: candidate.letter })}
    >
      Play It Yourself
    </Button>
  );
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
          watching && task !== null ? (
            playCandidate
          ) : (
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
            {!watching ? (
              // The controls beside it say as much of a game that runs.
              phase === "running" ? (
                <span className={styles.roomy}>{words}</span>
              ) : (
                words
              )
            ) : !watched.test ? (
              tx("Playing it now")
            ) : watched.over ? (
              tx`Tried: ${watched.test}`
            ) : (
              tx`Playing it now: ${watched.test}`
            )}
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
        {trial ? (
          <span className={styles.roomy}>
            <Chip selected title={tx("A copy only for you: nobody works in it.")}>
              {tx`Yours to try, from ${nameOfTask(trial.task, { detail, factory })}`}
            </Chip>
          </span>
        ) : watching && testing && candidate ? (
          <CandidateChip candidate={candidate} />
        ) : (
          version !== null && (
            <span className={styles.roomy}>
              <Chip>{tx`Version ${version}`}</Chip>
            </span>
          )
        )}
        {watching && watched.test !== null && <Where>{tx("Faster than real time")}</Where>}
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
          {tx(
            "Shown as pictures, a few each second, without sound: the live picture needs macOS and a game on this computer.",
          )}
        </p>
      )}
      <div ref={setStage} className={styles.stage}>
        <div ref={surface} className={styles.surface}>
          {watching ? (
            <Picture src={theirs} alt={tx("The game as it is played now")} />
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
            !busy &&
            (unbuilt ? (
              <EmptyState
                title={tx("Nothing is finished to play yet")}
                actions={
                  unbuilt.length > 0 && (
                    <Button
                      size="small"
                      variant="primary"
                      onClick={() => void executeAction("game.place", { task: unbuilt[0]!.id })}
                    >
                      {tx("See What Is Being Built")}
                    </Button>
                  )
                }
              >
                <T>The first finished card puts the game here.</T>
              </EmptyState>
            ) : (
              <EmptyState
                title={phase === "failed" ? tx("The game didn't start") : tx("The game isn't running")}
                actions={
                  trial ? (
                    <>
                      <Button size="small" variant="primary" onClick={() => void executeAction("game.run")}>
                        Play It Yourself
                      </Button>
                      <Button size="small" onClick={() => void playVersion(null).catch(() => {})}>
                        {tx("Run the Project’s Game")}
                      </Button>
                    </>
                  ) : (
                    <>
                      {playCandidate}
                      <Button
                        size="small"
                        variant={playCandidate ? "secondary" : "primary"}
                        onClick={() => void executeAction("game.run")}
                      >
                        {playCandidate ? tx("Run the Project’s Game") : tx("Run Game")}
                      </Button>
                    </>
                  )
                }
              >
                {message ? (
                  <pre className={styles.problem}>{message}</pre>
                ) : (
                  player && tx("When the game is played to try it out, you see it here.")
                )}
              </EmptyState>
            ))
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
          {flight.backMs !== null && timeOf(flight.backMs) !== timeOf(flight.gameMs) && (
            <span className={styles.time}>{tx`Kept at ${timeOf(flight.backMs)}`}</span>
          )}
          <Button
            size="small"
            disabled={flight.tick === null}
            title={
              flight.backMs === null
                ? undefined
                : tx`The game goes back to ${timeOf(flight.backMs)}, the last moment it was kept at up to here`
            }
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
              {tx(
                "It is tried with the same keys a player would press. Every run is recorded, so you can play and pause it.",
              )}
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
  // Nodes that were not read at all stand for more than any other line, so they come first.
  const gone = useMemo(() => {
    const cut = (kept?.lost ?? []).flatMap((line) => /^Nodes after the first (\d+)$/.exec(line)?.[1] ?? []);
    const others = (kept?.lost ?? []).filter((line) => !/^Nodes after the first \d+$/.test(line));
    return [...cut.map((n) => tx`everything after the first ${n} nodes`), ...(kept?.missing ?? []), ...others];
  }, [kept, tx]);
  if (!kept) return null;
  const names = gone.slice(0, 4).join(", ");
  const some = (list: string[]) => list.slice(0, 4).join(", ") + (list.length > 4 ? "…" : "");
  const { replaced = [], unseen = [] } = kept;
  return (
    <div className={styles.kept} role="status">
      <span>
        {tx("The game goes on where it was. Timers in code, tweens, sounds and random numbers start again.")}
        {gone.length > 0 && ` ${gone.length > 4 ? tx`Not kept: ${names} and more` : tx`Not kept: ${names}`}`}
        {replaced.length > 0 &&
          ` ${tx`Changed in this version and by playing, so this version counts: ${some(replaced)}.`}`}
        {unseen.length > 0 &&
          ` ${tx`Changed in this version, but gone in this play: ${some(unseen)}. Stop the game and run it again to see it.`}`}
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

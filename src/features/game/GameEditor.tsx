/**
 * The Game tab: the project's game running live. Its picture is a native view over the
 * placeholder that takes no mouse, so the placeholder gets clicks and keys and hands them on.
 * While an IDE popup covers it, a still frame shows instead.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { clampZoom } from "@/platform/zoom";
import { Badge, Button, EmptyState, IconButton, Spinner, Toolbar } from "@/ui";
import { floatingElements, layerElements } from "@/ui/popupState";
import { usePaneShown, type EditorInput } from "@/workbench/contributions";
import { keyInput, modifiersOf, mouseButton, type GameInput } from "./model";
import { gameNative, type Frame } from "./native";
import { setSizeSource, useGame } from "./store";
import styles from "./Game.module.css";

const WATCH_MS = 100;

const overlaps = (a: DOMRect, b: DOMRect) =>
  b.width > 0 && b.height > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Whether an IDE popup, menu, dialog or balloon lies over `el`. */
function isCovered(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  const portals = [...document.body.children].filter((c) => c.id !== "root");
  return [...layerElements(), ...floatingElements(), ...portals].some((o) => overlaps(rect, o.getBoundingClientRect()));
}

/** Keeps the native view on `stage`; answers the still frame to show while it is covered. */
function useGameFrame(game: number | null, stage: HTMLElement | null, shown: boolean): string | null {
  const zoom = useProject((s) => clampZoom(s.settings?.appearance?.zoom) / 100);
  const [still, setStill] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (game === null || !stage) return;
    let live = true;
    let busy = false;
    let last = "";
    let covered = false;
    const place = async () => {
      if (busy || !live) return;
      busy = true;
      try {
        const over = shown && isCovered(stage);
        if (over && !covered) {
          // The picture is taken while the game still shows, so the swap isn't seen.
          const picture = await gameNative.screenshot(game);
          if (live) setStill(`data:image/png;base64,${picture}`);
        }
        covered = over;
        const r = stage.getBoundingClientRect();
        const frame: Frame = {
          x: r.left,
          y: r.top,
          width: r.width,
          height: r.height,
          zoom,
        };
        const visible = shown && !over;
        const key = JSON.stringify([frame, visible, devicePixelRatio]);
        if (live && key !== last) {
          await gameNative.setFrame(game, frame, visible);
          last = key;
          if (visible && live) setStill(null);
        }
      } catch {
        // The game ended meanwhile; its `exited` event says so.
      } finally {
        busy = false;
      }
    };
    void place();
    const resize = new ResizeObserver(() => void place());
    resize.observe(stage);
    // Splitters move the tab without resizing it, and popups come and go.
    const watch = setInterval(() => void place(), WATCH_MS);
    return () => {
      live = false;
      resize.disconnect();
      clearInterval(watch);
      setStill(null);
      void gameNative.setFrame(game, { x: 0, y: 0, width: 0, height: 0, zoom }, false).catch(() => {});
    };
  }, [game, stage, shown, zoom]);
  return still;
}

function useInput(game: number | null) {
  const held = useRef(new Set<string>());
  const send = useCallback(
    (input: GameInput) => {
      if (game !== null) void gameNative.input(game, input).catch(() => {});
    },
    [game],
  );
  const release = useCallback(() => {
    for (const code of held.current) send(keyInput(code, false));
    held.current.clear();
  }, [send]);

  const key = (e: KeyboardEvent, pressed: boolean) => {
    // ⌘ and the shortcuts with it stay the IDE's; a key held when ⌘ goes down is let go.
    if (e.metaKey) return release();
    e.preventDefault();
    e.stopPropagation();
    if (pressed) held.current.add(e.code);
    else held.current.delete(e.code);
    const text = pressed && e.key.length === 1 ? e.key : "";
    send({
      type: "key",
      code: e.code,
      text,
      pressed,
      repeat: e.repeat,
      modifiers: modifiersOf(e),
    });
  };
  const at = (e: MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  // Mouse events, not pointer events: only they count clicks.
  const click = (e: MouseEvent, pressed: boolean) => {
    const button = mouseButton(e.button);
    if (button === null) return;
    const double = pressed && e.detail === 2;
    send({
      type: "mouseButton",
      ...at(e),
      button,
      buttons: e.buttons,
      pressed,
      double,
      modifiers: modifiersOf(e),
    });
  };
  return {
    onKeyDown: (e: KeyboardEvent) => key(e, true),
    onKeyUp: (e: KeyboardEvent) => key(e, false),
    onPointerDown: (e: PointerEvent) => e.currentTarget.setPointerCapture(e.pointerId),
    onMouseDown: (e: MouseEvent) => click(e, true),
    onMouseUp: (e: MouseEvent) => click(e, false),
    onPointerMove: (e: PointerEvent) =>
      send({
        type: "mouseMove",
        ...at(e),
        dx: e.movementX,
        dy: e.movementY,
        buttons: e.buttons,
        modifiers: modifiersOf(e),
      }),
    onFocus: () => {
      if (game !== null) void gameNative.focus(game, true).catch(() => {});
    },
    onBlur: () => {
      release();
      if (game !== null) void gameNative.focus(game, false).catch(() => {});
    },
  };
}

export function GameEditor(_props: { input: EditorInput }) {
  const tx = useTx();
  const { phase, message, game, output, claude, takeFocus } = useGame();
  const shown = usePaneShown();
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const still = useGameFrame(game, stage, shown);
  const input = useInput(game);
  const log = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const busy = phase === "building" || phase === "starting";

  useEffect(() => {
    if (!stage) return;
    setSizeSource(() => {
      const r = stage.getBoundingClientRect();
      return {
        width: r.width * devicePixelRatio,
        height: r.height * devicePixelRatio,
      };
    });
  }, [stage]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [output]);

  // Run Game and Show Game put the keyboard in the game, once there is one.
  useEffect(() => {
    if (!takeFocus || !shown || !surface.current) return;
    surface.current.focus();
    useGame.setState({ takeFocus: false });
  }, [takeFocus, shown, game]);

  const state = {
    idle: tx("Not running"),
    building: tx("Compiling…"),
    starting: tx("Starting…"),
    running: tx("Running"),
    failed: tx("Didn't start"),
    exited: tx("Ended"),
  }[phase];

  return (
    <div className={styles.pane}>
      <Toolbar className={styles.toolbar} aria-label={tx("Game")}>
        <IconButton icon={game === null ? "run" : "restart"} action="game.run" disabled={busy} />
        <IconButton icon="stop" action="game.stop" disabled={game === null} />
        <span className={styles.state} role="status">
          {busy && <Spinner size={12} />}
          {state}
        </span>
        {claude && <Badge tone="claude">{tx("Claude is using the game")}</Badge>}
      </Toolbar>
      {game !== null && message && (
        <pre className={styles.problem} role="alert">
          {message}
        </pre>
      )}
      <div ref={setStage} className={styles.stage}>
        {game !== null ? (
          <div
            ref={surface}
            className={styles.surface}
            tabIndex={0}
            role="application"
            aria-label={tx("Game")}
            {...input}
          >
            {still && <img className={styles.still} src={still} alt="" />}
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
      {output.length > 0 && (
        <div ref={log} className={styles.output} role="log" aria-label={tx("Game Output")} tabIndex={0}>
          {output.map((line) => (
            <div key={line.seq} className={line.error ? styles.error : undefined}>
              {line.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The live picture's plumbing: where the native view lies, and the input the game gets. */
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { useProject } from "@/platform/project";
import { clampZoom } from "@/platform/zoom";
import { floatingElements, layerElements } from "@/ui/popupState";
import { keyInput, modifiersOf, mouseButton, type GameInput } from "./model";
import { gameNative, type Frame } from "./native";
import { sendInput, useGame } from "./store";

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
export function useGameFrame(game: number | null, stage: HTMLElement | null, shown: boolean): string | null {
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

/** Hands the placeholder's mouse and keys to the game. */
export function useInput(game: number | null, stage: HTMLElement | null) {
  const held = useRef(new Set<string>());
  const send = useCallback(
    (input: GameInput) => {
      if (game === null) return;
      const { width = 1, height = 1 } = stage?.getBoundingClientRect() ?? {};
      void sendInput(game, input, { width, height }).catch(() => {});
    },
    [game, stage],
  );
  const release = useCallback(() => {
    for (const code of held.current) send(keyInput(code, false));
    held.current.clear();
  }, [send]);

  const focus = (on: boolean) => {
    if (game !== null && !useGame.getState().pictures) void gameNative.focus(game, on).catch(() => {});
  };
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
      focus(true);
    },
    onBlur: () => {
      release();
      focus(false);
    },
  };
}

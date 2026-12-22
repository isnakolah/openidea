/** Pictures of a game that runs out of sight: an agent's, or the window's own over SSH. */
import { useEffect, useState } from "react";
import { pictureUrl } from "./clip";
import { ask } from "./source";

/** As often as pictures are asked for; a slow connection gets fewer. */
const EVERY_MS = 80;
const LOG_MS = 1000;
const WIDTH = 1280;

export interface GameLog {
  running: boolean;
  lines: { text: string; error: boolean }[];
}

/** The newest picture of `game` while the tab shows; `onLog` hears what it printed. */
export function usePictures(game: number | null, shown: boolean, onLog?: (log: GameLog) => void): string | null {
  const [taken, setTaken] = useState<{ game: number; picture: string } | null>(null);
  useEffect(() => {
    if (game === null || !shown) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const next = async () => {
      const from = performance.now();
      try {
        const { picture: jpg } = await ask(game, "shot", { width: WIDTH, format: "jpg" });
        if (live && jpg) setTaken({ game, picture: pictureUrl(jpg) });
      } catch {
        // The log says whether it ended.
      }
      if (live) timer = setTimeout(() => void next(), Math.max(10, EVERY_MS - (performance.now() - from)));
    };
    void next();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [game, shown]);
  useEffect(() => {
    if (game === null || !onLog) return;
    const timer = setInterval(() => {
      ask(game, "log", { limit: 1000 }).then(
        ({ value }) => onLog(value as GameLog),
        () => onLog({ running: false, lines: [] }),
      );
    }, LOG_MS);
    return () => clearInterval(timer);
  }, [game, onLog]);
  return taken?.game === game ? taken.picture : null;
}

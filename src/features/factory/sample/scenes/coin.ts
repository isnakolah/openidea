/** The same factory on a game: `/?factory=CoinTask` and the others, all of task #7 of Coin Run. */
import { executeAction } from "@/platform/actions";
import type { FactoryAction, TaskDetail } from "@/platform/ipc";
import { editorService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import {
  coinClips,
  coinCommented,
  coinDone,
  coinFiles,
  coinPicture,
  coinRestored,
  coinRound,
  coinRunWith,
  coinTesting,
  TESTER_SESSION,
} from "../coin";
import { at } from "../people";
import type { Scene, Scenes } from "../current";
import { coinTester, putSessions } from "../task-sessions";
import { inRoot, putFiles, ROOT } from "../task-files";

interface Place {
  time: string;
  detail: TaskDetail;
  newest: number;
  /** The room the picture has at 1440 × 900. */
  size: { width: number; height: number };
  round?: boolean;
  pinning?: boolean;
  replies?: { to: string; text: string }[];
  /** Who runs a game right now, and what it shows. */
  plays?: "tester" | "you";
  then?: () => void | Promise<void>;
}

const GAME = 1;

function place({ time, detail, newest, size, round, pinning, replies, plays, then }: Place): Scene {
  const factory = coinRunWith(detail, time, newest);
  const texts = coinClips(size, round);
  const picture = coinPicture({ ...size, score: 10, taken: 1, gave: [10] });
  // What the game's host answers in the app.
  const source = {
    snapshot: async () => factory,
    task: async () => detail,
    proof: async (digest: string) => texts[digest] ?? null,
    act: async (action: FactoryAction) => Promise.reject(new Error(`The sample does not do this: ${action.type}`)),
    games: async () =>
      plays === "tester"
        ? [
            {
              id: GAME,
              dir: ROOT,
              owner: TESTER_SESSION,
              by: "Tester 1",
              inTab: false,
              paused: false,
              startedMs: at("14:15"),
            },
          ]
        : [],
    ask: async (_game: number, method: string) =>
      method === "log"
        ? { value: { running: true, lines: [] }, picture: null }
        : { value: null, picture: method === "shot" ? picture : null },
  };
  return {
    factory,
    tasks: { 7: detail },
    texts,
    open: async () => {
      setNow(at(time));
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 400 } }));
      putFiles(coinFiles);
      // oxlint-disable-next-line no-await-in-loop -- tabs open in this order
      for (const path of Object.keys(coinFiles)) await editorService().openFile(inRoot(path), { focus: false });
      if (plays === "tester") await putSessions([coinTester(TESTER_SESSION)]);
      await executeAction("factory.task.open", { task: 7 });
      await executeAction("game.place", {
        task: 7,
        source,
        pinning,
        replies,
        ...(plays === "you" && { running: GAME }),
      });
      if (plays === "tester") await executeAction("agents.followSession", { session: TESTER_SESSION, hold: true });
      await then?.();
    },
  };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Clicks the edge of the platform and writes the second comment of the design. */
async function pinTheGap(): Promise<void> {
  const layer = () => document.querySelector<HTMLElement>("[data-game-picture]");
  // oxlint-disable-next-line no-await-in-loop -- waits for the picture
  for (let i = 0; i < 40 && !layer(); i++) await pause(100);
  await pause(400);
  const el = layer();
  if (!el) return;
  const r = el.getBoundingClientRect();
  const init = {
    bubbles: true,
    button: 0,
    pointerId: 1,
    clientX: r.left + r.width * 0.54,
    clientY: r.top + r.height * 0.455,
  };
  el.setPointerCapture = () => {};
  el.dispatchEvent(new PointerEvent("pointerdown", init));
  await pause(50);
  el.dispatchEvent(new PointerEvent("pointerup", init));
  await pause(100);
  const box = document.activeElement;
  if (!(box instanceof HTMLInputElement)) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "This gap is too wide");
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

export const coinScenes: Scenes = {
  CoinTask: () =>
    place({ time: "14:17", detail: coinTesting(), newest: 2, size: { width: 953, height: 630 }, plays: "tester" }),
  CoinReturn: () => place({ time: "14:31", detail: coinDone(), newest: 3, size: { width: 953, height: 582 } }),
  CoinPin: () =>
    place({
      time: "14:42",
      detail: coinCommented(),
      newest: 3,
      size: { width: 953, height: 697 },
      pinning: true,
      replies: [{ to: "c11", text: "Every coin, in every level." }],
      then: pinTheGap,
    }),
  CoinRound: () =>
    place({ time: "14:46", detail: coinRound(), newest: 3, size: { width: 475, height: 360 }, round: true }),
  CoinRestore: () =>
    place({ time: "15:07", detail: coinRestored(), newest: 5, size: { width: 953, height: 448 }, plays: "you" }),
};

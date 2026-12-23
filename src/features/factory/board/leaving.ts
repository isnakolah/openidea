/** Quitting while the factory works on this computer: nothing of the night's work stops unsaid. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import { commands, isTauri, type FactorySnapshot, type QuitTurn } from "@/platform/ipc";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { setWhenQuitting, whenQuitting } from "../shared/quitChoice";
import { act, useFactory } from "../store";
import { atWork } from "./model";

const STORE = "factory.pausedToQuit";

/** `stay` keeps the window open; `keep` hands the factory to this computer's background host. */
export type QuitAnswer = "stay" | "pause" | "keep";

/** The answer the open question waits for; `null` while nothing is asked. */
export const useQuit = create<{
  answer: ((answer: QuitAnswer) => void) | null;
  /** The answer is being carried out. */
  busy: boolean;
  /** Why the factory can't go on in the background. */
  error: string | null;
}>(() => ({ answer: null, busy: false, error: null }));

/** A server goes on by itself, and a team that rests has nothing to lose. */
export const stopsOnQuit = (factory: FactorySnapshot | null | undefined) =>
  !!factory &&
  factory.external === "none" &&
  factory.host.kind === "thisComputer" &&
  !factory.paused &&
  atWork(factory) > 0;

const REMEMBERED = { ask: null, keepRunning: "keep", pause: "pause" } as const;

/** An answer that could not be saved is only asked for again next time. */
const remember = (choice: "keepRunning" | "pause") => setWhenQuitting(choice).catch(() => undefined);

/** A quit asks once for every window of the factory's project (its worktrees share it). */
const quitTurn = (question: string): Promise<QuitTurn> =>
  commands.appQuitTurn(question).catch(() => ({ ask: true, answer: null }));

/** Asks once what happens to the work and sees to it; `false` keeps the window open. */
export async function askBeforeQuit(): Promise<boolean> {
  const { factory } = useFactory.getState();
  if (!factory || !stopsOnQuit(factory)) return true;
  const question = `factory:${factory.projectId}`;
  const turn = isTauri() ? await quitTurn(question) : null;
  // Another window already saw to it, or the quit was cancelled there.
  if (turn && !turn.ask) return turn.answer !== null;
  const answered = await askAndSeeTo(factory);
  if (answered && turn) await commands.appQuitAnswer(question, answered).catch(() => undefined);
  return answered !== null;
}

/** The answer carried out (`keep` or `pause`), or `null` when the window stays open. */
async function askAndSeeTo(factory: FactorySnapshot): Promise<"keep" | "pause" | null> {
  useQuit.getState().answer?.("stay");
  let known: QuitAnswer | null = REMEMBERED[whenQuitting()];
  for (let error: string | null = null; ;) {
    if (!known)
      // oxlint-disable-next-line no-await-in-loop -- asked again only after an answer that could not be carried out
      known = await new Promise<QuitAnswer>((given) => useQuit.setState({ answer: given, busy: false, error }));
    const answer: QuitAnswer = known;
    known = null;
    if (answer !== "keep") {
      useQuit.setState({ answer: null, error: null });
      if (answer === "stay") return null;
      break;
    }
    useQuit.setState({ busy: true, error: null });
    try {
      // oxlint-disable-next-line no-await-in-loop -- as above
      await factoryClient().keepRunning();
      // oxlint-disable-next-line no-await-in-loop -- as above
      await remember("keepRunning");
      useQuit.setState({ answer: null, busy: false });
      return "keep";
    } catch (e) {
      error = worded(e instanceof Error ? e.message : String(e));
    }
  }
  if (!(await act({ type: "pause", reason: tx("OpenIDEA was closed.") }))) return null;
  await remember("pause");
  localStorage.setItem(STORE, factory.projectId);
  return "pause";
}

/** A factory paused only by quitting goes on when its project is open again. */
export function resumeAfterQuit(): () => void {
  const follow = () => {
    const { factory } = useFactory.getState();
    if (!factory || useQuit.getState().answer || localStorage.getItem(STORE) !== factory.projectId) return;
    localStorage.removeItem(STORE);
    if (factory.paused) void act({ type: "resume" });
  };
  follow();
  return useFactory.subscribe((s, before) => {
    if (s.factory?.projectId !== before.factory?.projectId) follow();
  });
}

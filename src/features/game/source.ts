/** What the Game tab knows of the task it shows: the factory's record, and the clips kept as proof. */
import { create } from "zustand";
import { call, commands, onIdeEvent } from "@/platform/ipc";
import type { FactoryAction, FactorySnapshot, GameInfo, Proof, TaskDetail } from "@/platform/ipc";
import { parseClip, type Clip } from "./clip";
import { gameNative, type GameAnswer } from "./native";

export interface GameSource {
  snapshot(): Promise<FactorySnapshot | null>;
  task(id: number): Promise<TaskDetail>;
  /** The text of a proof. */
  proof(digest: string): Promise<string | null>;
  act(action: FactoryAction): Promise<unknown>;
  /** The running games of the project, the agents' too. */
  games(): Promise<GameInfo[]>;
  /** Asks a running game (`ide_game::registry::Game::drive`). */
  ask(game: number, method: string, args?: Record<string, unknown>): Promise<GameAnswer>;
}

const hostSource: GameSource = {
  snapshot: () => call(commands.factorySnapshot()),
  task: (id) => call(commands.factoryTask(id)),
  proof: async (digest) => (await call(commands.factoryProof(digest))).text,
  act: (action) => call(commands.factoryAct({ id: crypto.randomUUID(), action })),
  games: gameNative.list,
  ask: gameNative.ask,
};

/** What the tab shows of the task: the running game, a Tester's clip, two versions, or all versions. */
export type View = "play" | "clip" | "round" | "versions";

export interface PlaceState {
  source: GameSource;
  /** The task the tab stands at; `null` for the project's own game. */
  task: number | null;
  detail: TaskDetail | null;
  factory: FactorySnapshot | null;
  /** Clips by digest; `null` when a proof is no clip or is gone. */
  clips: ReadonlyMap<string, Clip | null>;
  /** The view a person chose; else the task's state decides. */
  chosen: View | null;
  /** Why the task could not be read. */
  error: string | null;
}

export const usePlace = create<PlaceState>(() => ({
  source: hostSource,
  task: null,
  detail: null,
  factory: null,
  clips: new Map(),
  chosen: null,
  error: null,
}));

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

let turn = 0;

export async function refresh(): Promise<void> {
  const { source, task } = usePlace.getState();
  const mine = ++turn;
  try {
    const [factory, detail] = await Promise.all([source.snapshot(), task === null ? null : source.task(task)]);
    if (mine === turn) usePlace.setState({ factory, detail, error: null });
  } catch (e) {
    // Without a task the tab shows the project's own game, which needs no factory.
    if (mine === turn) usePlace.setState({ error: task === null ? null : errorText(e) });
  }
}

/** Puts the tab at a task's place, or with `null` at the project's own game. */
export async function goTo(task: number | null, chosen: View | null = null, source?: GameSource): Promise<void> {
  const before = usePlace.getState();
  usePlace.setState({
    task,
    chosen,
    ...(source && { source }),
    ...(task !== before.task && { detail: null, clips: new Map() }),
  });
  await refresh();
}

/** Reads the clips of `proofs` that were not read yet. */
export async function readClips(proofs: readonly Proof[]): Promise<void> {
  const { source, clips, task } = usePlace.getState();
  const missing = proofs.filter((p) => !clips.has(p.digest));
  if (!missing.length) return;
  const read = await Promise.all(
    missing.map(async (p) => [p.digest, parseClip((await source.proof(p.digest).catch(() => null)) ?? "")] as const),
  );
  if (usePlace.getState().task === task) usePlace.setState((s) => ({ clips: new Map([...s.clips, ...read]) }));
}

export const ask: GameSource["ask"] = (...args) => usePlace.getState().source.ask(...args);

export const act = (action: FactoryAction) => usePlace.getState().source.act(action).then(refresh);

export const watchFactory = () =>
  onIdeEvent("factoryChanged", () => {
    const { task, factory } = usePlace.getState();
    if (task !== null || factory !== null) void refresh();
  });

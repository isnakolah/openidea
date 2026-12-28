/**
 * What the Follow switch and its keys act on. The window's own agent is followed by the agents feature; another
 * feature that has something to follow says so here, and takes the step keys while that is what the person looks at.
 */
import { create } from "zustand";
import type { Role } from "@/platform/ipc";

/** One line of Who to Follow. */
export interface FollowChoice {
  id: string;
  /** Already translated, as is `action`. */
  label: string;
  /** What the switch does while this one is chosen: "Follow the Lead". */
  action: string;
  /** The face of a member of the team. */
  role?: Role;
  icon?: string;
  /** Colour token of the one followed; the accent without it. */
  color?: string;
  /** It is followed, or would be by the switch. */
  current: boolean;
  follow(): void;
}

/** Something that can be followed besides the window's agent. The first that takes a key has it. */
export interface Follower {
  id: string;
  takes(): boolean;
  /** It is followed now. */
  toggled(): boolean;
  toggle(): void;
  turn(by: 1 | -1): void;
  pause: { enabled(): boolean; toggled(): boolean; run(): void };
  /** Somebody of it is at work. */
  works(): boolean;
  /** Who can be followed, its default first; empty without anybody. */
  choices(): readonly FollowChoice[];
  /** Somebody else is followed now: it stops without a word. */
  leave(): void;
  /** The one followed before is done: goes on with its default, and opens nothing. */
  takeOver(): void;
  subscribe(changed: () => void): () => void;
}

export const useFollowers = create<{ all: readonly Follower[] }>(() => ({ all: [] }));

export function registerFollower(follower: Follower): () => void {
  useFollowers.setState((s) => ({ all: [...s.all, follower] }));
  return () => useFollowers.setState((s) => ({ all: s.all.filter((f) => f !== follower) }));
}

/** The one whose `takes()` is true. `null`: the key is for the window's agent. */
export const follower = (): Follower | null => useFollowers.getState().all.find((f) => f.takes()) ?? null;

interface WindowFollow {
  has: () => boolean;
  leave: () => void;
}
let own: WindowFollow | null = null;

/** Says whether the window's own agent has something to follow or to pause, and how it is no longer followed. */
export function provideWindowFollow(has: () => boolean, leave: () => void = () => {}): () => void {
  const mine: WindowFollow = { has, leave };
  own = mine;
  return () => {
    if (own === mine) own = null;
  };
}

/** Whether the keys have work with the window's own agent. */
export const windowFollows = (): boolean => own?.has() ?? false;

/** One is followed at a time: another feature follows somebody now. */
export const leaveWindowFollow = (): void => own?.leave();

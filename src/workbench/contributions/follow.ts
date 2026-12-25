/**
 * What the Follow key acts on. The window's own agent is followed by the agents feature; another feature that has
 * something to follow takes the key while that is what the person looks at.
 */

/** Something that can be followed besides the window's agent. The first that takes a key has it. */
export interface Follower {
  id: string;
  takes(): boolean;
  toggled(): boolean;
  toggle(): void;
  turn(by: 1 | -1): void;
  pause: { enabled(): boolean; toggled(): boolean; run(): void };
}

let followers: readonly Follower[] = [];

export function registerFollower(follower: Follower): () => void {
  followers = [...followers, follower];
  return () => {
    followers = followers.filter((f) => f !== follower);
  };
}

/** The one whose `takes()` is true. `null`: the key is for the window's agent. */
export const follower = (): Follower | null => followers.find((f) => f.takes()) ?? null;

let hasOwn: (() => boolean) | null = null;

/** Says whether the window's own agent has something to follow or to pause. */
export function provideWindowFollow(has: () => boolean): () => void {
  hasOwn = has;
  return () => {
    if (hasOwn === has) hasOwn = null;
  };
}

/** Whether the keys have work with the window's own agent. */
export const windowFollows = (): boolean => hasOwn?.() ?? false;

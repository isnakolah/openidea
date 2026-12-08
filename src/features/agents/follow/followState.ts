/**
 * Follow mode's pause / resume state machine. Any input of the user in an editor or a tool
 * window takes the window over: following pauses until Follow Again (or the Follow Agent
 * toggle), as does Take Over.
 */

export type FollowState =
  | { mode: "following" }
  /** `input`: the user typed, clicked, scrolled or opened a file; `user`: Take Over or a change step. */
  | { mode: "paused"; by: "input" | "user"; lastInput: number };

export const FOLLOWING: FollowState = { mode: "following" };

export const isFollowing = (s: FollowState) => s.mode === "following";

/** The user worked in an editor or a tool window at `now`: paused until Follow Again. */
export function onInput(s: FollowState, now: number): FollowState {
  return s.mode === "following" ? { mode: "paused", by: "input", lastInput: now } : s;
}

/** Take Over in the bar: stays paused until Follow Again. */
export function onPause(s: FollowState, now: number): FollowState {
  return s.mode === "paused" && s.by === "user" ? s : { mode: "paused", by: "user", lastInput: now };
}

export function onResume(): FollowState {
  return FOLLOWING;
}

/** `agents.toggleFollow`. */
export function onToggle(s: FollowState, now: number): FollowState {
  return s.mode === "following" ? onPause(s, now) : onResume();
}

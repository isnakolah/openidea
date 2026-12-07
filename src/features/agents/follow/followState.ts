/**
 * Follow mode's pause / resume state machine. Following pauses at once on input in an
 * editor and resumes after `IDLE_RESUME_MS` without input; Take Over (or the Follow Agent
 * toggle) pauses until Follow Again.
 */

export const IDLE_RESUME_MS = 20_000;

export type FollowState =
  | { mode: "following" }
  /** `input`: the user typed, clicked, scrolled or opened a file; `user`: Take Over or a change step. */
  | { mode: "paused"; by: "input" | "user"; lastInput: number };

export const FOLLOWING: FollowState = { mode: "following" };

export const isFollowing = (s: FollowState) => s.mode === "following";

/** The user worked in an editor at `now`. */
export function onInput(s: FollowState, now: number): FollowState {
  if (s.mode === "following") return { mode: "paused", by: "input", lastInput: now };
  return s.by === "input" ? { ...s, lastInput: now } : s;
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

/** Resumes a pause caused by input once there was none for `IDLE_RESUME_MS`. */
export function onTick(s: FollowState, now: number, idleMs = IDLE_RESUME_MS): FollowState {
  return s.mode === "paused" && s.by === "input" && now - s.lastInput >= idleMs ? FOLLOWING : s;
}

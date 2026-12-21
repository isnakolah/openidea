/**
 * Whether the user is with the agent. Opening something else puts them on their own until they go
 * back to it; their place among the steps is kept.
 */
export type FollowState = { mode: "following" } | { mode: "away" };

export const FOLLOWING: FollowState = { mode: "following" };
export const AWAY: FollowState = { mode: "away" };

export const isFollowing = (s: FollowState) => s.mode === "following";

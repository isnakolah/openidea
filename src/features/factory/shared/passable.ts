import type { HoldReason } from "@/platform/ipc";

const PASSABLE: readonly HoldReason[] = ["capacity", "memory", "disk"];

/** Whether a start that waits for `reason` can go past it once. Money and an open question are answered first. */
export const isPassable = (reason: HoldReason): boolean => PASSABLE.includes(reason);

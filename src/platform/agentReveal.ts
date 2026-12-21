/**
 * Who brings an agent's work to the front. While Follow shows an agent's work step by step, it is
 * the only one that opens windows for it: features that react to an agent's call ask here first
 * and leave their window as it is, so nothing jumps while the user reads.
 */
let guided: (() => boolean) | null = null;

/** Follow registers whether it guides this window now; null when it goes. */
export function setAgentGuide(fn: (() => boolean) | null) {
  guided = fn;
}

/** Whether an agent's call may show its own window or tab. */
export const agentMayReveal = (): boolean => !guided?.();

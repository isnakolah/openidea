import type { Source } from "@/platform/ipc";

/** What the factory reads over the network, by the id of its source. */
export const TRACKERS: Readonly<Record<string, string>> = { jira: "Jira", azure: "Azure DevOps", github: "GitHub" };

/** The host's word for a source the person left out, as opposed to one that could not be used. */
export const LEFT_OUT = "You left it out";

export const isLeftOut = ({ state, detail }: Source): boolean => state === "skipped" && detail === LEFT_OUT;

/** The tracker that the argument `{ source }` of an action names. */
export function trackerOf(arg: unknown): string | null {
  const source = (arg as { source?: unknown } | undefined)?.source;
  return typeof source === "string" && source in TRACKERS ? source : null;
}

/** Following one person: their live work, through the step line every agent session has. */
import { executeAction } from "@/platform/actions";
import type { Member } from "@/platform/ipc";
import { useFactory } from "../store";

export function memberNamed(name: string): Member | undefined {
  const { factory, details, openTask } = useFactory.getState();
  const here = openTask === null ? undefined : details.get(openTask);
  // The team's list is the newer one; the task still knows who has left the team.
  return factory?.members.find((m) => m.name === name) ?? here?.people.find((m) => m.name === name);
}

/**
 * Shows `name`'s steps as they happen, still speaking to everyone; false when they have none.
 * `hold` shows only the line that says what they do, until the person goes along.
 */
export async function watch(name: string, hold = false): Promise<boolean> {
  const session = memberNamed(name)?.session;
  return !!session && executeAction("agents.followSession", hold ? { session, hold } : session);
}

export function stopFollowing(): void {
  if (useFactory.getState().following === null) return;
  useFactory.setState({ following: null });
  void executeAction("agents.followSession", null);
}

/** Watches `name` and speaks to them. */
export async function follow(name: string): Promise<boolean> {
  useFactory.setState({ following: name });
  return watch(name);
}

/** The whole trail of a session, one row per thing it did. */
export const showTrail = (session: string) => void executeAction("agents.openTaskInEditor", session);

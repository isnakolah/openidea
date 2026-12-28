/**
 * Who the one Follow switch is for: somebody of the team (the Lead, unless the user picks another),
 * or a session that works in this checkout. One is followed at a time.
 */
import type { AgentTask } from "@/bindings";
import { useProject } from "@/platform/project";
import { tx } from "@/platform/i18n";
import { useFollowers, type FollowChoice, type Follower } from "@/workbench/contributions";
import { isBusy } from "../model";
import { useAgents } from "../store";
import { switchOff, taskStyle, useFollow } from "./followStore";
import { worksIn } from "./model";
import { startFollowing } from "./pacer";

const followers = () => useFollowers.getState().all;

/** The sessions at work here. A factory's are followed by its own choices. */
function sessions(): AgentTask[] {
  const root = useProject.getState().project?.root ?? null;
  return [...useAgents.getState().tasks.values()].filter(
    (t) => isBusy(t.status) && !t.factory && (root === null || worksIn(t, root)),
  );
}

/** The team that is followed, or would be; null for the window's own agent. */
function team(): Follower | null {
  const followed = followers().find((f) => f.toggled());
  if (followed) return followed;
  const { on, picked } = useFollow.getState();
  if (on || sessions().some((t) => t.id === picked)) return null;
  return followers().find((f) => f.works()) ?? null;
}

export const isFollowOn = (): boolean => useFollow.getState().on || followers().some((f) => f.toggled());

/** Whether the switch can be pressed: somebody works, or it is on. */
export const canFollow = (): boolean => {
  const { task, active } = useFollow.getState();
  return isFollowOn() || followers().some((f) => f.works()) || (task !== null && active) || sessions().length > 0;
};

export function followOwn(session: string | null = null): void {
  for (const f of followers()) if (f.toggled()) f.leave();
  if (session !== null) useFollow.setState({ picked: session });
  startFollowing();
}

export function toggleFollow(): void {
  const now = team();
  if (now) now.toggle();
  else if (useFollow.getState().on) switchOff();
  else followOwn();
}

/** Another feature follows somebody now. */
export function leaveOwn(): void {
  const { on, picked } = useFollow.getState();
  if (on) switchOff();
  if (picked !== null) useFollow.setState({ picked: null });
}

/** The session that was picked is done: the team's default again. False without a team. */
export function followTheTeam(): boolean {
  const next = followers().find((f) => f.choices().length > 0);
  if (!next) return false;
  leaveOwn();
  next.takeOver();
  return true;
}

/** Who can be followed: the team, its default first, and the sessions at work. */
export function followChoices(): FollowChoice[] {
  const now = team();
  const { task } = useFollow.getState();
  const teams = followers().flatMap((f) => f.choices().map((c) => ({ ...c, current: f === now && c.current })));
  const own = sessions().map(({ id, title: called }): FollowChoice => {
    const { icon, color } = taskStyle(id);
    return {
      id: `session:${id}`,
      label: called,
      action: tx`Follow ${called}`,
      icon,
      color,
      current: now === null && id === task,
      follow: () => followOwn(id),
    };
  });
  return [...teams, ...own];
}

/** Tells `changed` when somebody begins or ends work, or is followed. */
export function watchFollow(changed: () => void): () => void {
  let teams = followers().map((f) => f.subscribe(changed));
  const offs = [
    useFollowers.subscribe(() => {
      teams.forEach((off) => off());
      teams = followers().map((f) => f.subscribe(changed));
      changed();
    }),
    useAgents.subscribe((s, before) => {
      if (s.tasks !== before.tasks) changed();
    }),
    useFollow.subscribe((s, p) => {
      if (s.on !== p.on || s.task !== p.task || s.active !== p.active || s.picked !== p.picked || s.styles !== p.styles)
        changed();
    }),
  ];
  return () => {
    teams.forEach((off) => off());
    offs.forEach((off) => off());
  };
}

/** Whose a run is: who started it, whether the person took it over, and how it changes hands. */
import { call, commands, type RunId, type RunOwner } from "@/platform/ipc";
import { tx } from "@/platform/i18n";
import { notifications } from "@/workbench/contributions";
import { runAgent } from "./agentRuns";
import { agoText, useHostRuns, worktreeAt } from "./places";
import { attachRun, isLive, placeOfSession, useRun, type RunSession } from "./store";
import { awayRuns } from "./top";

/** What a run says of its place; an older host leaves it out. */
export interface Placed {
  root?: string | null;
  owner?: RunOwner | null;
  port?: number | null;
}
export type PlacedSession = RunSession & Placed;

const YOU: RunOwner = { kind: "you", name: "", role: null, task: null, startedBy: null, taken: false };

/** Without an owner of its own, a run is the agent's its configuration names, else the person's. */
export function ownerOf(session: PlacedSession | undefined): RunOwner {
  if (session?.owner) return session.owner;
  const agent = session ? runAgent(session.config) : null;
  return agent ? { ...YOU, kind: "agent", name: agent.name ?? "" } : YOU;
}

const ROLE_NAME = /^(Lead|Builder|Committer|Tester|Designer|Architect|Reviewer|Specialist)( \d+)?$/;

/** The one who started it, in the person's language; empty for an agent without a name. */
export function starterOf(owner: RunOwner): string {
  const name = (owner.taken ? owner.startedBy : owner.name) ?? "";
  const [, role, number = ""] = ROLE_NAME.exec(name) ?? [];
  return role ? tx(role) + number : name;
}

/** "Started by the Tester 12 min ago", "Yours. The Tester started it 12 min ago". */
export function ownerText(owner: RunOwner, startedAt: number, now: number): string {
  const ago = agoText(now - startedAt);
  const who = starterOf(owner);
  if (owner.taken) {
    if (!who) return tx`Yours. An agent started it ${ago}`;
    return owner.role ? tx`Yours. The ${who} started it ${ago}` : tx`Yours. ${who} started it ${ago}`;
  }
  if (owner.kind === "you") return tx`Started by you ${ago}`;
  if (!who) return tx`Started by an agent ${ago}`;
  return owner.role ? tx`Started by the ${who} ${ago}` : tx`Started by ${who} ${ago}`;
}

/** How a run that is over ended. */
export function endText(session: Pick<RunSession, "status" | "stopped" | "exitCode">): string {
  if (session.stopped) return tx("Stopped by you");
  if (session.status === "failed") return tx("Did not start");
  return tx`Finished · exit ${session.exitCode ?? "?"}`;
}

interface HandOver {
  label: "Take Over" | "Hand Back";
  /** The same with the one it goes back to, for a menu. */
  menuLabel: string;
  hint: string;
  run: () => void;
}

/** What the person can do about whose the run is; `null` for their own, and for one that is over. */
export function handOverOf(session: PlacedSession): HandOver | null {
  const { owner, runId } = session;
  if (!owner || runId === null || !isLive(session)) return null;
  return offer(owner, () => void (owner.taken ? handBack(session, owner) : takeOver(session, owner)));
}

/** The same for a run no tab of this window shows: it gets its tab first. */
export function awayHandOver(id: RunId, owner: RunOwner): HandOver | null {
  return offer(owner, () => void attachRun(id).then((session) => session && handOverOf(session)?.run()));
}

function offer(owner: RunOwner, run: () => void): HandOver | null {
  const who = starterOf(owner);
  if (owner.taken) {
    const back = !who ? tx("Hand Back") : owner.role ? tx`Hand Back to the ${who}` : tx`Hand Back to ${who}`;
    const hint = !who
      ? tx("The agent may restart and stop it again")
      : owner.role
        ? tx`The ${who} may restart and stop it again`
        : tx`${who} may restart and stop it again`;
    return { label: "Hand Back", menuLabel: back, hint, run };
  }
  if (owner.kind === "you") return null;
  return {
    label: "Take Over",
    menuLabel: tx("Take Over"),
    hint: tx("It becomes yours: no agent restarts or stops it"),
    run,
  };
}

/** Takes over the newest run an agent has at `root`, the project or a worktree; `null` when there is none. */
export function takeOverAt(root: string): (() => void) | null {
  const place = worktreeAt(root);
  const { sessions } = useRun.getState();
  const theirs = (owner: RunOwner | null | undefined) => !!owner && owner.kind !== "you" && !owner.taken;
  const here = [
    ...sessions
      .filter((s) => theirs((s as PlacedSession).owner) && placeOfSession(s) === place)
      .map((s) => ({ startedAt: s.startedAt, by: handOverOf(s) })),
    ...awayRuns(useHostRuns.getState().runs, sessions)
      .filter((r) => theirs(r.owner) && worktreeAt(r.root) === place)
      .map((r) => ({ startedAt: r.startedMs ?? 0, by: awayHandOver(r.id, r.owner!) })),
  ].filter((r) => r.by !== null);
  return here.sort((a, b) => b.startedAt - a.startedAt)[0]?.by?.run ?? null;
}

async function change({ id, runId }: PlacedSession, taking: boolean): Promise<boolean> {
  if (runId === null) return false;
  try {
    const { owner } = await call(taking ? commands.runTakeOver(runId) : commands.runHandBack(runId));
    useRun.setState((s) => ({
      // The tab may hold a later run by now.
      sessions: s.sessions.map((o) => (o.id === id && o.runId === runId ? { ...o, owner: owner ?? null } : o)),
    }));
    return true;
  } catch (e) {
    notifications().notify({
      level: "error",
      title: taking ? "The run could not be taken over" : "The run could not be handed back",
      body: e instanceof Error ? e.message : String(e),
      group: "run",
    });
    return false;
  }
}

function say(title: string, session: PlacedSession, undoTakes: boolean) {
  notifications().notify({
    level: "info",
    title,
    key: `run.owner:${session.id}`,
    group: "run",
    actions: [{ label: "Undo", undo: true, run: () => void change(session, undoTakes) }],
  });
}

async function takeOver(session: PlacedSession, owner: RunOwner) {
  if (!(await change(session, true))) return;
  const who = starterOf(owner);
  const title = !who
    ? tx("It is yours now. The agent leaves it alone.")
    : owner.role
      ? tx`It is yours now. The ${who} leaves it alone.`
      : tx`It is yours now. ${who} leaves it alone.`;
  say(title, session, false);
}

async function handBack(session: PlacedSession, owner: RunOwner) {
  if (!(await change(session, false))) return;
  const who = starterOf(owner);
  const title = !who
    ? tx("The agent has it again.")
    : owner.role
      ? tx`The ${who} has it again.`
      : tx`${who} has it again.`;
  say(title, session, true);
}

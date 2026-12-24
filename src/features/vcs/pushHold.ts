/**
 * Asks before the person pushes the branch of a task that the team itself would not push yet, as a
 * commit on it holds what looks like a secret. Every other branch goes as always.
 */
import type { FactoryPushTags, PushTags, RemoteOp } from "@/bindings";
import { tx } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { useWorkPlaces } from "@/workbench/contributions";
import { ask } from "@/workbench/messages";
import { useVcs } from "./store";

interface Pushed {
  branch: string | null;
  commit: string | null;
  tags: FactoryPushTags | null;
}

/** Those that only follow the branch are on commits that are pushed with it. */
const allTags = (tags: PushTags | null | undefined): FactoryPushTags | null =>
  tags === "all" ? { kind: "all" } : null;

/** What `op` pushes; `null` for what sends no commit. */
function pushed(op: RemoteOp): Pushed | null {
  switch (op.op) {
    case "push":
      return { branch: null, commit: null, tags: allTags(op.tags) };
    case "pushBranch":
      return { branch: op.branch, commit: op.revision, tags: null };
    case "pushSelected":
      return { branch: op.selection.branch, commit: op.selection.revision, tags: allTags(op.tags) };
    case "forcePushRejected":
      return { branch: op.divergence.source, commit: null, tags: allTags(op.tags) };
    case "pushTag":
      return { branch: null, commit: null, tags: { kind: "one", name: op.tag } };
    default:
      return null;
  }
}

/** "pay.ts, line 1" in the person's language. */
function placeWords(place: string): string {
  const at = /^(.+), line (\d+)$/.exec(place);
  if (!at) return place;
  const [, file = "", line = ""] = at;
  return tx`${file}, line ${line}`;
}

async function reasonOf(repo: string | null, op: RemoteOp): Promise<string | null> {
  const push = pushed(op);
  if (!push) return null;
  const { branch, commit, tags } = push;
  const { heads, repo: selected } = useVcs.getState();
  const named = branch ?? heads[repo ?? selected ?? ""]?.head ?? useVcs.getState().branch?.head ?? "HEAD";
  try {
    const hold = await call(commands.factoryPushCheck(repo, branch, commit, tags));
    if (!hold) return null;
    const name = useWorkPlaces.getState().places.find((p) => p.task === hold.task)?.ref ?? named;
    switch (hold.kind) {
      case "secret": {
        const place = placeWords(hold.place);
        return tx`${place} on the branch of ${name} holds what looks like a secret.`;
      }
      case "message":
        return tx`A commit message on the branch of ${name} holds what looks like a secret.`;
      case "unknown": {
        const { why } = hold;
        return tx`It could not be checked whether the branch of ${name} holds a secret: ${why}`;
      }
    }
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    const name = named;
    return tx`It could not be checked whether the branch of ${name} holds a secret: ${why}`;
  }
}

/** Whether these have to be looked at first: nothing else waits before it starts. */
export const needsPushCheck = (targets: readonly { op: RemoteOp }[]): boolean =>
  useWorkPlaces.getState().factory && targets.some(({ op }) => pushed(op) !== null);

/** Whether these may be pushed: nothing holds them back, or the person pushes them all the same. */
export async function mayPush(targets: readonly { repo: string | null; op: RemoteOp }[]): Promise<boolean> {
  if (!needsPushCheck(targets)) return true;
  const found = await Promise.all(targets.map(({ repo, op }) => reasonOf(repo, op)));
  const reasons = [...new Set(found.filter((reason) => reason !== null))];
  if (!reasons.length) return true;
  const { button } = await ask({
    title: tx("Push a Secret?"),
    body: `${reasons.join("\n")}\n\n${tx("Once it is pushed, others can read it, also after it is taken out again.")}`,
    icon: "warning",
    focusCancel: true,
    buttons: [{ id: "push", label: "Push Anyway" }],
  });
  return button === "push";
}

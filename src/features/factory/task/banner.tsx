/** Above a file of the task's worktree: where this is, who is in it, and the way back. */
import { useDocMeta } from "@/editor/core/model/document";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { Button } from "@/ui";
import { AGENT_FILE_DECORATIONS, useFileDecorations, type EditorBanner } from "@/workbench/contributions";
import { Note, personLabel } from "../shared/ui";
import { useFactory } from "../store";
import { useLateAnswer, type LateAnswer } from "./answers";
import { openTask, showMessage } from "./open";
import { BackToWork } from "./parts";
import { currentCandidate, inFolder, workerOf } from "./places";

const inside = (path: string, folder: string) => path.startsWith(`${folder.replace(/[\\/]+$/, "")}/`);

/** Whether `who`'s session writes `path` right now, by the mark Follow puts on the file. */
const useEditingNow = (path: string, who: string | undefined) => {
  const mark = useFileDecorations((s) => s.providers.get(AGENT_FILE_DECORATIONS)?.get(path)?.tooltip);
  return who !== undefined && mark === tx`${who} is editing`;
};

export function usePlaceBanner(path: string): EditorBanner | null {
  const detail = useFactory((s) => (s.openTask === null ? undefined : s.details.get(s.openTask)));
  const following = useFactory((s) => s.following);
  const kept = useFactory((s) => s.factory?.delegation.protected);
  const root = useProject((s) => s.project?.root);
  const unsaved = useDocMeta((s) => !!s[path]?.dirty);
  const late = useLateAnswer();
  const testing = detail?.card.state === "testing";
  // The folder is the Builder's. A Tester runs the candidate, which later edits here do not change.
  const candidate = detail && testing ? currentCandidate(detail) : undefined;
  const owner = detail && (candidate ? detail.people.find((p) => p.name === candidate.by) : workerOf(detail));
  const name = owner && personLabel(owner.name, owner);
  const editing = useEditingNow(path, owner?.name.replace(/-/g, " "));
  if (!detail || !root || !inside(path, root)) return null;
  const { id, state } = detail.card;
  const file = path.slice(root.length + 1).replaceAll("\\", "/");
  const keeps = kept?.find((g) => inFolder(file, g));
  if (keeps)
    return { text: tx`Protected. You kept ${keeps} for yourself. Agents can read this file. They cannot edit it.` };
  if (late && late.task !== id)
    return {
      text: tx`${personLabel(late.by)} answered your question on #${late.task} after you left.`,
      actions: [{ label: tx`Open #${late.task}`, run: () => void openAnswer(late) }],
    };
  const worktree = detail.workspace.path;
  if (!worktree || worktree.replace(/[\\/]+$/, "") !== root || (state !== "building" && !testing)) return null;
  const place = !name
    ? tx`You are in the worktree for #${id}.`
    : following === owner.name
      ? tx`You are following ${name} on #${id}.`
      : tx`You are in ${name}’s worktree for #${id}.`;
  const grant = detail.grants.find((g) => (g.state === "active" || g.state === "used") && inFolder(file, g.target));
  const more = grant
    ? tx`This shared file is open to ${personLabel(grant.by)} ${grant.until}.`
    : candidate
      ? unsaved
        ? tx`Your unsaved edit is kept and is not part of candidate ${candidate.letter}.`
        : tx`What you change here is not part of candidate ${candidate.letter}.`
      : editing
        ? tx`${name!} is editing this file now.`
        : "";
  return { text: more ? `${place} ${more}` : place };
}

async function openAnswer({ task, message }: LateAnswer): Promise<void> {
  await openTask(task);
  if (message && useFactory.getState().openTask === task) await showMessage(message);
}

export function PlaceBanner({ banner }: { path: string; banner: EditorBanner }) {
  return (
    <Note
      tone="info"
      action={
        <>
          {banner.actions?.map((a) => (
            <Button key={a.label} size="small" onClick={a.run}>
              {a.label}
            </Button>
          ))}
          <BackToWork />
        </>
      }
    >
      {banner.text}
    </Note>
  );
}

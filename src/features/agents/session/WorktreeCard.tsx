/**
 * The `worktree` card the IDE posts when Start task (or a suggestion) moves the session into its
 * ticket's worktree: one line that opens to where it works now, on which branch, and that the main
 * checkout is left alone. Undo runs `workflow.card.worktree.undo`; Open in new window `…openWindow`.
 */
import type { WorkflowCard } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { ChatCardFrame } from "@/workbench/ChatCard";
import { chatCardActionId, type ChatCardActionArgs, type ChatCardProps } from "@/workbench/contributions";

export interface WorktreeData {
  path: string;
  branch: string;
  base: string | null;
  ticketKey: string | null;
  mainBranch: string | null;
  undone: boolean;
  removed: boolean;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** The card's data, or null when it lacks the worktree's folder or branch. */
export function worktreeData(card: WorkflowCard): WorktreeData | null {
  const d = typeof card.data === "object" && card.data !== null ? (card.data as Record<string, unknown>) : {};
  const path = str(d.path);
  const branch = str(d.branch);
  if (!path || !branch) return null;
  return {
    path,
    branch,
    base: str(d.base),
    ticketKey: str(d.ticketKey),
    mainBranch: str(d.mainBranch),
    undone: d.undone === true,
    removed: d.removed === true,
  };
}

/** The worktree's folder as the card names it: `../<Repo>.worktrees/<KEY>`. */
export function shortPath(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length >= 2 ? `../${parts.slice(-2).join("/")}` : path;
}

export function WorktreeCard(props: ChatCardProps) {
  const t = useTx();
  const { task, card, cwd, runAction } = props;
  const data = worktreeData(card);
  if (!data) return props.fallback;
  const path = shortPath(data.path);
  const title = data.undone ? t("Back in the main checkout") : t("Moved to a worktree");
  const open = () => {
    const args: ChatCardActionArgs = { task, card, action: "openWindow", cwd };
    void executeAction(chatCardActionId("worktree", "openWindow"), args);
  };
  return (
    <ChatCardFrame
      // Undo changes the line itself: no "Undo" answer next to it.
      props={{ ...props, request: undefined }}
      title={title}
      figure={data.ticketKey}
      icon="branch"
      buttons={
        card.state === "active" && !data.undone
          ? [
              {
                id: "openWindow",
                label: t("Open in new window"),
                kind: "link",
                run: open,
              },
              {
                id: "undo",
                label: t("Undo"),
                kind: "link",
                detail: t("Back to the main checkout"),
                run: () => runAction("undo", { name: "Undo, stay in main checkout" }),
              },
            ]
          : []
      }
    >
      <span>
        {data.undone
          ? data.removed
            ? t`The worktree ${path} had no changes and was removed.`
            : t`The worktree ${path} has changes, so it was kept.`
          : data.base
            ? t`${path}, on ${data.branch} from ${data.base}.`
            : t`${path}, on ${data.branch}.`}
      </span>
      {!data.undone && (
        <span>
          {data.mainBranch
            ? t`Your main checkout on ${data.mainBranch} is untouched.`
            : t("Your main checkout is untouched.")}
        </span>
      )}
    </ChatCardFrame>
  );
}

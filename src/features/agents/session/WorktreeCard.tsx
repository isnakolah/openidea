/**
 * The `worktree` card the IDE posts when Start task (or a suggestion) moves the session into its
 * ticket's worktree: where it works now, on which branch, and that the main checkout is left
 * alone. Undo runs `workflow.card.worktree.undo`; Open in new window `…openWindow`.
 */
import type { WorkflowCard } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import styles from "./WorkflowCard.module.css";
import own from "./WorktreeCard.module.css";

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

export function WorktreeCard({ card, runAction, fallback }: ChatCardProps) {
  const t = useTx();
  const data = worktreeData(card);
  if (!data) return fallback;
  const key = data.ticketKey;
  const title = data.undone
    ? t("Back in the main checkout")
    : key
      ? t`Switched to a worktree for ${key}`
      : t("Switched to a worktree");
  const active = card.state === "active" && !data.undone;
  return (
    <section
      className={clsx(styles.card, active && own.moved, card.state === "dismissed" && styles.dismissed)}
      data-workflow-card="worktree"
      aria-label={title}
    >
      <div className={styles.head}>
        <span className={styles.title}>{title}</span>
        <ChatCardUpdated updatedMs={card.updatedMs} />
      </div>
      {data.undone ? (
        <p className={own.text}>
          {data.removed
            ? t`The session works in the main checkout again. The worktree ${shortPath(data.path)} had no changes and was removed.`
            : t`The session works in the main checkout again. The worktree ${shortPath(data.path)} has changes, so it was kept.`}
        </p>
      ) : (
        <p className={own.text}>
          <span className={own.mono}>{shortPath(data.path)}</span>
          <br />
          {data.base ? t`On ${data.branch}, from ${data.base}.` : t`On ${data.branch}.`}{" "}
          {data.mainBranch
            ? t`Your main checkout on ${data.mainBranch} is untouched.`
            : t("Your main checkout is untouched.")}
        </p>
      )}
      {active && (
        <div className={clsx(styles.actions, own.actions)}>
          <Button size="small" onClick={() => runAction("undo", { name: "Undo, stay in main checkout" })}>
            {t("Undo, stay in main checkout")}
          </Button>
          <Button size="small" onClick={() => runAction("openWindow", { name: "Open in new window" })}>
            {t("Open in new window")}
          </Button>
        </div>
      )}
    </section>
  );
}

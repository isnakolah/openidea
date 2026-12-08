/**
 * Merge Back's words and choices, apart from its card: the mode it starts with, the check
 * chips under the commits, and the line under the Into picker.
 */
import type { AgentMergeMode, AgentMergePreview } from "@/bindings";
import type { tx as Tx } from "@/platform/i18n";

export type ChipTone = "good" | "warn" | "bad" | "neutral";

export interface CheckChip {
  tone: ChipTone;
  text: string;
  /** The files behind the chip, as its tooltip. */
  title?: string;
}

/** Fast-forward when the target has nothing the branch lacks; otherwise one squashed commit. */
export const defaultMode = (p: AgentMergePreview): AgentMergeMode => (p.canFastForward ? "fastForward" : "squash");

/** The mode to keep once a new preview arrives: the user's, unless it can't be done any more. */
export function keptMode(mode: AgentMergeMode | null, p: AgentMergePreview): AgentMergeMode {
  if (!mode || (mode === "fastForward" && !p.canFastForward)) return defaultMode(p);
  return mode;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The checks under the commits: conflicts, the main checkout's own files, the chat. */
export function checkChips(p: AgentMergePreview, sameBranch: boolean, tx: typeof Tx): CheckChip[] {
  const chips: CheckChip[] = [];
  const dirty = p.mainDirty;
  const switching = sameBranch || p.mainBranch !== p.target;
  if (!sameBranch) {
    const files = p.conflicts;
    const count = files?.length ?? 0;
    if (!files) chips.push({ tone: "neutral", text: tx("Conflicts unknown until it merges") });
    else if (!count) chips.push({ tone: "good", text: tx("No conflicts") });
    else
      chips.push({
        tone: "bad",
        text: plural(count, tx("1 file conflicts"), tx`${count} files conflict`),
        title: files.join("\n"),
      });
  }
  if (dirty > 0)
    chips.push(
      switching
        ? {
            tone: "warn",
            text: plural(
              dirty,
              tx("Your 1 changed file there is stashed first"),
              tx`Your ${dirty} changed files there are stashed first`,
            ),
          }
        : {
            tone: "good",
            text: plural(dirty, tx("Your 1 changed file there stays"), tx`Your ${dirty} changed files there stay`),
          },
    );
  const uncommitted = p.uncommitted;
  if (uncommitted > 0)
    chips.push({
      tone: "neutral",
      text: plural(
        uncommitted,
        tx("1 uncommitted file is committed first"),
        tx`${uncommitted} uncommitted files are committed first`,
      ),
    });
  chips.push({ tone: "good", text: tx("Chat kept") });
  return chips;
}

/** The line under the Into picker: where the merge happens and what it does to the main checkout. */
export function intoDetail(p: AgentMergePreview, sameBranch: boolean, root: string, tx: typeof Tx): string {
  const main = p.mainBranch;
  if (sameBranch)
    return main ? tx`Replaces ${main} in your main worktree, ${root}` : tx`Checked out in your main worktree, ${root}`;
  if (main === p.target) return tx`Checked out in your main worktree, ${root}`;
  return main
    ? tx`Your main worktree is on ${main}; it switches to this branch`
    : tx`Not checked out in your main worktree`;
}

/** The commit-count caption beside the card's title. */
export const commitCount = (count: number, tx: typeof Tx) => (count === 1 ? tx("1 commit") : tx`${count} commits`);

/** What the agent is asked when the user wants it to resolve the conflicts in its worktree. */
export function resolvePrompt(branch: string, target: string, files: readonly string[]): string {
  const list = files.map((f) => `\`${f}\``).join(", ");
  return (
    `Merge \`${target}\` into your branch \`${branch}\` and resolve the conflicts` +
    (list ? ` in ${list}` : "") +
    ". Keep both sides' intent, run the tests, and commit the merge."
  );
}

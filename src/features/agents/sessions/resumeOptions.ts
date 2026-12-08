/**
 * Where a session whose worktree was removed can carry on, and what each place does, in the
 * order the Sessions pane offers them: the recommended one first.
 */
import type { ResumeOptions, ResumePlace } from "@/bindings";
import type { tx as Tx } from "@/platform/i18n";

export interface ResumeChoice {
  place: ResumePlace;
  label: string;
  detail: string;
  recommended: boolean;
  /** Why it can't be used; null when it can. */
  unavailable: string | null;
  /** It switches or shelves the main checkout, so the user is asked first. */
  touchesMain: boolean;
}

export function resumeLabel(place: ResumePlace, tx: typeof Tx): string {
  switch (place) {
    case "mainCheckout":
      return tx("Resume in Main Checkout");
    case "newWorktree":
      return tx("Resume in New Worktree");
    case "newBranch":
      return tx("Resume on New Branch");
    case "oldWorktree":
      return tx("Restore Worktree and Resume");
  }
}

const shelving = (n: number, tx: typeof Tx) =>
  n === 0 ? "" : ` ${n === 1 ? tx("Shelves your 1 changed file first.") : tx`Shelves your ${n} changed files first.`}`;

/** The four places for `o`; merged work resumes in the main checkout, kept work in its worktree. */
export function resumeChoices(o: ResumeOptions, tx: typeof Tx): ResumeChoice[] {
  const target = o.target ?? "main";
  const branch = o.branch ?? "";
  const kept = o.branchExists && o.unmerged > 0;
  const shelves = shelving(o.mainDirty, tx);
  const folder = o.oldFolder ?? "";
  const restore: ResumeChoice = {
    place: "oldWorktree",
    label: tx("Its old worktree"),
    detail: !o.branchExists
      ? tx("Not available: its branch was deleted after merging.")
      : kept
        ? o.unmerged === 1
          ? tx`Recreates ${folder} from its branch, so the unmerged commit is there.`
          : tx`Recreates ${folder} from its branch, so the ${o.unmerged} unmerged commits are there.`
        : tx`Recreates ${folder} from its branch.`,
    recommended: kept,
    unavailable: o.branchExists ? null : tx("Not available: its branch was deleted after merging."),
    touchesMain: false,
  };
  const worktree: ResumeChoice = {
    place: "newWorktree",
    label: tx("New worktree"),
    detail: o.branchExists
      ? tx`From ${branch}, in a new folder.`
      : o.mainDirty > 0
        ? tx`From ${target}, away from the ${o.mainDirty} changed files in your main checkout.`
        : tx`From ${target}, in a new folder.`,
    recommended: false,
    unavailable: null,
    touchesMain: false,
  };
  const onMain = kept ? branch : target;
  const main: ResumeChoice = {
    place: "mainCheckout",
    label: tx("Main checkout"),
    detail: kept
      ? tx`Checks out ${branch} there.` + shelves
      : o.mainBranch === target
        ? tx`Continue on ${target}, where this work was merged.` + shelves
        : tx`Checks out ${target} there, where this work was merged.` + shelves,
    recommended: !kept,
    unavailable: null,
    touchesMain: o.mainDirty > 0 || o.mainBranch !== onMain,
  };
  const newBranch: ResumeChoice = {
    place: "newBranch",
    label: tx("New branch"),
    detail: kept
      ? o.unmerged === 1
        ? tx`From ${target}. The commit stays behind on its branch.`
        : tx`From ${target}. The ${o.unmerged} commits stay behind on their branch.`
      : tx`${o.newBranch} in your main checkout.` + shelves,
    recommended: false,
    unavailable: null,
    touchesMain: true,
  };
  return kept ? [restore, worktree, main, newBranch] : [main, worktree, newBranch, restore];
}

/** What the confirmation says the main checkout goes through, or null when nothing changes there. */
export function mainCheckoutChange(o: ResumeOptions, choice: ResumeChoice, tx: typeof Tx): string | null {
  if (!choice.touchesMain) return null;
  const target = o.target ?? "main";
  const kept = o.branchExists && o.unmerged > 0;
  const branch = (kept ? o.branch : null) ?? target;
  const current = o.mainBranch;
  const what =
    choice.place === "newBranch"
      ? tx`It starts ${o.newBranch} from ${target} in your main checkout.`
      : current === branch
        ? tx`It continues in your main checkout on ${branch}.`
        : current
          ? tx`It checks out ${branch} in your main checkout, which is on ${current}.`
          : tx`It checks out ${branch} in your main checkout.`;
  const shelf =
    o.mainDirty > 0
      ? o.mainDirty === 1
        ? tx("Your 1 changed file there is shelved first; Git › Show Stashes has it.")
        : tx`Your ${o.mainDirty} changed files there are shelved first; Git › Show Stashes has them.`
      : null;
  return [what, shelf].filter(Boolean).join("\n\n");
}

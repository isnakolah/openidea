/**
 * The commits card's Commit and Commit and Push buttons: make the commits the card plans (only
 * the files each names, so local-only changes stay out), then push. Runs only from the user's
 * click, after a confirmation; the agent then hears the shas.
 */
import { executeActionOrThrow, getAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, type FileStatus_Serialize } from "@/platform/ipc";
import { planCommits, type PlannedCommit } from "@/platform/plannedCommits";
import {
  notifications,
  PUSH_CURRENT_BRANCH_ACTION,
  type ChatCardActionArgs,
  type PushCurrentBranchArgs,
} from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { create } from "zustand";
import styles from "./WorkflowCards.module.css";

/** The commits card's own buttons: `workflow.card.commits.<id>`. */
export const COMMIT_ACTION = "commit";
export const COMMIT_AND_PUSH_ACTION = "commitAndPush";

const keyOf = (task: string, cardId: string) => `${task}\u0000${cardId}`;

/** The commits cards whose commits are being made, by task and card id. */
const useCommitting = create<{ keys: ReadonlySet<string> }>(() => ({ keys: new Set() }));

function setCommitting(key: string, on: boolean) {
  useCommitting.setState((s) => {
    const keys = new Set(s.keys);
    if (on) keys.add(key);
    else keys.delete(key);
    return { keys };
  });
}

export const useIsCommitting = (task: string, cardId: string) => useCommitting((s) => s.keys.has(keyOf(task, cardId)));

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function fail(title: string, e: unknown) {
  notifications().notify({ level: "error", title, body: message(e) });
}

const trimSlashes = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
const isIn = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

function FileCount({ count }: { count: number }) {
  const t = useTx();
  return <span className={styles.caption}>{count === 1 ? t("1 file") : t`${count} files`}</span>;
}

function ConfirmBody({ commits, others, push }: { commits: PlannedCommit[]; others: number; push: boolean }) {
  const t = useTx();
  const count = commits.length;
  return (
    <div className={styles.confirmBody}>
      <p className={styles.text}>
        {push
          ? count === 1
            ? t("Make this commit, then push the current branch:")
            : t`Make these ${count} commits, then push the current branch:`
          : count === 1
            ? t("Make this commit:")
            : t`Make these ${count} commits:`}
      </p>
      <ul className={styles.commits}>
        {commits.map((c) => (
          // Each changed file goes into one commit only.
          <li key={c.files[0]} className={styles.commit}>
            <span className={styles.commitSubject} title={c.message}>
              {c.subject}
            </span>
            <FileCount count={c.files.length} />
          </li>
        ))}
      </ul>
      {others > 0 && (
        <p className={styles.text}>
          {others === 1
            ? t("1 other changed file stays uncommitted.")
            : t`${others} other changed files stay uncommitted.`}
        </p>
      )}
    </div>
  );
}

/** The repository root the session folder `cwd` is in: the innermost one. */
async function repositoryOf(cwd: string): Promise<{ root: string; inner: string[] } | null> {
  const roots = (await call(commands.vcsRoots())).map((r) => trimSlashes(r.root));
  const root = roots.filter((r) => isIn(trimSlashes(cwd), r)).sort((a, b) => b.length - a.length)[0];
  return root ? { root, inner: roots.filter((r) => r !== root && isIn(r, root)) } : null;
}

/**
 * Makes the commits the card plans, in order, each with only its changed files, then pushes the
 * current branch when `push`. The other changed files are left alone.
 */
export async function commitPlanned(args: ChatCardActionArgs, push: boolean): Promise<void> {
  const failTitle = tx("Couldn't commit");
  const cwd = args.cwd;
  const repo = cwd ? await repositoryOf(cwd).catch(() => null) : null;
  if (!cwd || !repo) {
    args.cancel?.();
    return fail(failTitle, tx("The session's folder is not in a repository of the project"));
  }
  const { root, inner } = repo;
  let statuses: FileStatus_Serialize[];
  try {
    statuses = (await call(commands.vcsStatus())).filter(
      (s) => !s.dir && s.path.startsWith(`${root}/`) && !inner.some((r) => s.path.startsWith(`${r}/`)),
    );
  } catch (e) {
    args.cancel?.();
    return fail(failTitle, e);
  }
  const plan = planCommits(
    [args.card],
    cwd,
    statuses.map((s) => s.path),
  );
  if (!plan) {
    args.cancel?.();
    return fail(failTitle, tx("None of the files the card plans to commit has changed"));
  }
  const ok = await confirm({
    title: push ? tx("Commit and Push") : tx("Commit"),
    message: <ConfirmBody commits={plan.commits} others={plan.rest.length} push={push} />,
    ok: push ? tx("Commit and Push") : tx("Commit"),
  });
  if (!ok) return args.cancel?.();

  const key = keyOf(args.task, args.card.id);
  const staged = statuses.filter((s) => s.staged !== null).map((s) => trimSlashes(s.path));
  const made: { sha: string; subject: string }[] = [];
  const committed = new Set<string>();
  setCommitting(key, true);
  try {
    for (const c of plan.commits) {
      const files = new Set(c.files);
      // Already staged files of other commits (or of none) stay out of this one, and stay staged.
      const exclude = staged.filter((f) => !files.has(f) && !committed.has(f));
      // oxlint-disable-next-line no-await-in-loop -- in the planned order; a failure stops the rest
      const sha = await call(
        commands.vcsCommit(root, c.message, {
          amend: false,
          signOff: false,
          author: null,
          runHooks: true,
          stage: c.files,
          exclude,
        }),
      );
      made.push({ sha, subject: c.subject });
      c.files.forEach((f) => committed.add(f));
    }
  } catch (e) {
    fail(failTitle, e);
    if (!made.length) return args.cancel?.();
    args.report?.(`${madeNote(made)}; the next planned commit failed (${message(e)}), so nothing was pushed`);
    return;
  } finally {
    setCommitting(key, false);
  }

  const others = plan.rest.length;
  const parts = [madeNote(made)];
  if (others) parts.push(`${others} other changed file${others === 1 ? "" : "s"} left uncommitted`);
  if (push) parts.push((await pushBranch(root)) ? "pushed the branch" : "the push failed");
  args.report?.(`${parts.join("; ")}. Update the commits card with these shas`);
  const count = made.length;
  notifications().notify({
    level: "info",
    title: count === 1 ? tx("Made 1 commit") : tx`Made ${count} commits`,
    body: made.map((m) => `${m.sha.slice(0, 8)} ${m.subject}`).join("\n"),
  });
}

/** Pushes through the version control feature, which reports the push itself. */
async function pushBranch(repo: string): Promise<boolean> {
  const result = { pushed: false };
  try {
    if (!getAction(PUSH_CURRENT_BRANCH_ACTION)) throw new Error(tx("The IDE can't push this repository"));
    const pushArgs: PushCurrentBranchArgs = { repo, onDone: (pushed) => void (result.pushed = pushed) };
    await executeActionOrThrow(PUSH_CURRENT_BRANCH_ACTION, pushArgs);
  } catch (e) {
    fail(tx("Couldn't push"), e);
  }
  return result.pushed;
}

/** For the agent, in English: the commits made, with their full shas. */
const madeNote = (made: readonly { sha: string; subject: string }[]) =>
  `made the commits ${made.map((m) => `${m.sha} "${m.subject}"`).join(", ")}`;

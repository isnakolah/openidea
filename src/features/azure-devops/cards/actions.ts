/**
 * What the pull request cards' buttons do. Each runs only from a user's click on its button:
 * create the pull request (committing and pushing first), send a review. The agent's tools
 * never reach these.
 */
import { Channel } from "@tauri-apps/api/core";
import { getAction, executeAction, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, commands, nextRequestId, type AdoPrSummary } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { planCommits } from "@/platform/plannedCommits";
import {
  TICKET_TRANSITION_ACTION,
  chatCardActionId,
  notifications,
  type ChatCardActionArgs,
  type TicketTransitionArgs,
} from "@/workbench/contributions";
import { readStatusOf } from "@/features/vcs/store";
import { confirm } from "@/workbench/messages";
import { reloadBranchPr, useBranchPr } from "../data/branchPr";
import { connectedRoot } from "../data/connection";
import { replyToThread } from "../data/pullRequest";
import { clearDraft } from "../review/drafts";
import { POST_ACTION, POST_AND_RESOLVE_ACTION } from "./asks";
import { cardPrId, prDescription, repoRelative } from "./model";
import { CREATE_ACTION, draftEdits, type PrDraftData } from "./prDraftModel";
import { SEND_ACTION, reviewEdits, summaryText, type ReviewSendData } from "./ReviewSendCard";
import { cardKey, setBusy } from "./state";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function fail(title: string, e: unknown) {
  notifications().notify({ level: "error", title, body: message(e) });
}

function prCreated(pr: AdoPrSummary) {
  notifications().notify({
    level: "info",
    title: tx`Created pull request ${pr.id}`,
    body: pr.title,
    actions: [{ label: tx("Open on Azure DevOps"), run: () => void openExternalUrl(pr.webUrl) }],
  });
}

/** What the draft's Create button passes along (`ChatCardChoice.value`). */
export interface CreateValue {
  ticketKey?: string | null;
}

/**
 * Commit (after asking), push and create the pull request from the draft's current text. When
 * the session's commits card plans commits, the changed files are committed as it plans them;
 * else as one commit.
 */
export async function createFromDraft(args: ChatCardActionArgs): Promise<void> {
  const key = cardKey(args.task, args.card.id);
  const root = useBranchPr.getState().root ?? connectedRoot();
  if (!root) {
    args.cancel?.();
    return fail(tx("Couldn't create the pull request"), tx("The project has no Azure DevOps repository"));
  }
  const data = (args.card.data ?? {}) as PrDraftData;
  const edits = draftEdits(args.task, args.card.id, data);
  const title = edits.title.trim();
  const description = prDescription(edits.sections);
  setBusy(key, true);
  try {
    const statuses = await readStatusOf(root);
    const changed = statuses.filter((s) => !s.dir && String(s.path).startsWith(`${root}/`));
    if (changed.length) {
      const paths = changed.map((s) => s.path);
      const plan = planCommits(args.cards ?? [], args.cwd ?? root, paths);
      const commits = plan
        ? [...plan.commits, ...(plan.rest.length ? [{ message: title, files: plan.rest }] : [])]
        : [{ message: description ? `${title}\n\n${description}` : title, files: paths }];
      const count = changed.length;
      const planned = plan?.commits.length ?? 0;
      const others = plan?.rest.length ?? 0;
      const ok = await confirm({
        title: tx("Commit, push, create PR"),
        message: !plan
          ? tx`Commit the ${count} changed files as “${title}”, push the branch and create the pull request?`
          : others
            ? tx`Make the ${planned} commits the commits card plans, commit the other ${others} changed files as “${title}”, push the branch and create the pull request?`
            : tx`Make the ${planned} commits the commits card plans (${count} changed files), push the branch and create the pull request?`,
        ok: tx("Commit and Create"),
      });
      if (!ok) return args.cancel?.();
      for (const c of commits) {
        // oxlint-disable-next-line no-await-in-loop -- in the planned order; a failure stops the rest
        await call(
          commands.vcsCommit(
            root,
            c.message,
            {
              amend: false,
              signOff: false,
              author: null,
              runHooks: true,
              stage: c.files,
            },
            nextRequestId(),
          ),
        );
      }
    }
    const output = new Channel<string>();
    const pr = await call(
      commands.adoPrCreate(
        root,
        nextRequestId(),
        { sourceBranch: "", targetBranch: data.target ?? "", title, description, isDraft: false, push: true },
        output,
      ),
    );
    prCreated(pr);
    const ticketKey = (args.value as CreateValue | undefined)?.ticketKey;
    if (edits.moveToReview && ticketKey && getAction(TICKET_TRANSITION_ACTION)) {
      const transition: TicketTransitionArgs = { task: args.task, ticketKey, step: "review" };
      await executeAction(TICKET_TRANSITION_ACTION, transition);
    }
    void reloadBranchPr();
  } catch (e) {
    args.cancel?.();
    fail(tx("Couldn't create the pull request"), e);
  } finally {
    setBusy(key, false);
  }
}

/** What Send review passes along: the session folder the comments' paths are in. */
export interface SendValue {
  cwd: string;
}

/** Posts the overall comment, each line comment as a thread, then the vote. */
export async function sendReview(args: ChatCardActionArgs): Promise<void> {
  const key = cardKey(args.task, args.card.id);
  const branch = useBranchPr.getState();
  const root = branch.root ?? connectedRoot();
  const id = cardPrId(args.card) ?? branch.pr?.pr.id ?? null;
  if (!root || id === null) {
    args.cancel?.();
    return fail(tx("Couldn't send the review"), tx("The review's pull request is not known"));
  }
  const cwd = (args.value as SendValue | undefined)?.cwd ?? root;
  const edits = reviewEdits(args.task, args.card.id, (args.card.data ?? {}) as ReviewSendData);
  const lines = edits.comments.filter((c) => c.text.trim());
  const outside = lines.find((c) => repoRelative(root, cwd, c.file.path) === null);
  if (outside) {
    args.cancel?.();
    return fail(tx("Couldn't send the review"), tx`${outside.file.path} is not in the repository`);
  }
  const summary = summaryText(edits);
  const ok = await confirm({ title: tx`Send your review of PR ${id}?`, message: summary, ok: tx("Send review") });
  if (!ok) return args.cancel?.();
  setBusy(key, true);
  try {
    if (edits.overall.trim())
      await call(commands.adoThreadCreate(root, id, { content: edits.overall, path: null, line: null, endLine: null }));
    for (const c of lines) {
      const line = Math.max(0, (c.file.line ?? 1) - 1);
      // oxlint-disable-next-line no-await-in-loop -- one thread at a time, so a failure stops the rest
      await call(
        commands.adoThreadCreate(root, id, {
          content: c.text,
          path: repoRelative(root, cwd, c.file.path),
          line,
          endLine: line,
        }),
      );
    }
    if (edits.vote !== null) await call(commands.adoPrVote(root, id, edits.vote));
    notifications().notify({ level: "info", title: tx`Sent your review of PR ${id}`, body: summary });
    if (branch.pr?.pr.id === id) void reloadBranchPr();
  } catch (e) {
    args.cancel?.();
    fail(tx("Couldn't send the review"), e);
  } finally {
    setBusy(key, false);
  }
}

/** What Post reply passes along: the thread and the reply as the user left it. */
export interface PostValue {
  pr: number;
  thread: number;
  text: string;
}

async function postReply(args: ChatCardActionArgs, resolve: boolean): Promise<void> {
  const value = args.value as PostValue | undefined;
  if (!value?.text.trim()) return args.cancel?.();
  try {
    await replyToThread(value.pr, value.thread, value.text, resolve);
    clearDraft(value.pr, value.thread);
  } catch (e) {
    args.cancel?.();
    fail(tx("Couldn't post the reply"), e);
  }
}

export function cardActions(): Action[] {
  const isArgs = (arg: unknown): arg is ChatCardActionArgs =>
    !!arg && typeof arg === "object" && "task" in arg && "card" in arg;
  return [
    {
      id: chatCardActionId("prDraft", CREATE_ACTION),
      title: "Commit, Push and Create Pull Request",
      category: "Azure DevOps",
      hidden: true,
      enabled: ({ arg }) => isArgs(arg),
      run: ({ arg }) => (isArgs(arg) ? createFromDraft(arg) : undefined),
    },
    {
      id: chatCardActionId("reviewSend", SEND_ACTION),
      title: "Send Review",
      category: "Azure DevOps",
      hidden: true,
      enabled: ({ arg }) => isArgs(arg),
      run: ({ arg }) => (isArgs(arg) ? sendReview(arg) : undefined),
    },
    {
      id: chatCardActionId("reviewThread", POST_ACTION),
      title: "Post Reply",
      category: "Azure DevOps",
      hidden: true,
      enabled: ({ arg }) => isArgs(arg),
      run: ({ arg }) => (isArgs(arg) ? postReply(arg, false) : undefined),
    },
    {
      id: chatCardActionId("reviewThread", POST_AND_RESOLVE_ACTION),
      title: "Post Reply and Resolve",
      category: "Azure DevOps",
      hidden: true,
      enabled: ({ arg }) => isArgs(arg),
      run: ({ arg }) => (isArgs(arg) ? postReply(arg, true) : undefined),
    },
  ];
}

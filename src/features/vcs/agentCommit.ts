/**
 * A commit an agent session prepared (`prepare_commit`): its files collected into the
 * session's changelist and ticked, its message in the field, the checks run, and a notice in
 * the commit interface until the user commits or declines. The agent never commits itself.
 */
import { create } from "zustand";
import { agentMayReveal } from "@/platform/agentReveal";
import { useProject } from "@/platform/project";
import { collectIntoList, updateChangelists } from "./changelists";
import { checkCommitChanges, onCommitted } from "./changeOps";
import type { CommitProblem } from "./commitChecks";
import { typedCommitMessage, useCommit } from "./commitStore";
import { includeOnly, openCommit, isModalCommit } from "./commitUi";
import { stripSlash } from "./model";
import { useVcs } from "./store";

/** What the agent hears back; the backend's `prepare_commit` outcomes. */
export type AgentCommitOutcome =
  | { outcome: "checksFailed"; findings: { title: string; text: string }[] }
  | {
      outcome: "committed";
      hash: string;
      commits: { repo: string | null; id: string }[];
      message: string;
      changed: {
        message: boolean;
        addedFiles: string[];
        removedFiles: string[];
      };
    }
  | { outcome: "declined"; reason: string };

export interface AgentCommitRequest {
  /** The agent's name ("Claude Code"). */
  provider: string;
  /** The session's changelist and its comment. */
  changelist: string;
  comment?: string;
  /** Absolute paths of the files to commit. */
  paths: string[];
  message: string;
  onOutcome: (outcome: AgentCommitOutcome) => void;
}

interface Prepared {
  provider: string;
  message: string;
  /** Absolute paths the agent asked to commit. */
  files: string[];
  root: string;
  onOutcome: (outcome: AgentCommitOutcome) => void;
}

export const useAgentCommit = create<{ prepared: Prepared | null }>(() => ({
  prepared: null,
}));

/** The message an agent last put in the field: replacing it again doesn't overwrite the user's draft. */
let lastAgentMessage: string | null = null;

/** Text of a check finding for the agent; findings shown as rich content give their title only. */
function findingText(problem: CommitProblem): string {
  return typeof problem.text === "string" ? problem.text : "";
}

function settle(outcome: AgentCommitOutcome) {
  const prepared = useAgentCommit.getState().prepared;
  if (!prepared) return;
  useAgentCommit.setState({ prepared: null });
  prepared.onOutcome(outcome);
}

/** Decline in the notice, or another preparation taking its place. */
export function declineAgentCommit(reason = "The user declined the prepared commit.") {
  settle({ outcome: "declined", reason });
}

export async function prepareAgentCommit(request: AgentCommitRequest): Promise<void> {
  const root = useProject.getState().project?.root;
  if (!root) throw new Error("No project is open");
  const prefix = root.endsWith("/") ? root : `${root}/`;
  const files = [...new Set(request.paths.map(stripSlash).filter((p) => p.startsWith(prefix)))];
  if (!files.length) throw new Error("None of the files is in the project");
  const rels = files.map((p) => p.slice(prefix.length));
  declineAgentCommit("A newer prepare_commit replaced this one.");

  updateChangelists((state) => collectIntoList(state, request.changelist, rels, request.comment).state);
  // Ticking the files first moves the field to the session's changelist, with that list's draft
  // or its comment; only then is the message set, so the list's comment can't replace it.
  useCommit.setState({
    checks: includeOnly(useVcs.getState().status, files),
    checkResult: null,
  });
  const typed = typedCommitMessage();
  const userDraft = typed !== null && typed !== lastAgentMessage;
  if (!userDraft) {
    lastAgentMessage = request.message;
    useCommit.setState({ message: request.message });
  }
  const message = useCommit.getState().message;
  // While Follow guides the window, the Commit window waits for the user to get to that step.
  if (isModalCommit() || agentMayReveal()) openCommit();

  await checkCommitChanges();
  const result = useCommit.getState().checkResult;
  if (result?.blocked) {
    request.onOutcome({
      outcome: "checksFailed",
      findings: result.problems.map((p) => ({
        title: p.title,
        text: findingText(p),
      })),
    });
    return;
  }
  useAgentCommit.setState({
    prepared: {
      provider: request.provider,
      message: userDraft ? message : request.message,
      files,
      root: prefix,
      onOutcome: request.onOutcome,
    },
  });
}

/** The user's commit while a prepared one is shown: what was committed and what they changed. */
export function trackAgentCommits(): () => void {
  return onCommitted(({ committed, message, included }) => {
    const prepared = useAgentCommit.getState().prepared;
    if (!prepared || !committed.length) return;
    const done = included.map((f) => stripSlash(f.path));
    // A commit of none of the prepared files is another one: the prepared commit still waits.
    if (!done.some((f) => prepared.files.includes(f))) return;
    const rel = (p: string) => (p.startsWith(prepared.root) ? p.slice(prepared.root.length) : p);
    settle({
      outcome: "committed",
      hash: committed[0]!.id,
      commits: committed.map(({ repo, id }) => ({ repo, id })),
      message,
      changed: {
        message: message.trim() !== prepared.message.trim(),
        addedFiles: done.filter((f) => !prepared.files.includes(f)).map(rel),
        removedFiles: prepared.files.filter((f) => !done.includes(f)).map(rel),
      },
    });
  });
}

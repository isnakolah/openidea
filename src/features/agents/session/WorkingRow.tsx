import type { AgentEntry, AgentRetry, AgentTask } from "@/bindings";
import { t, useTx } from "@/platform/i18n";
import { basename } from "@/platform/project";
import { executeAction } from "@/platform/actions";
import { Button, Spinner, T } from "@/ui";
import styles from "../Session.module.css";
import { retryParts } from "../composerModel";
import { formatDuration } from "../conversation";
import { openPathLink } from "../Markdown";
import { isWaitingForNetwork, subagentWorking, type SubagentEntry } from "../model";
import { asksInCard } from "../permission";
import { commandProgram } from "../shellCommand";
import { useAgents } from "../store";
import { toolCommand, toolRun } from "../timeline";
import { ACTIVITY_STATUS, activityOf } from "../workingStatus";
import type { ThoughtEntryData, ToolEntryData } from "./conversationRows";
import { commandTitle, type RowTask, shortTitle, useNow, type UserEntry } from "./shared";
import live from "./Stream.module.css";
import { isAbsolute } from "./toolEntries";

/** The agent lost its API connection (or was refused) and retries on its own. */
function Retrying({ retry }: { retry: AgentRetry }) {
  const tx = useTx();
  const now = useNow(1000);
  const { attempt, wait } = retryParts(retry, now);
  return (
    <span className={styles.retrying} title={retry.error ?? undefined}>
      {wait > 0
        ? tx`API request failed, retrying in ${wait}s (attempt ${attempt})`
        : tx`API request failed, retrying (attempt ${attempt})`}
    </span>
  );
}

export function Elapsed({ since }: { since: number }) {
  const now = useNow(1000);
  return <span className={styles.muted}>{formatDuration(now - since)}</span>;
}

/**
 * The end of the conversation while the agent works on it: what it is doing (starting, working,
 * retrying the API) and for how long. Hidden while it waits for an approval, which says so itself.
 */
export function WorkingRow({
  task,
  entries,
  subagent,
  stepShown = false,
}: {
  task: AgentTask;
  entries: AgentEntry[] | null;
  subagent: SubagentEntry | null;
  /** The run at the end shows the step in progress (`LiveStep`), which says the same. */
  stepShown?: boolean;
}) {
  const awaitingCommit = useAgents((s) => s.awaitingCommit.has(task.id));
  const awaitingPush = useAgents((s) => s.awaitingPush.has(task.id));
  if (awaitingCommit && !subagent) return <WaitingForCommit />;
  if (awaitingPush && !subagent) return <WaitingForPush />;
  if (subagent) {
    if (!subagentWorking(subagent.status) || (stepShown && subagent.status !== "needsInput")) return null;
    return (
      <div className={styles.working} role="status">
        <Spinner size={12} />
        {subagent.status === "needsInput" ? <T>Waiting for your answer…</T> : <WorkingLabel turn={entries ?? []} />}
        {subagent.startedMs != null && <Elapsed since={subagent.startedMs} />}
      </div>
    );
  }
  if (task.status !== "running" && task.status !== "starting") return null;
  if (entries?.some((e) => e.type === "permission" && !e.chosen && !asksInCard(e))) return null;
  if (stepShown && task.status === "running" && !task.retry && !isWaitingForNetwork(task)) return null;
  const userAt = entries?.findLastIndex((e) => e.type === "user") ?? -1;
  const lastUser = userAt >= 0 ? (entries![userAt] as UserEntry) : undefined;
  return (
    <div className={styles.working} role="status">
      <Spinner size={12} />
      {isWaitingForNetwork(task) ? (
        <span className={styles.retrying}>
          <T>Waiting for network connection…</T>
        </span>
      ) : task.retry ? (
        <Retrying retry={task.retry} />
      ) : task.status === "starting" ? (
        <T>Starting the agent…</T>
      ) : (
        <WorkingLabel turn={entries?.slice(userAt + 1) ?? []} />
      )}
      {lastUser?.sentMs != null && !lastUser.doneMs && <Elapsed since={lastUser.sentMs} />}
    </div>
  );
}

/** The end of a session (its conversation or its trail) while a commit or push it prepared waits for the user. */
export function AwaitingRow({ task }: { task: Pick<AgentTask, "id"> }) {
  const awaitingCommit = useAgents((s) => s.awaitingCommit.has(task.id));
  const awaitingPush = useAgents((s) => s.awaitingPush.has(task.id));
  if (awaitingCommit) return <WaitingForCommit />;
  if (awaitingPush) return <WaitingForPush />;
  return null;
}

/** The agent prepared a commit (`prepare_commit`): the user commits or declines in the Commit window. */
function WaitingForCommit() {
  return (
    <div className={styles.awaiting} role="status" data-testid="session-waiting">
      <span className={styles.awaitingTitle}>
        <T>Waiting for you</T>
      </span>
      <span className={styles.awaitingText}>
        <T>Press Commit in the Commit window.</T>
      </span>
      <Button size="small" variant="ghost" onClick={() => void executeAction("vcs.commit")}>
        Open Commit
      </Button>
    </div>
  );
}

/** The Push dialog the agent filled in is open: the user pushes there. */
function WaitingForPush() {
  return (
    <div className={styles.awaiting} role="status" data-testid="session-waiting">
      <span className={styles.awaitingTitle}>
        <T>Waiting for you</T>
      </span>
      <span className={styles.awaitingText}>
        <T>Press Push in the Push dialog.</T>
      </span>
    </div>
  );
}

/** What the agent is doing, from the turn's latest output. */
function WorkingLabel({ turn }: { turn: AgentEntry[] }) {
  const tx = useTx();
  const activity = activityOf(turn) ?? "working";
  const entry = turn.at(-1);
  if (activity === "running" && entry?.type === "tool") {
    const command = entry.command || toolRun(entry).command;
    const program = command && commandProgram(command);
    if (program) return tx("Running {program}…").replace("{program}", program);
  }
  return tx(ACTIVITY_STATUS[activity]);
}

type Activity = NonNullable<ReturnType<typeof activityOf>>;

/**
 * The verb of a step in progress, followed by what it works on. Reading's is a keyed message
 * (`agents.step.reading`): "Reading" alone is reading mode's name, translated differently.
 */
const STEP_VERB: Record<Exclude<Activity, "reading">, string> = {
  working: "Working",
  thinking: "Thinking",
  writing: "Writing",
  editing: "Editing",
  deleting: "Deleting",
  moving: "Moving",
  searching: "Searching",
  running: "Running",
  fetching: "Fetching",
  subagent: "Running a subagent",
};

/** The file a tool works on and where: its focus, else the first file it names. */
export function stepFile(entry: ToolEntryData): { path: string; line: number | null } | null {
  if (entry.focus?.path) return { path: entry.focus.path, line: entry.focus.line ?? null };
  const path = entry.locations[0] ?? entry.diffs[0]?.path;
  return path ? { path, line: null } : null;
}

/**
 * The step a run of work is on, under its summary: "Editing Main.java" with the file to open
 * where the agent works, and how long the step has taken.
 */
export function LiveStep({ task, entry }: { task: RowTask; entry: ToolEntryData | ThoughtEntryData }) {
  const tx = useTx();
  const activity = activityOf([entry]) ?? "working";
  const verb = activity === "reading" ? t("agents.step.reading") : tx(STEP_VERB[activity]);
  const file = entry.type === "tool" && entry.kind !== "execute" ? stepFile(entry) : null;
  const command = entry.type === "tool" && entry.kind === "execute" ? toolCommand(entry) : null;
  const purpose = entry.type === "tool" && entry.kind === "execute" ? entry.description : null;
  // A command, or what another call without a file says it does ("Search \"TODO\"").
  const full = entry.type !== "tool" || file ? null : (command ?? (entry.title !== entry.kind ? entry.title : null));
  const detail = full && (command ? purpose || commandTitle(task, full).title : shortTitle(task, full));
  const open = (path: string, line: number | null) =>
    openPathLink({
      path: isAbsolute(path) ? path : `${task.cwd}/${path}`,
      line: line ?? undefined,
    });
  return (
    <div className={live.liveStep}>
      <Spinner size={12} label={verb} />
      <span className={live.liveLabel}>
        {verb}
        {file && (
          <>
            {" "}
            <button
              type="button"
              className={live.liveFile}
              title={file.path}
              onClick={() => open(file.path, file.line)}
            >
              {basename(file.path)}
            </button>
          </>
        )}
        {detail && (
          <>
            {" "}
            <span className={live.liveDetail} title={full ?? undefined}>
              {detail}
            </span>
          </>
        )}
      </span>
      {entry.startedMs != null && (
        <span className={live.liveElapsed}>
          <Elapsed since={entry.startedMs} />
        </span>
      )}
    </div>
  );
}

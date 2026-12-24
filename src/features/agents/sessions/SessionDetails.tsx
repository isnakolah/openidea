/**
 * Sessions' right side for the selected row. A session waiting on a question is answered
 * here; a running one shows what it does and takes a reply; the others show where they work
 * and what they haven't landed. A new session or a suggestion shows what starting it does; a
 * session another app recorded shows where it ran and imports (or forks) when opened.
 */
import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import type { AgentConfigOption, AgentEntry, AgentProvider, AgentTask, AgentWorkStatus, PrRef } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useT, useTx, type tx as Tx } from "@/platform/i18n";
import { jiraStage } from "@/platform/jiraStatus";
import { formatBinding, hostBinding } from "@/platform/keymap";
import { openExternalUrl } from "@/platform/openUrl";
import { reviewerVoteText } from "@/platform/prVotes";
import { basename, useProject } from "@/platform/project";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { withoutName } from "@/platform/titles";
import { Button, Spinner, StatusMark } from "@/ui";
import {
  LOAD_TICKET_FACTS_ACTION,
  prReplyDraftKey,
  usePrReplyDrafts,
  useTicketFacts,
  type TicketFacts,
} from "@/workbench/contributions";
import { currentStep, turnStartedMs } from "../agentWidget";
import { emptyDraft } from "../composerModel";
import { Markdown } from "../Markdown";
import { taskDisplayTitle } from "../model";
import { QuestionForm, type QuestionAnswer } from "../session/QuestionForm";
import { loadEntries, sendMessage, stopTask, updateComposer, useAgents } from "../store";
import { pendingRequest, type WorkItem } from "../workItems";
import { type Awaiting, useAwaiting } from "./attention";
import { ResumeActions } from "./ResumeActions";
import { isRemoved, type SessionRow } from "./sessionsModel";
import { closeSessions, useWorkStatus } from "./sessionsState";
import { usePrThreadsOf, usePrVotesOf } from "./prThreads";
import { StageBar } from "./StageBar";
import {
  prLabel,
  sessionStages,
  stageProgress,
  stageTone,
  ticketCardFacts,
  ticketOf,
  ticketUrl,
} from "./workflowModel";
import styles from "./Sessions.module.css";

type Pending = Extract<AgentEntry, { type: "permission" | "question" }>;

/** The open question or permission the session waits on. */
function pendingEntry(entries: readonly AgentEntry[] | undefined): Pending | null {
  if (!entries) return null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if ((e.type === "permission" || e.type === "question") && e.chosen === null) return e;
  }
  return null;
}

const home = (path: string, user: string | null) =>
  user && path.startsWith(user) ? `~${path.slice(user.length)}` : path;

function homeDir(): string | null {
  const m = /^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)/.exec(useProject.getState().project?.root ?? "");
  return m?.[1] ?? null;
}

function mainCheckout(tx: typeof Tx): string {
  const project = useProject.getState().project?.name ?? "";
  return tx`${project} (main checkout)`;
}

const unmergedText = (count: number, target: string, tx: typeof Tx) =>
  count === 1 ? tx`1 commit not yet merged into ${target}` : tx`${count} commits not yet merged into ${target}`;

const uncommittedText = (count: number, tx: typeof Tx) =>
  count === 1 ? tx("1 changed file, not committed yet") : tx`${count} changed files, not committed yet`;

const similarText = (count: number, target: string, tx: typeof Tx) =>
  count === 1
    ? tx`already works on this: 1 commit not on ${target}.`
    : tx`already works on this: ${count} commits not on ${target}.`;

export function lastAgentText(entries: readonly AgentEntry[] | undefined): string | null {
  const last = entries?.findLast((e): e is Extract<AgentEntry, { type: "agent" }> => e.type === "agent" && !!e.text);
  return last?.text.trim() || null;
}

function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m}m ${s % 60}s` : `${s}s`;
}

const dateOf = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The status pill: what state the session is in, and the one thing to know about it. */
export function statusLine(
  row: SessionRow,
  status: AgentWorkStatus | undefined,
  entries: readonly AgentEntry[] | undefined,
  now: number,
  tx: typeof Tx,
  awaits: Awaiting | null = null,
): string {
  const task = row.task;
  if (row.kind === "new") return tx("New session");
  if (row.kind === "suggestion")
    return row.suggestion?.id === "todo" ? tx("Suggested from a TODO") : tx("Suggested from the Problems tool window");
  if (row.external) {
    const ago = relative(row.external.updatedMs || now, now, tx);
    return row.external.inUse ? tx`Open in another app · updated ${ago}` : tx`Not imported · updated ${ago}`;
  }
  if (!task) return "";
  switch (row.kind) {
    case "waiting": {
      const asked = pendingRequest(entries);
      if (!asked && awaits === "commit") return tx("Waiting for you · press Commit in the Commit window");
      if (!asked && awaits === "push") return tx("Waiting for you · press Push in the Push dialog");
      return asked ? tx`Waiting for you · ${asked.text}` : tx("Waiting for you");
    }
    case "running": {
      const started = turnStartedMs(task, entries);
      if (!started) return tx("Running");
      const elapsed = duration(now - started);
      return tx`Running · ${elapsed}`;
    }
    case "failed":
      return task.error
        ? tx`Failed · ${task.error}`
        : task.status === "limited"
          ? tx("Usage limit")
          : tx("Interrupted");
    case "removed": {
      const when = dateOf(status?.removedMs ?? task.updatedMs ?? now);
      const target = status?.target ?? "main";
      // The IDE deletes a branch with its worktree only once it is merged.
      if (status && !status.branchExists)
        return status.removedMs != null
          ? tx`Worktree removed ${when} · merged into ${target}`
          : tx`Worktree removed ${when} · branch deleted`;
      if (status?.commits && !status.unmerged) return tx`Worktree removed ${when} · merged into ${target}`;
      return tx`Worktree removed ${when} · branch kept`;
    }
    default: {
      const ago = relative(task.updatedMs ?? now, now, tx);
      return tx`Ready · finished ${ago}`;
    }
  }
}

function relative(ms: number, now: number, tx: typeof Tx): string {
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return tx("just now");
  if (m < 60) return tx`${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return tx`${h}h ago`;
  return dateOf(ms);
}

const TONE: Record<SessionRow["kind"], string> = {
  waiting: styles.pillOrange!,
  failed: styles.pillRed!,
  running: styles.pillBlue!,
  ready: styles.pillGreen!,
  removed: styles.pillGrey!,
  external: styles.pillGrey!,
  new: styles.pillBlue!,
  suggestion: styles.pillOrange!,
};

/** One second while running, so the elapsed time counts. */
function useNow(live: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  return now;
}

export function SessionDetails({
  row,
  status,
  item,
  provider,
  config,
  runsIn,
  context,
  similar,
  starting,
  onStart,
  onOpen,
  onContinue,
}: {
  row: SessionRow;
  status: AgentWorkStatus | undefined;
  item: WorkItem | null;
  provider: AgentProvider | undefined;
  config: readonly AgentConfigOption[];
  /** The base branch of a new worktree, or null for the local checkout. */
  runsIn: string | null;
  context: string | null;
  similar: SessionRow | null;
  starting: boolean;
  onStart: () => void;
  onOpen: (chatOnly: boolean) => void;
  onContinue: (row: SessionRow) => void;
}) {
  const tx = useTx();
  const task = row.task;
  const entries = useAgents((s) => (task ? s.entries.get(task.id) : undefined));
  useEffect(() => {
    if (!task) return;
    const s = useAgents.getState();
    if (!s.entries.has(task.id) && !s.entryLoads.has(task.id)) void loadEntries(task.id).catch(() => {});
  }, [task]);
  const now = useNow(row.kind === "running");
  const awaits = useAwaiting(task?.id);
  const pending = pendingEntry(entries);
  const last = pendingRequest(entries)?.text ?? lastAgentText(entries);
  const asking = row.kind === "waiting" && !!pending?.questions?.length;
  // The question answered here: Claude carries on in the background.
  const [answered, setAnswered] = useState(false);
  const wasAsking = useRef(asking);
  useEffect(() => {
    if (wasAsking.current && !asking) setAnswered(true);
    wasAsking.current = asking;
  }, [asking]);

  return (
    <div className={styles.detailsBody}>
      <div className={styles.detailsHead}>
        <span className={styles.detailsTitle} title={row.title}>
          {row.title}
        </span>
        <span className={clsx(styles.pill, TONE[row.kind])} title={statusLine(row, status, entries, now, tx, awaits)}>
          {statusLine(row, status, entries, now, tx, awaits)}
        </span>
      </div>
      {task && <TaskStageBar task={task} kind={row.kind} />}
      {row.kind === "new" || row.kind === "suggestion" ? (
        <NewSession
          row={row}
          provider={provider}
          config={config}
          runsIn={runsIn}
          context={context}
          similar={similar}
          starting={starting}
          onStart={onStart}
          onContinue={onContinue}
        />
      ) : row.external ? (
        <External row={row} onOpen={() => onOpen(false)} />
      ) : task && row.kind === "running" ? (
        <Running task={task} status={status} entries={entries} onOpen={() => onOpen(false)} />
      ) : task && asking && pending ? (
        <div className={styles.ask}>
          <QuestionForm
            key={`${pending.type}:${pending.id}`}
            task={task}
            entry={pending}
            questions={pending.questions!}
            drafts={drafts}
            actionsStart={
              <button type="button" className={styles.link} onClick={() => onOpen(false)}>
                {tx("Switch to Session")}
              </button>
            }
          />
        </div>
      ) : (
        <>
          {answered && <div className={styles.sent}>{tx("Answers sent. Claude is continuing in the background.")}</div>}
          {task && <Facts task={task} status={status} item={item} />}
          {task && last ? <LastMessage text={last} cwd={task.cwd} /> : <span className={styles.spacer} />}
          {task && row.kind === "removed" ? (
            <ResumeActions task={task} onRead={() => onOpen(true)} onResumed={() => onOpen(false)} />
          ) : (
            <div className={styles.buttons}>
              <Button size="small" onClick={() => onOpen(true)}>
                {tx("Open Chat Only")}
              </Button>
              {awaits === "commit" ? (
                <>
                  <Button size="small" onClick={() => onOpen(false)}>
                    {tx("Switch to Session")}
                  </Button>
                  <Button
                    size="small"
                    variant="primary"
                    onClick={() => {
                      closeSessions();
                      void executeAction("vcs.commit");
                    }}
                  >
                    {tx("Open Commit")}
                  </Button>
                </>
              ) : (
                <Button size="small" variant="primary" onClick={() => onOpen(false)}>
                  {tx("Switch to Session")}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Answers picked in a question here, kept when another row is selected and back. */
const drafts: { current: Map<string, QuestionAnswer[]> } = { current: new Map() };

function Facts({
  task,
  status,
  item,
}: {
  task: AgentTask;
  status: AgentWorkStatus | undefined;
  item: WorkItem | null;
}) {
  const tx = useTx();
  const flow = useProjectWorkflow((s) => s.workflow !== null);
  const user = homeDir();
  const removed = isRemoved(task, status);
  const worktree = task.isolation === "worktree";
  const issue =
    item && (item.source === "issue" || item.source === "pr" || item.source === "branchKey")
      ? [item.key, withoutName(item.key, item.title), item.state].filter(Boolean).join(" · ")
      : null;
  const branch = worktree
    ? status && !status.branchExists
      ? removed && status.removedMs != null
        ? tx("deleted after merge")
        : tx("deleted")
      : (task.branch ?? "")
    : mainCheckout(tx);
  const was = home(task.cwd, user);
  const folder = removed ? tx`removed (was ${was})` : was;
  const target = status?.target ?? "main";
  const ahead = !worktree
    ? tx("Nothing: it works on your main checkout")
    : !status
      ? "…"
      : status.unmerged > 0
        ? removed
          ? status.unmerged === 1
            ? tx`1 commit on its branch, not yet merged into ${target}`
            : tx`${status.unmerged} commits on its branch, not yet merged into ${target}`
          : unmergedText(status.unmerged, target, tx)
        : status.commits > 0 || (removed && !status.branchExists && status.removedMs != null)
          ? tx`Nothing: all of it is on ${target}`
          : tx("Nothing committed yet");
  const merged = !!status && (status.commits > 0 || (removed && !status.branchExists && status.removedMs != null));
  const aheadTone = !worktree || !status ? "grey" : status.unmerged > 0 ? "orange" : merged ? "green" : "grey";
  const dirty =
    status && status.uncommitted > 0
      ? uncommittedText(status.uncommitted, tx)
      : removed
        ? tx("None were left")
        : tx("None");
  return (
    <>
      <div className={styles.facts}>
        {flow ? (
          <WorkflowFacts task={task} item={item} />
        ) : (
          <>
            <span className={styles.factKey}>{tx("Issue")}</span>
            <span
              className={clsx(styles.factValue, issue ? styles.factLink : styles.factNone)}
              title={issue ?? undefined}
            >
              {issue ?? tx("None")}
            </span>
          </>
        )}
        <span className={styles.factKey}>{tx("Branch")}</span>
        <span className={clsx(styles.factValue, styles.mono)} title={branch}>
          {middle(branch, 40)}
        </span>
        <span className={styles.factKey}>{tx("Folder")}</span>
        <span className={clsx(styles.factValue, styles.mono, styles.factMuted)} title={folder}>
          {middle(folder, 44)}
        </span>
        <span className={styles.factKey}>{tx("To merge")}</span>
        <span className={clsx(styles.aheadPill, styles[`ahead_${aheadTone}`])} title={ahead}>
          {ahead}
        </span>
        <span className={styles.factKey}>{tx("Not committed")}</span>
        <span
          className={clsx(
            styles.factValue,
            status && status.uncommitted > 0 ? styles.toneText_orange : styles.factMuted,
          )}
          title={dirty}
        >
          {dirty}
        </span>
      </div>
    </>
  );
}

/**
 * The ticket and pull request of a session, in a project with a workflow, as the chat in Sessions
 * shows them over the conversation: the stage, the ticket, the pull request and its first open thread.
 */
export function SessionWorkflowFacts({ row, item }: { row: SessionRow; item: WorkItem | null }) {
  const flow = useProjectWorkflow((s) => s.workflow !== null);
  const task = row.task;
  if (!flow || !task?.workflow) return null;
  return (
    <div className={styles.chatFacts}>
      <TaskStageBar task={task} kind={row.kind} />
      <div className={styles.facts}>
        <WorkflowFacts task={task} item={item} />
      </div>
    </div>
  );
}

/** The session's stage among the workflow's, in a project that has one and once the session is at one. */
function TaskStageBar({ task, kind }: { task: AgentTask; kind: SessionRow["kind"] }) {
  const workflow = useProjectWorkflow((s) => s.workflow);
  const open = usePrThreadsOf(task.workflow?.pr ?? null)?.open ?? 0;
  if (!workflow || !task.workflow) return null;
  const stages = sessionStages(workflow, task.workflow.tag ?? null);
  const progress = stageProgress(task.workflow, stages);
  return progress ? <StageBar stages={stages} progress={progress} tone={stageTone(kind, open)} /> : null;
}

/** `ScopeExtensions.cs:492`: the thread's file name and line. */
function threadPlace(path: string | null, line: number | null): string | null {
  if (!path) return null;
  return line ? `${basename(path)}:${line}` : basename(path);
}

/** A link in the facts: opens the page in the browser, or runs `onOpen` instead. */
function FactLink({ url, children, onOpen }: { url: string; children: ReactNode; onOpen?: () => void }) {
  return (
    <button
      type="button"
      className={clsx(styles.link, styles.factLinkButton)}
      title={url}
      onClick={() => (onOpen ? onOpen() : void openExternalUrl(url))}
    >
      {children}
    </button>
  );
}

/** The action of the azure-devops feature that opens a pull request's tab: `{id, thread?, url?}`. */
const OPEN_PR = "azureDevOps.pullRequest.open";

/** Opens an Azure DevOps pull request in its editor tab (on `thread`), else its page in the browser. */
function openPr(pr: PrRef, url: string, thread: number | null = null) {
  closeSessions();
  const id = Number(pr.id);
  const args = { id, thread, url: pr.url || url };
  if (pr.provider !== "azureDevOps" || !Number.isInteger(id)) return void openExternalUrl(url);
  void executeAction(OPEN_PR, args).then((done) => {
    if (!done) void openExternalUrl(url);
  });
}

/**
 * Ticket and Pull request, in a project with a workflow: the ticket the session is grouped under
 * (or its branch names) linked to Jira, the pull request it works on, and its first open thread.
 */
function WorkflowFacts({ task, item }: { task: AgentTask; item: WorkItem | null }) {
  const tx = useTx();
  const baseUrl = useProjectWorkflow((s) => s.workflow?.jira?.baseUrl ?? null);
  const fromItem =
    item && (item.source === "ticket" || item.source === "issue" || item.source === "branchKey") ? item : null;
  const key = ticketOf(task) ?? fromItem?.key ?? null;
  const url = key ? (fromItem?.url ?? ticketUrl(baseUrl, key)) : null;
  // `Story · Jira: Review`: from the session's ticket card, else what the Jira feature read.
  const cardFacts = useAgents(useShallow((s) => ticketCardFacts(s.entries.get(task.id), key)));
  const cachedFacts = useTicketFacts((s) => (key ? s.byKey.get(key) : undefined));
  const facts: TicketFacts | undefined = cardFacts ?? cachedFacts;
  const known = !!facts;
  useEffect(() => {
    // Read from Jira once, only when nothing the IDE has names the type and status.
    if (key && !known) void executeAction(LOAD_TICKET_FACTS_ACTION, { key });
  }, [key, known]);
  const named = !!(facts?.type || facts?.status);
  const about = named ? facts?.type : fromItem && withoutName(fromItem.key, fromItem.title);
  const status = named ? facts?.status : fromItem?.state;
  const pr = task.workflow?.pr ?? null;
  const threads = usePrThreadsOf(pr);
  const votes = usePrVotesOf(pr);
  const first = threads?.first ?? null;
  const drafted = usePrReplyDrafts((s) => !!pr && !!first && s.drafted.has(prReplyDraftKey(pr.id, first.id)));
  return (
    <>
      <span className={styles.factKey}>{tx("Ticket")}</span>
      <span className={clsx(styles.factValue, !key && styles.factNone)} title={key ?? undefined}>
        {key ? (
          url ? (
            <FactLink
              url={url}
              onOpen={() => {
                // The ticket tab, in the editor.
                closeSessions();
                void executeAction("jira.ticket.open", { key, url });
              }}
            >
              {key}
            </FactLink>
          ) : (
            key
          )
        ) : (
          tx("None")
        )}
        {about && <span className={styles.factMuted}> · {about}</span>}
        {status && (
          <span className={styles.factMuted}>
            {" · "}
            <StatusMark
              kind={jiraStage({ name: status, category: named ? facts?.category : null })}
              label={named ? tx`Jira: ${status}` : status}
              size={12}
              className={styles.factStatus}
            />
          </span>
        )}
      </span>
      {pr && (
        <>
          <span className={styles.factKey}>{tx("Pull request")}</span>
          <span className={styles.factValue}>
            {pr.url ? (
              <FactLink url={pr.url} onOpen={() => openPr(pr, pr.url!)}>
                {prLabel(pr)}
              </FactLink>
            ) : (
              prLabel(pr)
            )}
            {votes?.map((v) => (
              <span key={v.name} className={styles.factMuted}>
                {" · "}
                {reviewerVoteText(v.name, v.vote)}
              </span>
            ))}
            {!votes?.length && !!threads?.open && (
              <span className={styles.factMuted}>
                {" · "}
                {threads.open === 1 ? tx("1 thread open") : tx`${threads.open} threads open`}
              </span>
            )}
          </span>
        </>
      )}
      {first && (
        <>
          <span className={styles.factKey}>{tx("Open thread")}</span>
          <span className={clsx(styles.factValue, styles.mono)} title={first.path ?? undefined}>
            <FactLink url={first.url} onOpen={pr ? () => openPr(pr, first.url, first.id) : undefined}>
              {threadPlace(first.path, first.line) ?? tx("Open on Azure DevOps")}
            </FactLink>
            {drafted && <span className={styles.factMuted}> · {tx("reply drafted")}</span>}
          </span>
        </>
      )}
    </>
  );
}

/** What the agent said last, as the chat shows it, scrolling within the free height. */
function LastMessage({ text, cwd }: { text: string; cwd: string }) {
  const tx = useTx();
  return (
    <section className={styles.lastMessage} aria-label={tx("Last message")}>
      <span className={styles.lastCaption}>{tx("Last message")}</span>
      <div className={styles.last} tabIndex={0}>
        <Markdown text={text} cwd={cwd} />
      </div>
    </section>
  );
}

/** `text` with its middle cut out, keeping both ends of a branch or a path readable. */
export function middle(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) * 0.45);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
}

function Running({
  task,
  status,
  entries,
  onOpen,
}: {
  task: AgentTask;
  status: AgentWorkStatus | undefined;
  entries: readonly AgentEntry[] | undefined;
  onOpen: () => void;
}) {
  const tx = useTx();
  const t = useT();
  const limits = useAgents((s) => s.limits.get(task.provider));
  const reply = useAgents((s) => s.composers.get(task.id))?.text ?? emptyDraft().text;
  const [busy, setBusy] = useState(false);
  const agent = providerLabel(task);
  const step = currentStep(entries);
  const nowText = step ? ("title" in step ? step.title : tx(step.status)) : tx("Working…");
  const turnStart = entries ? entries.findLastIndex((e) => e.type === "user") : -1;
  const steps = (entries ?? [])
    .slice(turnStart + 1)
    .filter((e): e is Extract<AgentEntry, { type: "tool" }> => e.type === "tool" && !!e.title.trim())
    .slice(-5);
  const context = task.usage?.size ? Math.round((task.usage.used / task.usage.size) * 100) : null;
  const fiveHour = limits?.find((l) => l.window === "five_hour")?.usedPercent ?? null;
  const usage = [
    context !== null ? tx`Context ${context}%` : null,
    fiveHour !== null ? tx`5h ${Math.round(fiveHour)}%` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const send = (now: boolean) => {
    if (!reply.trim() || busy) return;
    setBusy(true);
    void sendMessage(task.id, now)
      .catch(() => {})
      .finally(() => setBusy(false));
  };
  const dirty = status && status.uncommitted > 0 ? uncommittedText(status.uncommitted, tx) : tx("None");
  return (
    <>
      <div className={styles.now}>
        <Spinner size={12} />
        <span className={styles.ellipsis} title={nowText}>
          {nowText}
        </span>
      </div>
      {steps.length > 0 && (
        <div className={styles.steps}>
          {steps.map((s) => {
            const done = s.status === "completed";
            return (
              <div key={s.id} className={styles.step}>
                <span className={done ? styles.stepDone : styles.stepNow} aria-hidden="true">
                  {done ? "✓" : "●"}
                </span>
                <span className={clsx(styles.ellipsis, !done && styles.stepTextNow)} title={s.title}>
                  {s.title}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <div className={clsx(styles.facts, styles.factsRunning)}>
        <span className={styles.factKey}>{tx("Not committed")}</span>
        <span className={clsx(styles.factValue, status && status.uncommitted > 0 && styles.toneText_orange)}>
          {dirty}
        </span>
        {usage && (
          <>
            <span className={styles.factKey}>{t("agents.usage")}</span>
            <span className={clsx(styles.factValue, styles.factMuted)}>{usage}</span>
          </>
        )}
      </div>
      <label className={styles.reply}>
        <input
          className={styles.replyInput}
          aria-label={tx("Reply to Claude while it works")}
          placeholder={tx`Reply to ${agent} while it works…`}
          value={reply}
          disabled={busy}
          onChange={(e) => updateComposer(task.id, { text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey) return;
            e.preventDefault();
            e.stopPropagation();
            send(e.metaKey || e.ctrlKey);
          }}
        />
        <button type="button" className={styles.queue} disabled={!reply.trim() || busy} onClick={() => send(false)}>
          {tx("Queue")}
        </button>
        <button type="button" className={styles.sendNow} disabled={!reply.trim() || busy} onClick={() => send(true)}>
          {tx("Send now")}
        </button>
      </label>
      <span className={styles.spacer} />
      <div className={styles.buttons}>
        <Button size="small" icon="stop" className={styles.stop} onClick={() => void stopTask(task.id)}>
          {tx("Stop")}
        </Button>
        <Button
          size="small"
          variant="primary"
          title={tx("Opens the session at its live output and keeps following it")}
          onClick={onOpen}
        >
          {tx("Open Session")}
        </Button>
      </div>
    </>
  );
}

/** A session another app recorded: where it ran, and the import (or the fork, while that app has it open). */
function External({ row, onOpen }: { row: SessionRow; onOpen: () => void }) {
  const tx = useTx();
  const ext = row.external!;
  const agent = useAgents((s) => s.providers.find((p) => p.id === ext.provider)?.name) ?? ext.provider;
  const folder = ext.cwd ? home(ext.cwd, homeDir()) : mainCheckout(tx);
  const busy = ext.importing ? (ext.inUse ? tx("Forking…") : tx("Importing…")) : null;
  return (
    <>
      <div className={styles.facts}>
        <span className={styles.factKey}>{tx("Agent")}</span>
        <span className={styles.factValue}>{agent}</span>
        <span className={styles.factKey}>{tx("Folder")}</span>
        <span className={clsx(styles.factValue, styles.mono, styles.factMuted)} title={folder}>
          {middle(folder, 44)}
        </span>
      </div>
      <span className={styles.spacer} />
      {ext.inUse && (
        <span className={styles.factMuted}>
          {tx("Another app has this session open. Fork copies it so both can continue.")}
        </span>
      )}
      <div className={styles.buttons}>
        <Button size="small" variant="primary" disabled={!!busy} onClick={onOpen}>
          {busy ?? (ext.inUse ? tx("Fork and Open") : tx("Import and Open"))}
        </Button>
      </div>
    </>
  );
}

const providerLabel = (task: AgentTask) =>
  useAgents.getState().providers.find((p) => p.id === task.provider)?.name ?? taskDisplayTitle(task);

function NewSession({
  row,
  provider,
  config,
  runsIn,
  context,
  similar,
  starting,
  onStart,
  onContinue,
}: {
  row: SessionRow;
  provider: AgentProvider | undefined;
  config: readonly AgentConfigOption[];
  runsIn: string | null;
  context: string | null;
  similar: SessionRow | null;
  starting: boolean;
  onStart: () => void;
  onContinue: (row: SessionRow) => void;
}) {
  const tx = useTx();
  const similarStatus = useWorkStatus(similar?.task?.id);
  const label = (category: string) => {
    const option = config.find((o) => o.category === category);
    return option?.values.find((v) => v.value === option.current)?.name ?? null;
  };
  const agent = [provider?.name, label("model"), label("thought_level") ?? label("effort")].filter(Boolean).join(" · ");
  const contextText = row.kind === "suggestion" ? (row.suggestion?.source ?? "") : context ? basename(context) : null;
  const runsInText: ReactNode = runsIn ? (
    <>
      {tx("New worktree from")} <span className={styles.mono}>{runsIn}</span>
    </>
  ) : (
    tx("Local checkout")
  );
  return (
    <>
      <div className={styles.facts}>
        <span className={styles.factKey}>{tx("Agent")}</span>
        <span className={styles.factValue}>{agent || tx("Agent")}</span>
        <span className={styles.factKey}>{tx("Runs in")}</span>
        <span className={styles.factValue}>{runsInText}</span>
        {contextText && (
          <>
            <span className={styles.factKey}>{tx("Context")}</span>
            <span className={clsx(styles.factValue, styles.mono)}>{contextText}</span>
          </>
        )}
      </div>
      {similar && (
        <div className={styles.similar}>
          <span>
            <span className={styles.similarName}>{similar.title}</span>{" "}
            <span className={styles.factMuted}>
              {similarText(similarStatus?.unmerged ?? 0, similarStatus?.target ?? "main", tx)}
            </span>
          </span>
          <button type="button" className={styles.link} onClick={() => onContinue(similar)}>
            {tx("Continue There Instead")}
          </button>
        </div>
      )}
      <span className={styles.spacer} />
      <div className={styles.buttons}>
        <Button size="small" variant="primary" disabled={starting} onClick={onStart}>
          {starting ? tx("Starting…") : tx("Start Session")}
          <span className={styles.keyHint}>{formatBinding(hostBinding("Meta+Enter"))}</span>
        </Button>
      </div>
    </>
  );
}

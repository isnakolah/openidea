/**
 * The Jira ticket tab (`jira.ticket`): the issue read like the ticket — key, type, priority,
 * components and labels, the summary, then the description (what and why, acceptance criteria…)
 * beside a side column with the status lane, open questions, out of scope, the pull request,
 * the ticket's sessions and the latest activity.
 *
 * It shows the ticket's Markdown copy in the IDE's data (`jira_ticket_file`), which the comments
 * layer anchors on (@Claude threads) and the agent may edit. Blocks that differ from Jira's copy
 * are marked "edited by Claude", with Show diff and Undo; nothing reaches Jira until "Update in
 * Jira" shows the wiki markup it would send and the user confirms.
 */
import clsx from "clsx";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { AdoReviewer, JiraTicketFile } from "@/bindings";
import { useMarkupHtml } from "@/editor/lsp/markdown";
import { openDiff } from "@/features/vcs/diffInput";
import { executeAction } from "@/platform/actions";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, isTauri } from "@/platform/ipc";
import { jiraStage } from "@/platform/jiraStatus";
import { openExternalUrl } from "@/platform/openUrl";
import { reviewerVoteText } from "@/platform/prVotes";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { withoutName } from "@/platform/titles";
import { Button, IconButton, selectableText, StatusMark } from "@/ui";
import {
  notifications,
  RenderedDocumentLayers,
  RenderedDocumentToolbar,
  setTicketFacts,
  useEditorTabId,
  usePaneShown,
  useTicketSessions,
  type EditorInput,
  type TicketSession,
} from "@/workbench/contributions";
import { isIssueKey, keyed, OPEN_TICKET_ACTION } from "./ticketData";
import {
  blockTexts,
  changedBlocks,
  splitTicket,
  statusLane,
  ticketBody,
  ticketChipLabel,
  ticketKeyOfInput,
} from "./ticketModel";
import { setTicketSummary } from "./ticketTitle";
import { activityText, useTicketActivity } from "./activity";
import { registerOpenTicket } from "./openTickets";
import { UpdateInJiraDialog, type JiraUpdatePreview } from "./UpdateInJiraDialog";
import styles from "./TicketTab.module.css";

/** How often an open tab looks for edits to its file (the agent's, or a text editor's). */
const POLL_MS = 1500;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const BROWSE_KEY = /\/browse\/([A-Z][A-Z0-9_]+-\d+)\/?$/;

/** A link in the rendered text: Jira keys open their ticket tab, other web links the browser. */
function onTextClick(e: MouseEvent<HTMLElement>) {
  const a = (e.target as HTMLElement).closest("a");
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute("href") ?? "";
  const key = BROWSE_KEY.exec(href)?.[1];
  if (key && isIssueKey(key)) void executeAction(OPEN_TICKET_ACTION, { key, url: href });
  else if (/^https?:/i.test(href)) void openExternalUrl(href);
}

function Html({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={clsx(styles.markdown, className)}
      data-ticket-text=""
      onClick={onTextClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function useTicketFile(key: string | null) {
  const [file, setFile] = useState<JiraTicketFile | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** The file's earlier texts, for Undo: one per change seen. */
  const history = useRef<string[]>([]);
  const textRef = useRef<string | null>(null);
  const show = useCallback((next: string) => {
    textRef.current = next;
    setText(next);
  }, []);

  const load = useCallback(async () => {
    if (!key || !isTauri()) return;
    setLoading(true);
    try {
      const f = await call(commands.jiraTicketFile(null, key));
      setFile(f);
      show(f.text);
      setError(null);
      setTicketSummary(key, f.issue.summary);
      setTicketFacts(key, {
        type: f.issue.type,
        status: f.issue.status?.name ?? null,
        category: f.issue.status?.category,
      });
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [key, show]);

  useEffect(() => {
    history.current = [];
    // After the effect: loading shows as a state change of its own.
    void Promise.resolve().then(load);
  }, [load]);

  /** Sees edits to the file made elsewhere (the agent's) while the tab is shown. */
  const watch = useCallback(async () => {
    if (!file) return;
    const now = await call(commands.fsReadText(file.path)).catch(() => null);
    const before = textRef.current;
    if (now === null || now === before) return;
    if (before !== null) history.current.push(before);
    show(now);
  }, [file, show]);

  const write = useCallback(
    async (next: string, base: string | null = null) => {
      if (!key) return;
      await call(commands.jiraTicketWrite(key, next, base));
      show(next);
      if (base !== null) setFile((f) => (f ? { ...f, base, text: next, jiraChanged: false } : f));
    },
    [key, show],
  );

  const popHistory = useCallback(() => history.current.pop(), []);
  const clearHistory = useCallback(() => {
    history.current = [];
  }, []);

  return { file, text, error, loading, load, watch, write, popHistory, clearHistory };
}

/** The pull request of the ticket: a session's, else the one open for a session's branch. */
function usePullRequest(sessions: readonly TicketSession[]) {
  const azure = useProjectWorkflow((s) => !!s.workflow?.azureDevops);
  const known = sessions.find((s) => s.pr)?.pr ?? null;
  const branch = sessions.find((s) => s.branch)?.branch ?? null;
  const [fetched, setFound] = useState<{
    branch: string;
    id: string;
    url: string;
    reviewers: AdoReviewer[];
  } | null>(null);
  const found = fetched && fetched.branch === branch ? fetched : null;
  useEffect(() => {
    if (!azure || !branch || !isTauri()) return;
    let live = true;
    call(commands.adoPrForBranch(null, branch))
      .then((pr) => live && pr && setFound({ branch, id: String(pr.id), url: pr.webUrl, reviewers: pr.reviewers }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [azure, branch]);
  if (found && (!known || known.id === found.id)) return found;
  return known ? { ...known, reviewers: [] as AdoReviewer[] } : null;
}

/** The Azure DevOps feature's action that opens a pull request's tab (on `thread`): `{id, thread?, url?}`. */
const OPEN_PR_ACTION = "azureDevOps.pullRequest.open";

/** Opens the pull request's tab (on `thread`), else its page in the browser. */
function openPr(id: string, url: string, thread: number | null = null) {
  const n = Number(id);
  if (!Number.isInteger(n)) return void openExternalUrl(url);
  void executeAction(OPEN_PR_ACTION, { id: n, thread, url }).then((done) => {
    if (!done) void openExternalUrl(url);
  });
}

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** `1 thread open · ScopeExtensions.cs:492` under the pull request's link; the place opens the thread. */
export function OpenThreads({ session, prId }: { session: TicketSession | undefined; prId: string }) {
  const t = useTx();
  const open = session?.openThreads ?? 0;
  if (!open) return null;
  const first = session?.openThread ?? null;
  const place = first?.path ? (first.line ? `${fileName(first.path)}:${first.line}` : fileName(first.path)) : null;
  return (
    <div className={styles.muted}>
      {open === 1 ? t("1 thread open") : t`${open} threads open`}
      {first && place && (
        <>
          {" · "}
          <a
            className={clsx(styles.link, styles.mono)}
            href={first.url}
            title={first.path ?? undefined}
            onClick={(e) => {
              e.preventDefault();
              openPr(prId, first.url, first.id);
            }}
          >
            {place}
          </a>
        </>
      )}
    </div>
  );
}

function SideSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.side} aria-label={title}>
      <h2 className={styles.sideTitle}>{title}</h2>
      {children}
    </section>
  );
}

export function TicketTab({ input }: { input: EditorInput }) {
  const t = useTx();
  const key = ticketKeyOfInput(input);
  const tabId = useEditorTabId() ?? input.key;
  const shown = usePaneShown();
  const transitions = useProjectWorkflow((s) => s.workflow?.jira?.transitions ?? null);
  const sessions = useTicketSessions((s) => (key ? s.byTicket.get(key) : undefined)) ?? NO_SESSIONS;
  const pr = usePullRequest(sessions);
  const { file, text, error, loading, load, watch, write, popHistory, clearHistory } = useTicketFile(key);
  // Read again with the issue (Reload from Jira, Update in Jira).
  const activity = useTicketActivity(key, file?.issue.updated ?? null);
  const root = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<JiraUpdatePreview | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!shown || !file) return;
    const id = window.setInterval(() => void watch(), POLL_MS);
    return () => window.clearInterval(id);
  }, [shown, file, watch]);

  // The agent message typed last gets the ticket as a reference while the tab is open.
  const attached = useRef<string | null>(null);
  useEffect(() => {
    if (!file || !key || attached.current === file.path) return;
    attached.current = file.path;
    void executeAction("agents.attachReference", { path: file.path, label: ticketChipLabel(key) });
  }, [file, key]);

  const parts = useMemo(() => splitTicket(text ?? ""), [text]);
  const mainHtml = useMarkupHtml({ kind: "markdown", value: parts.main });
  const questionsHtml = useMarkupHtml({ kind: "markdown", value: parts.questions ?? "" });
  const outOfScopeHtml = useMarkupHtml({ kind: "markdown", value: parts.outOfScope ?? "" });
  const baseHtml = useMarkupHtml({ kind: "markdown", value: file?.base ?? "" });
  const dirty = !!file && text !== null && text !== file.base;

  // "Edited by Claude" on each block that isn't in Jira's copy: found from the rendered HTML,
  // then marked on the page's blocks in the same order.
  const changed = useMemo(() => {
    if (!dirty) return new Set<number>();
    const texts = (html: string) => {
      const template = document.createElement("template");
      template.innerHTML = html;
      return blockTexts(template.content).map((b) => b.text);
    };
    const current = [parts.title ?? "", ...[mainHtml, questionsHtml, outOfScopeHtml].flatMap(texts)];
    return new Set(changedBlocks(texts(baseHtml), current));
  }, [dirty, baseHtml, mainHtml, questionsHtml, outOfScopeHtml, parts.title]);
  const edited = changed.size;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    for (const old of el.querySelectorAll("[data-edited]")) old.removeAttribute("data-edited");
    const blocks = [...el.querySelectorAll("[data-ticket-title], [data-ticket-text]")].flatMap((c) =>
      c.matches("[data-ticket-title]") ? [c] : blockTexts(c).map((b) => b.el),
    );
    blocks.forEach((b, i) => {
      if (changed.has(i)) b.setAttribute("data-edited", "");
    });
  }, [changed]);

  const showDiff = useCallback(() => {
    if (!file || !key) return;
    void openDiff(
      {
        path: file.path,
        left: { type: "text", text: file.base, label: tx("In Jira") },
        right: { type: "worktree" },
        title: tx`${key} · edits not in Jira yet`,
      },
      { preview: false },
    );
  }, [file, key]);

  const undo = useCallback(async () => {
    if (!file) return;
    const previous = popHistory() ?? file.base;
    try {
      await write(previous);
    } catch (e) {
      notifications().notify({ level: "error", title: tx("Couldn't undo the edit"), body: message(e) });
    }
  }, [file, popHistory, write]);

  // Told how the update the dialog asks about ended.
  const updateDone = useRef<((updated: boolean) => void) | null>(null);
  const endUpdate = useCallback((updated: boolean) => {
    setPreview(null);
    updateDone.current?.(updated);
    updateDone.current = null;
  }, []);
  useEffect(() => () => updateDone.current?.(false), []);

  const prepareUpdate = useCallback(async () => {
    if (!file || text === null || !key) return endUpdate(false);
    const now = ticketBody(text);
    const before = ticketBody(file.base);
    try {
      const descriptionChanged = now.body !== before.body;
      const converted = descriptionChanged ? await call(commands.jiraConvert(now.body, "wiki")) : null;
      const title = now.title?.trim();
      setPreview({
        key,
        summary: title && title !== file.issue.summary ? { before: file.issue.summary, after: title } : null,
        description: converted ? { before: file.issue.descriptionWiki ?? "", after: converted.text } : null,
        lossy: converted?.lossy ?? [],
        lostFromJira: converted ? file.issue.descriptionLossy : [],
      });
    } catch (e) {
      notifications().notify({ level: "error", title: tx`Couldn't prepare ${key} for Jira`, body: message(e) });
      endUpdate(false);
    }
  }, [file, text, key, endUpdate]);

  const update = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        updateDone.current?.(false);
        updateDone.current = resolve;
        void prepareUpdate();
      }),
    [prepareUpdate],
  );

  // The `ticketEdit` card's buttons run the tab's own.
  useEffect(() => {
    if (!key || !file) return;
    return registerOpenTicket(key, { showDiff, undo, update });
  }, [key, file, showDiff, undo, update]);

  const sendUpdate = useCallback(async () => {
    if (!preview || !key || text === null) return;
    setSending(true);
    try {
      await call(
        commands.jiraUpdateFields(null, key, {
          ...(preview.summary ? { summary: preview.summary.after } : {}),
          ...(preview.description ? { description: preview.description.after } : {}),
        }),
      );
      await write(text, text);
      clearHistory();
      endUpdate(true);
      notifications().notify({ level: "info", title: tx`Updated ${key} in Jira` });
      void load();
    } catch (e) {
      notifications().notify({ level: "error", title: tx`Couldn't update ${key} in Jira`, body: message(e) });
    } finally {
      setSending(false);
    }
  }, [preview, key, text, write, clearHistory, load, endUpdate]);

  if (!key) return <div className={styles.empty}>{t("Not a Jira issue key")}</div>;
  if (!file)
    return (
      <div className={styles.empty} role="status">
        {error ? (
          <>
            <span>{t`Couldn't read ${key} from Jira`}</span>
            <span className={styles.muted}>{error}</span>
            <Button size="small" onClick={() => void load()}>
              {t("Try Again")}
            </Button>
          </>
        ) : (
          t`Reading ${key} from Jira…`
        )}
      </div>
    );

  const issue = file.issue;
  const lane = statusLane(issue.status?.name ?? null, transitions);
  const facts = [...issue.components, ...issue.labels];
  const hasCriteriaHeading = /^#{1,6}\s+acceptance criteria\b/im.test(parts.main);
  const questions = parts.questions === null ? issue.questions : [];
  const timeline = `${issue.url}?page=com.atlassian.jira.plugin.system.issuetabpanels:all-tabpanel`;
  const date = (iso: string | null) =>
    iso && !Number.isNaN(Date.parse(iso)) ? formatPrettyDay(Date.parse(iso)) : null;

  return (
    <div className={styles.pane}>
      <div
        ref={root}
        className={clsx(styles.page, selectableText)}
        role="document"
        aria-label={t`${key} ticket`}
        tabIndex={-1}
        style={{ ["--edited-label" as string]: JSON.stringify(t("edited by Claude")) }}
      >
        <header className={styles.header}>
          <div className={styles.facts}>
            <a
              className={clsx(styles.link, styles.key)}
              href={issue.url}
              onClick={(e) => {
                e.preventDefault();
                void openExternalUrl(issue.url);
              }}
            >
              {issue.key}
            </a>
            {issue.type && <span className={styles.pill}>{issue.type}</span>}
            {issue.priority && <span className={styles.pill}>{issue.priority}</span>}
            {facts.map((f) => (
              <span key={f} className={styles.pill}>
                {f}
              </span>
            ))}
            <span className={styles.spacer} />
            <RenderedDocumentToolbar path={file.path} tabId={tabId} />
            <IconButton
              icon="refresh"
              size="small"
              title={t("Reload from Jira")}
              aria-label={t("Reload from Jira")}
              disabled={loading}
              onClick={() => void load()}
            />
            <button type="button" className={styles.link} onClick={() => void openExternalUrl(issue.url)}>
              {t("Open in Jira")}
            </button>
          </div>
          <h1 className={styles.title} data-ticket-title="">
            {withoutName(issue.key, parts.title ?? issue.summary) || issue.key}
          </h1>
          {file.offline && (
            <div className={styles.notice} role="status">
              {t`Jira couldn't be reached; this is the copy read last. ${file.offline}`}
            </div>
          )}
          {dirty && (
            <div className={styles.banner} role="status">
              <span>
                {edited === 1
                  ? t("Claude edited 1 block here")
                  : edited > 1
                    ? t`Claude edited ${edited} blocks here`
                    : t("Edited here")}
              </span>
              <span aria-hidden="true">·</span>
              <button type="button" className={styles.link} onClick={showDiff}>
                {t("Show diff")}
              </button>
              <span aria-hidden="true">·</span>
              <button type="button" className={styles.link} onClick={() => void undo()}>
                {t("Undo")}
              </button>
              <span aria-hidden="true">·</span>
              <span className={styles.muted}>{t("not in Jira yet")}</span>
              {file.jiraChanged && (
                <span className={styles.warning}>{t("Jira changed this ticket since; updating replaces it")}</span>
              )}
              <span className={styles.spacer} />
              <Button size="small" variant="primary" onClick={() => void prepareUpdate()}>
                {t("Update in Jira")}
              </Button>
            </div>
          )}
        </header>
        <div className={styles.columns} data-preview-blocks="">
          <article className={styles.main}>
            <Html html={mainHtml} />
            {!hasCriteriaHeading && issue.acceptance.length > 0 && (
              <section className={styles.fieldCriteria}>
                <h2>{t("Acceptance criteria")}</h2>
                <ol>
                  {keyed(issue.acceptance).map((a) => (
                    <li key={a.key}>{a.value}</li>
                  ))}
                </ol>
              </section>
            )}
          </article>
          <aside className={styles.aside}>
            <SideSection title={t("Status")}>
              <ol className={styles.lane}>
                {lane.map((s) => (
                  <li
                    key={s.name}
                    className={clsx(styles.laneStep, s.current && styles.laneCurrent)}
                    aria-current={s.current ? "step" : undefined}
                  >
                    <StatusMark
                      kind={jiraStage(s.current && issue.status ? issue.status : { name: s.name })}
                      label={s.name}
                      tip={t`${s.name} in Jira`}
                      look={s.current ? undefined : "past"}
                    />
                  </li>
                ))}
              </ol>
            </SideSection>
            {(parts.questions || questions.length > 0) && (
              <SideSection title={t("Open questions")}>
                {parts.questions ? (
                  <Html html={questionsHtml} />
                ) : (
                  <ul className={styles.plainList}>
                    {keyed(questions).map((q) => (
                      <li key={q.key}>{q.value}</li>
                    ))}
                  </ul>
                )}
              </SideSection>
            )}
            {parts.outOfScope && (
              <SideSection title={t("Out of scope")}>
                <Html html={outOfScopeHtml} />
              </SideSection>
            )}
            {pr && (
              <SideSection title={t("Pull request")}>
                <a
                  className={styles.link}
                  href={pr.url}
                  onClick={(e) => {
                    e.preventDefault();
                    openPr(pr.id, pr.url);
                  }}
                >
                  {`PR ${pr.id}`}
                </a>
                {pr.reviewers.length > 0 && (
                  <ul className={styles.plainList}>
                    {pr.reviewers.map((r) => (
                      <li key={r.identity.id || r.identity.displayName}>
                        {reviewerVoteText(r.identity.displayName, r.vote)}
                      </li>
                    ))}
                  </ul>
                )}
                <OpenThreads session={sessions.find((s) => s.pr?.id === pr.id)} prId={pr.id} />
              </SideSection>
            )}
            {sessions.length > 0 && (
              <SideSection title={t("Sessions")}>
                <ul className={styles.plainList}>
                  {sessions.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        className={styles.sessionLink}
                        onClick={() => void executeAction("agents.switchToSession", s.id)}
                      >
                        {s.tag && <span className={styles.pill}>{t(TAG_LABEL[s.tag] ?? s.tag)}</span>}
                        <span className={styles.sessionTitle}>{withoutName(issue.key, s.title) || s.title}</span>
                        {s.progress && <span className={styles.muted}>{s.progress}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </SideSection>
            )}
            <SideSection title={t("Latest")}>
              <ul className={styles.plainList}>
                {activity?.length
                  ? activity.map((e) => (
                      <li key={`${e.kind}:${e.at}:${e.url}`}>
                        {date(e.at) && <span className={styles.muted}>{date(e.at)} · </span>}
                        <a
                          className={styles.link}
                          href={e.url}
                          onClick={(ev) => {
                            ev.preventDefault();
                            void openExternalUrl(e.url);
                          }}
                        >
                          {activityText(e)}
                        </a>
                      </li>
                    ))
                  : [
                      date(issue.updated) && <li key="updated">{t`${date(issue.updated)} · updated`}</li>,
                      date(issue.created) && <li key="created">{t`${date(issue.created)} · created`}</li>,
                    ]}
              </ul>
              <a
                className={styles.link}
                href={timeline}
                onClick={(e) => {
                  e.preventDefault();
                  void openExternalUrl(timeline);
                }}
              >
                {t("Full timeline")}
              </a>
            </SideSection>
          </aside>
        </div>
      </div>
      <RenderedDocumentLayers root={root} path={file.path} tabId={tabId} />
      {preview && (
        <UpdateInJiraDialog
          preview={preview}
          sending={sending}
          onSend={() => void sendUpdate()}
          onClose={() => !sending && endUpdate(false)}
        />
      )}
    </div>
  );
}

const NO_SESSIONS: readonly TicketSession[] = [];

const TAG_LABEL: Record<string, string> = { task: "Task", review: "Review", research: "Research" };

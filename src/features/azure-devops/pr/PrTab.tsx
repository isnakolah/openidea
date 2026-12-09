/**
 * The pull request tab (`azureDevOps.pr`): any Azure DevOps pull request of the project's
 * repository, whatever branch is checked out. Header: the title (Jira keys linked), state, source
 * → target, Open in Browser, Check Out, Refresh. Tabs: Overview (description, reviewers and votes,
 * checks, work items), Threads (each thread with the code around it from the latest push, its
 * comments and a reply box; a general comment at the end) and Files (the changed files; a click
 * opens the file's diff at the latest push). Every write runs from a button the user pressed.
 */
import { Channel } from "@tauri-apps/api/core";
import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { AdoPrChange, AdoThread } from "@/platform/ipc";
import { previewColors } from "@/editor/lineTokens";
import { useVcs } from "@/features/vcs/store";
import { executeAction } from "@/platform/actions";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, nextRequestId } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  SourcePreview,
  Spinner,
  Tabs,
  T,
  showContextMenu,
  type MenuItem,
} from "@/ui";
import { notifications, type EditorInput } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { headOf } from "../data/branchPr";
import { connectedRoot, useAdoConnection } from "../data/connection";
import {
  baseCommitOf,
  findThread,
  loadPullRequest,
  postComment,
  prFileText,
  sourceCommitOf,
  usePullRequests,
  votePullRequest,
  type PrEntry,
} from "../data/pullRequest";
import { checkStateText, checkTone, shortSha, sortedPolicies, sortedReviewers, voteText } from "../cards/model";
import { CommentBody, ThreadBox } from "../review/ThreadInlay";
import {
  anchorLine,
  branchName,
  changeLetter,
  fileName,
  groupByFile,
  isOpenThread,
  openThreadCounts,
  prFileOf,
  prFileUri,
  splitIssueKeys,
  visibleThreads,
  prIdOfInput,
  type PrTabId,
  type ThreadFilter,
} from "./model";
import { openPrFileDiff, openPrLocation, usePrFocus, type PrFocusRequest } from "./open";
import { setPrTitle } from "./title";
import styles from "./PrTab.module.css";

const DEFAULT_JIRA = "https://jira.example.com";

const day = (iso: string | null | undefined) => {
  const ms = Date.parse(iso ?? "");
  return Number.isNaN(ms) ? "" : formatPrettyDay(ms);
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The code around a thread, read from the pull request's push (`SourcePreview` loads by key). */
async function loadSnippet(key: string): Promise<string> {
  const t = prFileOf(key);
  if (!t) return "";
  return (await prFileText(t.pr, t.path, t.commit)) ?? "";
}

function Title({ text }: { text: string }) {
  const base = useProjectWorkflow((s) => s.workflow?.jira?.baseUrl) || DEFAULT_JIRA;
  return (
    <>
      {splitIssueKeys(text).map((part, i) => {
        if (typeof part === "string") return part;
        const url = `${base.replace(/\/+$/, "")}/browse/${encodeURIComponent(part.key)}`;
        return (
          <a
            // oxlint-disable-next-line react/no-array-index-key -- keys can repeat; position is the identity
            key={i}
            className={styles.link}
            href={url}
            data-tooltip={url}
            onClick={(e) => {
              e.preventDefault();
              void executeAction("jira.ticket.open", { key: part.key, url });
            }}
          >
            {part.key}
          </a>
        );
      })}
    </>
  );
}

function stateText(e: PrEntry): string | null {
  const pr = e.details?.pr;
  if (!pr) return null;
  if (pr.isDraft) return tx("Draft");
  switch (pr.status) {
    case "active":
      return tx("Active");
    case "completed":
      return tx("Completed");
    case "abandoned":
      return tx("Abandoned");
    default:
      return null;
  }
}

async function checkOut(id: number, name: string) {
  const root = connectedRoot();
  if (!root) return;
  const ok = await confirm({
    title: tx("Check Out Pull Request"),
    message: tx`Fetch ${name} and switch the working tree to it?`,
    ok: tx("Check Out"),
  });
  if (!ok) return;
  try {
    await call(commands.adoPrCheckout(root, nextRequestId(), id, new Channel<string>()));
    notifications().notify({ level: "info", title: tx`Checked out ${name}` });
  } catch (e) {
    notifications().notify({ level: "error", title: tx`Couldn't check out ${name}`, body: message(e) });
  }
}

/** The votes the Vote menu offers, in Azure DevOps' order. */
const VOTE_CHOICES = [10, 5, -5, -10, 0] as const;

const voteChoiceText = (v: number) => (v === 0 ? "Reset Vote" : voteText(v));

/** Vote ▾: the user's vote on the pull request, cast from the menu. */
function VoteButton({ id, entry }: { id: number; entry: PrEntry }) {
  const t = useTx();
  const me = useAdoConnection((s) => (s.availability?.kind === "ready" ? s.availability.connection.me.id : null));
  const mine = entry.details?.pr.reviewers.find((r) => r.identity.id === me)?.vote ?? 0;
  const [busy, setBusy] = useState(false);
  const cast = async (vote: number) => {
    setBusy(true);
    try {
      await votePullRequest(id, vote);
    } catch (e) {
      notifications().notify({ level: "error", title: tx`Couldn't vote on PR ${id}`, body: message(e) });
    } finally {
      setBusy(false);
    }
  };
  const open = (target: HTMLElement) => {
    const r = target.getBoundingClientRect();
    const items: MenuItem[] = VOTE_CHOICES.map((v) => ({
      id: `vote${v}`,
      label: voteChoiceText(v),
      checked: v !== 0 && v === mine,
      disabled: v === 0 && mine === 0,
      run: () => void cast(v),
    }));
    showContextMenu({ clientX: r.left, clientY: r.bottom + 2 }, items, { owner: target });
  };
  return (
    <Button
      size="small"
      disabled={busy || entry.details?.pr.status !== "active"}
      aria-haspopup="menu"
      onClick={(e) => open(e.currentTarget)}
    >
      {mine ? t(voteText(mine)) : t("Vote")}
      <Icon name="chevron-down" size={12} />
    </Button>
  );
}

function Header({ id, entry }: { id: number; entry: PrEntry }) {
  const t = useTx();
  const pr = entry.details?.pr;
  const source = pr ? branchName(pr.sourceBranch) : "";
  const onBranch = useVcs((s) => !!source && headOf(s, connectedRoot()) === source);
  const state = stateText(entry);
  return (
    <header className={styles.header}>
      <div className={styles.facts}>
        {pr ? (
          <a
            className={clsx(styles.key, styles.link)}
            href={pr.webUrl}
            data-tooltip={pr.webUrl}
            onClick={(e) => {
              e.preventDefault();
              void openExternalUrl(pr.webUrl);
            }}
          >
            !{id}
          </a>
        ) : (
          <span className={styles.key}>!{id}</span>
        )}
        {state && <span className={styles.pill}>{state}</span>}
        {pr?.mergeStatus === "conflicts" && <span className={clsx(styles.pill, styles.bad)}>{t("Conflicts")}</span>}
        {pr && (
          <span className={styles.muted}>
            {pr.author.displayName} · {day(pr.createdAt)}
          </span>
        )}
      </div>
      <h1 className={styles.title}>{pr ? <Title text={pr.title} /> : tx`PR ${id}`}</h1>
      <div className={styles.facts}>
        {pr && (
          <span className={styles.branches} data-tooltip={`${source} → ${branchName(pr.targetBranch)}`}>
            {source} → {branchName(pr.targetBranch)}
          </span>
        )}
        <span className={styles.spacer} />
        {pr && <VoteButton id={id} entry={entry} />}
        {pr && (
          <Button size="small" onClick={() => void openExternalUrl(pr.webUrl)}>
            {t("Open in Browser")}
          </Button>
        )}
        {pr && (
          <Button size="small" disabled={onBranch || pr.status !== "active"} onClick={() => void checkOut(id, source)}>
            {onBranch ? t("Checked Out") : t("Check Out")}
          </Button>
        )}
        <IconButton
          icon="refresh"
          size="small"
          title={tx("Refresh Pull Request")}
          disabled={entry.loading}
          onClick={() => void loadPullRequest(id, true)}
        />
      </div>
    </header>
  );
}

function Overview({ entry }: { entry: PrEntry }) {
  const t = useTx();
  const pr = entry.details;
  const latest = entry.iterations?.at(-1);
  return (
    <div className={styles.columns}>
      <section className={styles.main} aria-label={tx("Description")}>
        {pr?.description.trim() ? (
          <CommentBody text={pr.description} />
        ) : (
          <p className={styles.muted}>{t("No description")}</p>
        )}
      </section>
      <aside className={styles.side}>
        <h2 className={styles.sectionHead}>{t("Reviewers")}</h2>
        <ul className={styles.rows}>
          {sortedReviewers(pr?.pr.reviewers ?? []).map((r) => (
            <li key={r.identity.id} className={styles.row}>
              <span
                className={clsx(styles.dot, r.vote > 0 ? styles.good : r.vote < 0 ? styles.bad : undefined)}
                aria-hidden="true"
              />
              <span>
                <span className={styles.strong}>{r.identity.displayName}</span>
                {": "}
                {t(voteText(r.vote))}
                {r.isRequired && <span className={styles.muted}>{` · ${t("required")}`}</span>}
              </span>
            </li>
          ))}
          {!pr?.pr.reviewers.some((r) => !r.isContainer) && <li className={styles.muted}>{t("No reviewers")}</li>}
        </ul>
        {entry.checks && (
          <>
            <h2 className={styles.sectionHead}>{t("Checks")}</h2>
            <ul className={styles.rows}>
              {sortedPolicies(entry.checks.policies).map((p) => {
                const tone = p.expired ? "pending" : checkTone(p.state);
                return (
                  <li key={p.id} className={styles.row}>
                    <span className={clsx(styles.dot, styles[tone])} aria-hidden="true" />
                    <span>
                      <span className={styles.strong}>{p.name}</span>
                      {`: ${t(checkStateText(p.state, p.expired))}`}
                      {!p.blocking && <span className={styles.muted}>{` · ${t("optional")}`}</span>}
                    </span>
                  </li>
                );
              })}
              {entry.checks.statuses.map((s) => (
                <li key={`s${s.id}`} className={styles.row}>
                  <span className={clsx(styles.dot, styles[checkTone(s.state)])} aria-hidden="true" />
                  <span>
                    <span className={styles.strong}>{s.name}</span>
                    {`: ${s.description || t(checkStateText(s.state))}`}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {(entry.workItems?.length ?? 0) > 0 && (
          <>
            <h2 className={styles.sectionHead}>{t("Work items")}</h2>
            <ul className={styles.rows}>
              {entry.workItems!.map((w) => (
                <li key={w.id} className={styles.row}>
                  <a
                    className={styles.link}
                    href={w.webUrl}
                    data-tooltip={w.webUrl}
                    onClick={(e) => {
                      e.preventDefault();
                      void openExternalUrl(w.webUrl);
                    }}
                  >
                    {w.kind ? `${w.kind} ${w.id}` : `#${w.id}`}
                  </a>
                  <span>
                    {w.title}
                    {w.state && <span className={styles.muted}>{` · ${w.state}`}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {latest && (
          <>
            <h2 className={styles.sectionHead}>{t("Latest push")}</h2>
            <p className={styles.text}>
              <span className={styles.mono}>{shortSha(latest.sourceCommit)}</span>
              {` · ${latest.author.displayName} · ${day(latest.createdAt)}`}
            </p>
          </>
        )}
      </aside>
    </div>
  );
}

function ThreadItem({ id, entry, thread }: { id: number; entry: PrEntry; thread: AdoThread }) {
  const t = useTx();
  const a = thread.anchor;
  const line = anchorLine(thread);
  const onRight = !!a?.right;
  const commit = onRight ? sourceCommitOf(entry) : baseCommitOf(entry);
  const key = a && commit ? prFileUri({ repo: entry.root, pr: id, commit, path: a.path }) : null;
  const location = a ? (
    <button
      type="button"
      className={clsx(styles.link, styles.mono)}
      data-tooltip={`${a.path}:${(line ?? 0) + 1}`}
      aria-label={tx`Open ${a.path} at line ${(line ?? 0) + 1}`}
      onClick={() =>
        onRight
          ? void openPrLocation(id, a.path, line, thread.id)
          : void openPrFileDiff(id, a.path, { line: line ?? 0, side: "left" })
      }
    >
      {`${fileName(a.path)}:${(line ?? 0) + 1}`}
    </button>
  ) : (
    <span className={styles.muted}>{t("General comment")}</span>
  );
  return (
    <li className={styles.thread} data-pr-thread={thread.id}>
      {key && line !== null && (
        <SourcePreview className={styles.snippet} path={key} line={line} load={loadSnippet} colorize={previewColors} />
      )}
      <ThreadBox prId={id} thread={thread} location={location} className={styles.threadBox} />
    </li>
  );
}

function Composer({ id }: { id: number }) {
  const t = useTx();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const post = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await postComment(id, text);
      setText("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.composer}>
      <label htmlFor={fieldId} className={styles.sectionHead}>
        {t("Add a comment")}
      </label>
      <textarea
        id={fieldId}
        className={styles.textarea}
        value={text}
        rows={3}
        spellCheck
        placeholder={tx("A comment on the whole pull request")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void post();
          }
        }}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttonsRow}>
        <span className={styles.spacer} />
        <Button size="small" variant="primary" disabled={!text.trim() || busy} onClick={() => void post()}>
          {t(busy ? "Posting…" : "Comment")}
        </Button>
      </div>
    </div>
  );
}

function Threads({
  id,
  entry,
  filter,
  setFilter,
}: {
  id: number;
  entry: PrEntry;
  filter: ThreadFilter;
  setFilter: (f: ThreadFilter) => void;
}) {
  const t = useTx();
  const threads = useMemo(() => visibleThreads(entry.threads, filter), [entry.threads, filter]);
  const groups = useMemo(() => groupByFile(threads), [threads]);
  return (
    <div className={styles.threads}>
      <div className={styles.filter} role="radiogroup" aria-label={tx("Show threads")}>
        {(["active", "all"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={filter === f}
            className={clsx(styles.filterButton, filter === f && styles.filterOn)}
            onClick={() => setFilter(f)}
          >
            {f === "active" ? t("Active") : t("All")}
          </button>
        ))}
      </div>
      {threads.length === 0 ? (
        <p className={styles.muted}>{filter === "active" ? t("No open threads") : t("No threads")}</p>
      ) : (
        groups.map((g) => (
          <section key={g.path ?? ""} className={styles.group} aria-label={g.path ?? tx("General comments")}>
            <h2 className={clsx(styles.sectionHead, g.path && styles.mono)} data-tooltip={g.path ?? undefined}>
              {g.path ?? t("General comments")}
              <span className={styles.groupCount}>{g.threads.length}</span>
            </h2>
            <ul className={styles.threadList}>
              {g.threads.map((th) => (
                <ThreadItem key={th.id} id={id} entry={entry} thread={th} />
              ))}
            </ul>
          </section>
        ))
      )}
      <Composer id={id} />
    </div>
  );
}

function Files({ id, entry }: { id: number; entry: PrEntry }) {
  const t = useTx();
  const counts = useMemo(() => openThreadCounts(entry.threads), [entry.threads]);
  /** The first open thread's line in a file, so the file opens there. */
  const firstLine = (path: string) => {
    const lines = visibleThreads(entry.threads, "active")
      .filter((th) => th.anchor?.path === path && th.anchor.right)
      .map((th) => anchorLine(th) ?? 0);
    return lines.length ? Math.min(...lines) : null;
  };
  const files = useMemo(() => [...(entry.changes ?? [])].sort((a, b) => a.path.localeCompare(b.path)), [entry.changes]);
  if (!files.length) return <p className={styles.muted}>{t("No changed files")}</p>;
  return (
    <ul className={styles.files} aria-label={tx("Changed files")}>
      {files.map((c: AdoPrChange) => {
        const n = counts.get(c.path) ?? 0;
        const dir = c.path.slice(0, Math.max(0, c.path.lastIndexOf("/")));
        const deleted = c.kind === "deleted";
        return (
          <li key={c.path} className={styles.fileRow} data-change={c.kind}>
            <button
              type="button"
              className={styles.file}
              data-change={c.kind}
              data-tooltip={c.originalPath ? `${c.originalPath} → ${c.path}` : c.path}
              onClick={() => void openPrFileDiff(id, c.path)}
            >
              <span className={styles.letter} aria-hidden="true">
                {changeLetter(c.kind)}
              </span>
              <span className={styles.fileName}>{fileName(c.path)}</span>
              <span className={styles.fileDir}>{dir}</span>
              {n > 0 && (
                <span className={styles.count} aria-label={n === 1 ? tx("1 open thread") : tx`${n} open threads`}>
                  {n}
                </span>
              )}
            </button>
            {!deleted && (
              <IconButton
                icon="file"
                size="small"
                title={tx("Open File at the Pull Request's Version")}
                className={styles.fileAction}
                onClick={() => void openPrLocation(id, c.path, firstLine(c.path))}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PrTab({ input }: { input: EditorInput }) {
  const t = useTx();
  const id = prIdOfInput(input);
  const entry = usePullRequests((s) => (id === null ? undefined : s.prs[id]));
  const [tab, setTab] = useState<PrTabId>("overview");
  const [filter, setFilter] = useState<ThreadFilter>("active");
  const pageRef = useRef<HTMLDivElement>(null);
  const pendingThread = useRef<number | null>(null);
  const [focusSeq, setFocusSeq] = useState(0);

  useEffect(() => {
    if (id !== null) void loadPullRequest(id);
  }, [id]);

  useEffect(() => {
    if (entry?.details && id !== null) setPrTitle(id, entry.details.pr.title);
  }, [id, entry?.details]);

  // Requests to show a tab or a thread (Open in PR, a thread link), including one made before it mounted.
  useEffect(() => {
    if (id === null) return;
    const take = (request: PrFocusRequest | null) => {
      if (!request || request.id !== id) return;
      usePrFocus.setState({ request: null });
      if (request.thread != null) {
        const thread = findThread(id, request.thread);
        if (thread && !isOpenThread(thread)) setFilter("all");
        pendingThread.current = request.thread;
        setTab("threads");
        setFocusSeq((n) => n + 1);
      } else if (request.tab) setTab(request.tab);
    };
    queueMicrotask(() => take(usePrFocus.getState().request));
    return usePrFocus.subscribe((s) => take(s.request));
  }, [id]);

  // Focuses the requested thread once it is drawn.
  useEffect(() => {
    const wanted = pendingThread.current;
    if (wanted === null || tab !== "threads") return;
    const el = pageRef.current?.querySelector<HTMLElement>(`[data-pr-thread="${wanted}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.querySelector("textarea")?.focus({ preventScroll: true });
    pendingThread.current = null;
  }, [focusSeq, tab, entry?.threads, filter]);

  if (id === null) return <EmptyState title={tx("Not a pull request")} />;
  if (!entry || (!entry.details && entry.loading))
    return (
      <div className={styles.empty}>
        <Spinner />
      </div>
    );
  if (!entry.details)
    return (
      <div className={styles.empty}>
        <EmptyState
          title={tx`Couldn't load PR ${id}`}
          actions={
            <Button size="small" onClick={() => void loadPullRequest(id, true)}>
              <T>Retry</T>
            </Button>
          }
        >
          {entry.error}
        </EmptyState>
      </div>
    );

  const open = (entry.threads ?? []).filter((th) => !th.system && th.comments.length && isOpenThread(th)).length;
  const items = [
    { id: "overview", label: t("Overview") },
    { id: "threads", label: t("Threads"), trailing: open ? <span className={styles.count}>{open}</span> : undefined },
    {
      id: "files",
      label: t("Files"),
      trailing: entry.changes?.length ? <span className={styles.count}>{entry.changes.length}</span> : undefined,
    },
  ];

  return (
    <div className={styles.pane}>
      <div className={styles.page} ref={pageRef}>
        <Header id={id} entry={entry} />
        {entry.error && (
          <p className={styles.notice} role="alert">
            <Icon name="warning" size={14} /> {entry.error}
          </p>
        )}
        <Tabs
          variant="compact"
          items={items}
          activeId={tab}
          onSelect={(next) => setTab(next as PrTabId)}
          aria-label={tx("Pull request")}
          panelIdPrefix={`pr-${id}`}
          className={styles.tabs}
        />
        <div
          role="tabpanel"
          id={`pr-${id}-panel-${tab}`}
          aria-labelledby={`pr-${id}-tab-${tab}`}
          className={styles.panel}
        >
          {tab === "overview" && <Overview entry={entry} />}
          {tab === "threads" && <Threads id={id} entry={entry} filter={filter} setFilter={setFilter} />}
          {tab === "files" && <Files id={id} entry={entry} />}
        </div>
      </div>
    </div>
  );
}

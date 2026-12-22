/**
 * The page of a Jira ticket the board only shows: the ticket as Jira has it, its conversation,
 * what it links to, and the pull requests that name it with their threads. Replies go to Jira
 * or Azure DevOps only when the person sends them; handing it to the team makes it a task.
 */
import { useCallback, useEffect, useState } from "react";
import type { AdoThread, JiraComment, JiraDossier } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { call, commands, isTauri, type MirrorPullRequest, type TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, Spinner } from "@/ui";
import { day } from "../shared/format";
import { MessageText } from "../shared/MessageText";
import { Tag } from "../shared/ui";
import { act } from "../store";
import overview from "./Overview.module.css";
import styles from "./TicketPage.module.css";

/** A product's name; not text to translate. */
const CONFLUENCE = "Confluence";

/** The ticket read again this often while its page is open. */
const READ_AGAIN_MS = 3 * 60_000;

type Read<T> = { state: "reading" } | { state: "read"; value: T } | { state: "failed"; why: string };

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The ticket's dossier, read when the page opens, now and then, and after a reply. */
function useDossier(key: string): [Read<JiraDossier>, () => void] {
  const [read, setRead] = useState<Read<JiraDossier>>({ state: "reading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    call(commands.jiraDossier(null, key))
      .then((value) => live && setRead({ state: "read", value }))
      .catch((e: unknown) => live && setRead((r) => (r.state === "read" ? r : { state: "failed", why: why(e) })));
    const again = window.setTimeout(() => setRound((n) => n + 1), READ_AGAIN_MS);
    return () => {
      live = false;
      window.clearTimeout(again);
    };
  }, [key, round]);
  return [read, useCallback(() => setRound((n) => n + 1), [])];
}

const when = (iso: string | null) => (iso ? day(Date.parse(iso)) : "");

export function TicketPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { card } = detail;
  const mirror = card.mirror!;
  const [read, readAgain] = useDossier(mirror.key);
  const [handing, setHanding] = useState(false);
  const jira = card.external?.url ?? null;
  const dossier = read.state === "read" ? read.value : null;
  const issue = dossier?.issue;
  return (
    <article className={overview.page} data-ticket={mirror.key}>
      <header className={overview.head}>
        <h1>
          {card.title} <span>{mirror.key}</span>
        </h1>
        <div className={overview.actions}>
          {jira && (
            <Button size="small" onClick={() => void openExternalUrl(jira)}>
              {tx("Open in Jira")}
            </Button>
          )}
          <Button
            size="small"
            variant="primary"
            disabled={handing}
            onClick={() => {
              setHanding(true);
              void act({ type: "handToTeam", task: card.id }).finally(() => setHanding(false));
            }}
          >
            {tx("Hand to Team")}
          </Button>
        </div>
        <p className={styles.facts}>
          <Tag tone={mirror.category === "done" ? "quiet" : "accent"}>{mirror.status}</Tag>
          {mirror.issueType && <span>{mirror.issueType}</span>}
          {mirror.assignee && <span>{mirror.assignee}</span>}
          {mirror.kind === "following" && <Tag tone="quiet">{tx("Following")}</Tag>}
          {mirror.gone && <Tag tone="warning">{tx("No longer yours in Jira")}</Tag>}
          {mirror.updated && <span>{tx`Changed ${when(mirror.updated)}`}</span>}
        </p>
      </header>
      {read.state === "reading" && (
        <div className={styles.reading}>
          <Spinner size={16} />
        </div>
      )}
      {read.state === "failed" && (
        <div className={styles.failed} role="alert">
          <p>{tx("Jira can't be read right now.")}</p>
          <small>{read.why}</small>
          <Button size="small" onClick={readAgain}>
            {tx("Try Again")}
          </Button>
        </div>
      )}
      <div className={overview.below}>
        <div className={styles.main}>
          {issue?.description && (
            <section>
              <h2>{tx("Description")}</h2>
              <MessageText text={issue.description} />
            </section>
          )}
          {issue && issue.acceptance.length > 0 && (
            <section>
              <h2>{tx("Acceptance criteria")}</h2>
              <ul className={styles.list}>
                {issue.acceptance.map((a) => (
                  <li key={a}>
                    <MessageText text={a} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <PullRequests prs={mirror.pullRequests} />
          {dossier && <Conversation ticket={mirror.key} dossier={dossier} onSent={readAgain} />}
        </div>
        <div className={overview.beside}>{dossier && <Around dossier={dossier} />}</div>
      </div>
    </article>
  );
}

/** Linked tickets, sub-tasks, Confluence and other pages, attachments. */
function Around({ dossier }: { dossier: JiraDossier }) {
  const tx = useTx();
  const { issue, links, webLinks, attachments } = dossier;
  const parent = issue.parent ?? issue.epic;
  return (
    <>
      {(parent || links.length > 0) && (
        <section>
          <h2>{tx("Linked tickets")}</h2>
          <ul className={styles.links}>
            {parent && (
              <li>
                <small>{issue.parent ? tx("parent") : tx("epic")}</small>
                <Outside url={parent.url}>{parent.summary ? `${parent.key} ${parent.summary}` : parent.key}</Outside>
              </li>
            )}
            {links.map((l) => (
              <li key={`${l.relation}-${l.key}`}>
                <small>{l.relation}</small>
                <Outside url={l.url}>{l.summary ? `${l.key} ${l.summary}` : l.key}</Outside>
                {l.status && <Tag tone="quiet">{l.status.name}</Tag>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {webLinks.length > 0 && (
        <section>
          <h2>{tx("Pages")}</h2>
          <ul className={styles.links}>
            {webLinks.map((l) => (
              <li key={l.url}>
                <small>{l.kind === "confluence" ? CONFLUENCE : (l.relation ?? tx("Web page"))}</small>
                <Outside url={l.url}>{l.title}</Outside>
              </li>
            ))}
          </ul>
        </section>
      )}
      {attachments.length > 0 && (
        <section>
          <h2>{tx("Attachments")}</h2>
          <ul className={styles.links}>
            {attachments.map((a) => (
              <li key={a.id}>
                <small>{[a.author, when(a.created)].filter(Boolean).join(" · ")}</small>
                <Outside url={a.url}>{a.filename}</Outside>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Outside({ url, children }: { url: string; children: string }) {
  return (
    <button type="button" className={styles.outside} onClick={() => void openExternalUrl(url)}>
      {children}
    </button>
  );
}

/** The ticket's comments, those naming the person marked, and a box to answer in Jira. */
function Conversation({ ticket, dossier, onSent }: { ticket: string; dossier: JiraDossier; onSent: () => void }) {
  const tx = useTx();
  const { comments, me } = dossier;
  return (
    <section>
      <h2>
        {tx("Conversation in Jira")} <small>{comments.length}</small>
      </h2>
      {comments.length === 0 && <p className={styles.quiet}>{tx("Nobody has commented yet.")}</p>}
      <ol className={styles.comments}>
        {comments.map((c) => (
          <Comment key={c.id} comment={c} mentionsMe={!!me && c.mentions.includes(me)} />
        ))}
      </ol>
      <Reply
        label={tx`Comment on ${ticket}`}
        send={async (text) => {
          await call(commands.jiraAddComment(null, ticket, text));
          onSent();
        }}
      />
    </section>
  );
}

function Comment({ comment, mentionsMe }: { comment: JiraComment; mentionsMe: boolean }) {
  const tx = useTx();
  return (
    <li className={styles.comment} data-mentions-me={mentionsMe || undefined}>
      <div className={styles.who}>
        <b>{comment.author?.displayName ?? tx("Someone")}</b>
        <time>{when(comment.created)}</time>
        {mentionsMe && <Tag tone="accent">{tx("Mentions you")}</Tag>}
        <span className={styles.grow} />
        <button
          type="button"
          className={styles.icon}
          aria-label={tx("Open in Jira")}
          title={tx("Open in Jira")}
          onClick={() => void openExternalUrl(comment.url)}
        >
          <Icon name="external-link" size={12} />
        </button>
      </div>
      <MessageText text={comment.markdown} />
    </li>
  );
}

/** A box that sends its text with the person's own sign-in; nothing is sent without the button. */
function Reply({ label, send }: { label: string; send: (text: string) => Promise<void> }) {
  const tx = useTx();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    send(text.trim())
      .then(() => setText(""))
      .catch((e: unknown) => setError(why(e)))
      .finally(() => setSending(false));
  };
  return (
    <div className={styles.reply}>
      <textarea
        rows={3}
        value={text}
        aria-label={label}
        placeholder={label}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div>
        {error && (
          <small className={styles.error} role="alert">
            {error}
          </small>
        )}
        <span className={styles.grow} />
        <Button size="small" disabled={!text.trim() || sending} onClick={submit}>
          {sending ? tx("Sending…") : tx("Send")}
        </Button>
      </div>
    </div>
  );
}

const PR_STATE: Record<string, string> = { active: "Open", completed: "Merged", abandoned: "Abandoned" };

/** The pull requests whose branch or title names the ticket, newest first. */
function PullRequests({ prs }: { prs: MirrorPullRequest[] }) {
  const tx = useTx();
  if (prs.length === 0) return null;
  return (
    <section>
      <h2>
        {tx("Pull requests")} <small>{prs.length}</small>
      </h2>
      <ul className={styles.prs}>
        {prs.map((pr) => (
          <PullRequestRow key={pr.id} pr={pr} />
        ))}
      </ul>
    </section>
  );
}

function PullRequestRow({ pr }: { pr: MirrorPullRequest }) {
  const tx = useTx();
  const [open, setOpen] = useState(pr.status === "active");
  const state = pr.draft && pr.status === "active" ? "Draft" : (PR_STATE[pr.status] ?? pr.status);
  return (
    <li className={styles.pr}>
      <div className={styles.who}>
        <button
          type="button"
          className={styles.icon}
          aria-expanded={open}
          aria-label={open ? tx("Hide the threads") : tx("Show the threads")}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        </button>
        <Outside url={pr.url}>{`${pr.id} ${pr.title}`}</Outside>
        <span className={styles.grow} />
        <Tag tone={pr.status === "active" ? "accent" : "quiet"}>{tx(state)}</Tag>
        {pr.approvals > 0 && <small>{pr.approvals === 1 ? tx("1 approval") : tx`${pr.approvals} approvals`}</small>}
      </div>
      <small className={styles.quiet}>{`${pr.source} → ${pr.target}`}</small>
      {open && <Threads pr={pr.id} />}
    </li>
  );
}

/** The pull request's comment threads made by people, open ones first, each with a reply box. */
function Threads({ pr }: { pr: number }) {
  const tx = useTx();
  const [read, setRead] = useState<Read<AdoThread[]>>({ state: "reading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    call(commands.adoPrThreads(null, pr, null))
      .then((all) => {
        const people = all.filter((t) => !t.system && t.comments.some((c) => c.kind === "text"));
        const open = (t: AdoThread) => (t.status === "active" || t.status === "pending" ? 0 : 1);
        if (live) setRead({ state: "read", value: people.sort((a, b) => open(a) - open(b)) });
      })
      .catch((e: unknown) => live && setRead({ state: "failed", why: why(e) }));
    return () => {
      live = false;
    };
  }, [pr, round]);
  if (read.state === "reading") return <Spinner size={12} />;
  if (read.state === "failed") return <small className={styles.error}>{read.why}</small>;
  if (read.value.length === 0) return <p className={styles.quiet}>{tx("No comments on it.")}</p>;
  return (
    <ol className={styles.threads}>
      {read.value.map((t) => (
        <li key={t.id} className={styles.thread} data-open={t.status === "active" || t.status === "pending"}>
          <div className={styles.who}>
            {t.anchor && <code>{t.anchor.path}</code>}
            <span className={styles.grow} />
            <Tag tone={t.status === "active" ? "warning" : "quiet"}>{t.status}</Tag>
            <button
              type="button"
              className={styles.icon}
              aria-label={tx("Open in Azure DevOps")}
              title={tx("Open in Azure DevOps")}
              onClick={() => void openExternalUrl(t.webUrl)}
            >
              <Icon name="external-link" size={12} />
            </button>
          </div>
          {t.comments
            .filter((c) => c.kind === "text")
            .map((c) => (
              <div key={c.id} className={styles.comment}>
                <div className={styles.who}>
                  <b>{c.author.displayName}</b>
                  <time>{when(c.publishedAt)}</time>
                </div>
                <MessageText text={c.content} />
              </div>
            ))}
          <Reply
            label={tx("Reply in the thread")}
            send={async (text) => {
              await call(commands.adoThreadReply(null, pr, t.id, text));
              setRound((n) => n + 1);
            }}
          />
        </li>
      ))}
    </ol>
  );
}

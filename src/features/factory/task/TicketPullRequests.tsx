/** The pull requests that name a Jira ticket nobody on the team works on, with what people wrote on them. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import { call, commands, isTauri, type AdoThread, type MirrorPullRequest } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, IconButton, Spinner } from "@/ui";
import { CommentCard } from "../shared/CommentCard";
import { worded } from "../shared/hostWords";
import { useSendKey, useSendKeyName } from "../shared/sendKey";
import { Tag } from "../shared/ui";
import { peoplesThreads, threadCard } from "./ticketModel";
import styles from "./TicketPage.module.css";

const why = (e: unknown) => worded(e instanceof Error ? e.message : String(e));
const PR_STATE: Record<string, string> = { active: "Open", completed: "Merged", abandoned: "Abandoned" };
const open = (url: string) => void openExternalUrl(url);

export function TicketPullRequests({ prs }: { prs: readonly MirrorPullRequest[] }) {
  const tx = useTx();
  if (prs.length === 0) return null;
  return (
    <section className={styles.requests} aria-label={tx("Pull requests")}>
      <div className={styles.heading}>
        <h2>{tx("Pull requests")}</h2>
        <span>{prs.length}</span>
      </div>
      <ul className={styles.rows}>
        {prs.map((pr) => (
          <PullRequestRow key={pr.id} pr={pr} />
        ))}
      </ul>
    </section>
  );
}

function PullRequestRow({ pr }: { pr: MirrorPullRequest }) {
  const tx = useTx();
  const [shown, setShown] = useState(pr.status === "active");
  const state = pr.draft && pr.status === "active" ? "Draft" : (PR_STATE[pr.status] ?? pr.status);
  return (
    <li>
      <div className={styles.pr}>
        <IconButton
          icon={shown ? "chevron-down" : "chevron-right"}
          size="small"
          title={shown ? "Hide the Threads" : "Show the Threads"}
          aria-expanded={shown}
          onClick={() => setShown(!shown)}
        />
        <button type="button" className={styles.link} onClick={() => open(pr.url)}>
          {`${pr.id} ${pr.title}`}
        </button>
        <span className={styles.branches}>{`${pr.source} → ${pr.target}`}</span>
        {pr.approvals > 0 && <small>{pr.approvals === 1 ? tx("1 approval") : tx`${pr.approvals} approvals`}</small>}
        <Tag tone={pr.status === "active" ? "accent" : "quiet"}>{tx(state)}</Tag>
      </div>
      {shown && <Threads pr={pr} />}
    </li>
  );
}

function Threads({ pr }: { pr: MirrorPullRequest }) {
  const tx = useTx();
  const [threads, setThreads] = useState<AdoThread[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [replying, setReplying] = useState<number | null>(null);
  useEffect(() => {
    // The sample of a plain browser has no Azure DevOps.
    if (!isTauri()) return;
    let live = true;
    call(commands.adoPrThreads(null, pr.id, null))
      .then((all) => {
        if (!live) return;
        setThreads(peoplesThreads(all));
        setFailed(null);
      })
      .catch((e: unknown) => live && setFailed(why(e)));
    return () => {
      live = false;
    };
  }, [pr.id, round]);
  if (failed) return <p className={styles.error}>{failed}</p>;
  if (!threads) return isTauri() ? <Spinner size={12} /> : null;
  if (threads.length === 0) return <p className={styles.quiet}>{tx("No comments on it.")}</p>;
  return (
    <ul className={styles.comments}>
      {threads.map((t) => (
        <li key={t.id}>
          <CommentCard view={threadCard(t, pr, open, () => setReplying(t.id))}>
            {replying === t.id && (
              <Reply
                onClose={() => setReplying(null)}
                send={async (text) => {
                  await call(commands.adoThreadReply(null, pr.id, t.id, text));
                  setRound((n) => n + 1);
                }}
              />
            )}
          </CommentCard>
        </li>
      ))}
    </ul>
  );
}

/** It is posted with the person's own sign-in, and only by them. */
function Reply({ send, onClose }: { send: (text: string) => Promise<void>; onClose: () => void }) {
  const tx = useTx();
  const sends = useSendKey();
  const sendKey = useSendKeyName();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => field.current?.focus(), []);
  const submit = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      await send(text.trim());
      onClose();
    } catch (e) {
      setError(why(e));
      setSending(false);
    }
  };
  return (
    <form
      className={styles.reply}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <textarea
        ref={field}
        rows={2}
        value={text}
        aria-label={tx("Reply in the thread")}
        placeholder={tx("Reply in the thread")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.nativeEvent.isComposing) {
            e.stopPropagation();
            onClose();
          } else if (sends(e)) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.foot}>
        <span className={styles.hint}>
          {text.trim() ? tx`${sendKey} posts to the pull request as you` : tx("Posts to the pull request as you")}
        </span>
        <Button size="small" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button size="small" variant="primary" type="submit" disabled={!text.trim() || sending}>
          {sending ? tx("Posting…") : tx("Reply")}
        </Button>
      </div>
    </form>
  );
}

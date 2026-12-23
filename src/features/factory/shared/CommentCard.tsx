/**
 * One comment about the work, the same wherever it is shown: who wrote it and where, what it says as
 * its source gives it, and what is happening with it. Every text of the view is already translated.
 */
import clsx from "clsx";
import { useRef, useState, type ReactNode } from "react";
import { t, useTx } from "@/platform/i18n";
import type { Role } from "@/platform/ipc";
import { Icon, IconButton, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import styles from "./CommentCard.module.css";
import { FileLabel } from "./FileLabel";
import { useStamp } from "./format";
import { WrittenText } from "./MessageText";
import { PersonFace, RoleFace } from "./RoleFace";
import { CodeText } from "./ui";

export interface CommentReply {
  id: string;
  author: string;
  role?: Role | null;
  whenMs: number | null;
  where?: string | null;
  body: string;
}

export interface CommentAction {
  id: string;
  label: string;
  run: () => void;
  danger?: boolean;
  checked?: boolean;
  separatorBefore?: boolean;
  /** A heading over this row and those that follow it. */
  heading?: string;
}

export interface CommentCardView {
  id: string;
  source: "jira" | "pullRequest" | "teamReview";
  author: string;
  /** Set when a team member wrote it. */
  role?: Role | null;
  whenMs: number | null;
  /** CRT-733, or the pull request's number. */
  ref?: { label: string; tip?: string; open: () => void } | null;
  file?: { path: string; line: number | null; open: () => void } | null;
  tag?: { label: string; tone: "info" | "warn" | "bad" | "ok" } | null;
  /** Pull request and team review threads: Active, Pending, Resolved, Won't fix, Closed. */
  thread?: { status: string; closed: boolean; tip?: string } | null;
  body: string;
  replies: readonly CommentReply[];
  /** The footer: what this comment is to the person now. `mark` replaces the one of its tone. */
  state: { label: string; tone: "info" | "warn" | "ok" | "muted"; note?: string | null; mark?: CommentMark | null };
  /** What Reply says when it is pointed at, where it is more than its name. */
  replyTip?: string;
  reply?: () => void;
  sendToTeam?: () => void;
  askLead?: () => void;
  resolve?: () => void;
  reopen?: () => void;
  more?: readonly CommentAction[];
  /** Opens a file that is attached to the comment. */
  openAttached?: (name: string) => void;
}

export type CommentMark = "new" | "bell" | "work" | "check";

const SOURCE = {
  jira: { icon: "ticket", name: "Jira" },
  pullRequest: { icon: "toolwindow-pull-requests", name: "Pull request" },
  teamReview: { icon: "eye", name: "Team review" },
} as const;

export const REPLY = {
  jira: "Reply in Jira",
  pullRequest: "Reply on the Pull Request",
  teamReview: "Reply to the Reviewer",
} as const;

const markOf = (tone: CommentCardView["state"]["tone"]): CommentMark =>
  tone === "info" ? "new" : tone === "warn" ? "bell" : "check";

function Mark({ mark }: { mark: CommentMark | null }) {
  if (mark === null) return null;
  if (mark === "new") return <i className={styles.dot} aria-hidden="true" />;
  if (mark === "work") return <i className={styles.ring} aria-hidden="true" />;
  return <Icon name={mark} size={12} />;
}

/** Who wrote it: a member of the team, the person, or somebody outside by their initials. */
export function AuthorFace({
  author,
  role,
  source,
  size,
}: Pick<CommentCardView, "author" | "role" | "source"> & { size?: number }) {
  const tx = useTx();
  if (role) return <RoleFace role={role} size={size} title={author} />;
  if (author === tx("You")) return <RoleFace role="person" size={size} />;
  return <PersonFace name={author} size={size} source={source === "jira" ? "jira" : "pullRequest"} />;
}

function Header({ view }: { view: CommentCardView }) {
  const tx = useTx();
  const stamp = useStamp();
  const { source, ref: from, file, tag, thread } = view;
  const { icon, name } = SOURCE[source];
  const where = (
    <>
      <Icon name={icon} size={14} />
      <span>{tx(name)}</span>
      {from && <code>{from.label}</code>}
    </>
  );
  return (
    <header className={styles.header}>
      <AuthorFace author={view.author} role={view.role} source={source} />
      <strong>{view.author}</strong>
      {view.whenMs !== null && <time>{stamp(view.whenMs)}</time>}
      {tag && (
        <span className={styles.tag} data-tone={tag.tone}>
          <i aria-hidden="true" />
          <span>{tag.label}</span>
        </span>
      )}
      <span className={styles.where}>
        {from ? (
          <button
            type="button"
            className={styles.source}
            onClick={from.open}
            {...tooltipAttrs(from.tip, undefined, true)}
          >
            {where}
          </button>
        ) : (
          <span className={styles.source}>{where}</span>
        )}
        {file && (
          <span className={styles.file}>
            <FileLabel path={file.path} line={file.line} onOpen={file.open} title={tx("Open the line in Changes")} />
          </span>
        )}
        {thread && (
          <span
            className={clsx(styles.thread, thread.closed && styles.threadClosed)}
            {...tooltipAttrs(thread.tip, undefined, true)}
          >
            {thread.status}
          </span>
        )}
      </span>
    </header>
  );
}

function Replies({ view }: { view: CommentCardView }) {
  const stamp = useStamp();
  return view.replies.map((r) => (
    <div key={r.id} className={styles.reply} data-reply={r.id}>
      <AuthorFace author={r.author} role={r.role} source={view.source} size={16} />
      <div>
        <p>
          <strong>{r.author}</strong>{" "}
          <small>
            {[r.where, r.whenMs === null ? null : stamp(r.whenMs)].filter(Boolean).join(t("factory.comma"))}
          </small>
        </p>
        <WrittenText text={r.body} onFile={view.openAttached} />
      </div>
    </div>
  ));
}

function More({ actions }: { actions: readonly CommentAction[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const items = actions.flatMap((a): MenuItem[] => [
    ...(a.separatorBefore ? [{ kind: "separator" as const }] : []),
    ...(a.heading ? [{ kind: "header" as const, label: a.heading, verbatim: true }] : []),
    { id: a.id, label: a.label, verbatim: true, checked: a.checked, danger: a.danger, run: a.run },
  ]);
  return (
    <>
      <IconButton
        ref={anchor}
        icon="more-horizontal"
        size="small"
        iconSize={14}
        title="More for This Comment"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={items}
        iconColumn={false}
        placement="bottom-end"
        aria-label={tx("More for This Comment")}
      />
    </>
  );
}

function Footer({ view, answers }: { view: CommentCardView; answers?: ReactNode }) {
  const { state, source, more } = view;
  const mark = state.mark === undefined ? markOf(state.tone) : state.mark;
  const team = source === "teamReview";
  return (
    <footer className={styles.footer}>
      <span className={styles.state} data-tone={state.tone}>
        <Mark mark={mark} />
        {state.label}
      </span>
      {state.note && (
        <span className={styles.note}>
          <CodeText>{state.note}</CodeText>
        </span>
      )}
      {answers}
      <span className={styles.grow} />
      <span className={styles.actions}>
        {view.reply && (
          <IconButton
            icon="comment-reply"
            size="small"
            iconSize={14}
            title={REPLY[source]}
            data-action="reply"
            {...(view.replyTip ? tooltipAttrs(view.replyTip, undefined, true) : {})}
            onClick={view.reply}
          />
        )}
        {view.sendToTeam && (
          <IconButton
            icon="people"
            size="small"
            iconSize={14}
            title="Send to the Team"
            data-action="send"
            {...tooltipAttrs("Send to the Team: it does the work and drafts the reply")}
            onClick={view.sendToTeam}
          />
        )}
        {view.askLead && (
          <IconButton
            icon="role-lead"
            size="small"
            iconSize={13}
            className={styles.lead}
            title="Ask the Lead About This Comment"
            {...tooltipAttrs("Ask the Lead about this comment. Only you see the answer")}
            onClick={view.askLead}
          />
        )}
        {view.resolve && (
          <IconButton
            icon="check"
            size="small"
            iconSize={14}
            title="Resolve"
            {...tooltipAttrs(team ? "Resolve the note" : "Resolve the thread on the pull request")}
            onClick={view.resolve}
          />
        )}
        {view.reopen && (
          <IconButton
            icon="undo"
            size="small"
            iconSize={14}
            title="Reopen"
            {...tooltipAttrs(team ? "Reopen the note" : "Reopen the thread on the pull request")}
            onClick={view.reopen}
          />
        )}
        {more && more.length > 0 && <More actions={more} />}
      </span>
    </footer>
  );
}

/** `children`: a reply box, a draft that waits. `answers`: what the person can answer the team with, in the footer. */
export function CommentCard({
  view,
  answers,
  children,
}: {
  view: CommentCardView;
  answers?: ReactNode;
  children?: ReactNode;
}) {
  const tx = useTx();
  return (
    <article
      className={styles.card}
      data-comment={view.id}
      data-source={view.source}
      aria-label={tx`Comment by ${view.author}`}
    >
      <Header view={view} />
      {(view.body || view.replies.length > 0) && (
        <div className={styles.body}>
          {view.body && <WrittenText text={view.body} onFile={view.openAttached} />}
          <Replies view={view} />
        </div>
      )}
      <Footer view={view} answers={answers} />
      {children}
    </article>
  );
}

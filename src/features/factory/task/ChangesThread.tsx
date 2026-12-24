/**
 * A comment under its line of the diff: what it is and where it was written in one line, then who
 * said what. The file and the line are where it stands, so it does not name them.
 */
import clsx from "clsx";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Icon, IconButton, showContextMenu, tooltipAttrs, type MenuItem } from "@/ui";
import { AuthorFace, REPLY, type CommentCardView, type CommentMark, type CommentReply } from "../shared/CommentCard";
import { useStamp } from "../shared/format";
import { MessageText, WrittenText } from "../shared/MessageText";
import { CodeText } from "../shared/ui";
import { talkOf } from "./changesThreads";
import styles from "./changes.module.css";

const MARK_ICON: Record<CommentMark, string> = { new: "info", bell: "warning", work: "step-active", check: "check" };

const markOf = (tone: string): CommentMark =>
  tone === "info" ? "new" : tone === "warn" || tone === "bad" ? "bell" : "check";

/** A note of the Reviewer says whether the task waits for it; everything else what became of it. */
function State({ view, closed }: { view: CommentCardView; closed: boolean }) {
  const { state, thread } = view;
  const tag = view.source === "teamReview" && !closed ? view.tag : null;
  const { label, tone } = tag ?? state;
  const mark = tag || state.mark === undefined ? markOf(tone) : state.mark;
  return (
    <span className={styles.state} data-tone={tone} {...tooltipAttrs(thread?.tip, undefined, true)}>
      {mark && <Icon name={MARK_ICON[mark]} size={14} />}
      {label}
    </span>
  );
}

function Said({ view, by }: { view: CommentCardView; by: Pick<CommentReply, "author" | "role" | "whenMs" | "body"> }) {
  const stamp = useStamp();
  return (
    <div className={styles.said}>
      <AuthorFace author={by.author} role={by.role} source={view.source} />
      <div>
        <p className={styles.who}>
          <strong data-role={by.role ?? undefined}>{by.author}</strong>
          {by.whenMs !== null && <time>{stamp(by.whenMs)}</time>}
        </p>
        <WrittenText text={by.body} onFile={view.openAttached} />
      </div>
    </div>
  );
}

/** `after`: who spoke before the first of them. */
function ToldEachOther({ lines, after }: { lines: readonly CommentReply[]; after: string }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.told}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        {lines.length === 1
          ? tx("What the agents told each other, 1 line")
          : tx`What the agents told each other, ${lines.length} lines`}
      </button>
      {open && (
        <ul>
          {lines.map((r, i) => {
            const to = lines[i - 1]?.author ?? after;
            return (
              <li key={r.id}>
                <span>{to === r.author ? r.author : `${r.author} → ${to}`}</span> <MessageText text={r.body} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface ChangesThreadCardProps {
  view: CommentCardView;
  /** It was resolved here just now, so the way back is in its place. */
  undo: boolean;
  /** A reply box, a draft that waits. */
  children?: ReactNode;
}

export function ChangesThreadCard({ view, undo, children }: ChangesThreadCardProps) {
  const tx = useTx();
  const { source, ref: from } = view;
  const closed = !!view.thread?.closed;
  const [unfolded, setUnfolded] = useState(false);
  const shown = !closed || unfolded || !!children;
  const back = useRef<HTMLButtonElement>(null);
  const was = useRef(closed);
  // Resolve is gone with the open thread: the keyboard goes on to what takes it back.
  useEffect(() => {
    if (closed && !was.current && document.activeElement === document.body) back.current?.focus();
    was.current = closed;
  }, [closed]);

  const elsewhere = view.more?.find((a) => a.id === "open");
  // What its card on the task's page has beside these is in its menu.
  const onContextMenu = (e: MouseEvent) => {
    const rest = view.more?.filter((a) => a.id !== "line") ?? [];
    const items: MenuItem[] = [
      ...(view.askLead ? [{ id: "ask", label: "Ask the Lead About This Comment", run: view.askLead }] : []),
      ...rest.flatMap((a): MenuItem[] => [
        ...(a.separatorBefore ? [{ kind: "separator" as const }] : []),
        ...(a.heading ? [{ kind: "header" as const, label: a.heading, verbatim: true }] : []),
        { id: a.id, label: a.label, verbatim: true, checked: a.checked, danger: a.danger, run: a.run },
      ]),
    ];
    if (!items.length) return;
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e, items);
  };

  const talk = talkOf(view.replies);
  return (
    <article
      className={styles.card}
      data-comment={view.id}
      data-source={source}
      aria-label={tx`Comment by ${view.author}`}
      onContextMenu={onContextMenu}
    >
      <header className={styles.head}>
        {closed && (
          <IconButton
            icon={shown ? "chevron-down" : "chevron-right"}
            size="small"
            iconSize={12}
            title={shown ? "Hide the Comment" : "Show the Comment"}
            aria-expanded={shown}
            onClick={() => setUnfolded(!shown)}
          />
        )}
        <State view={view} closed={closed} />
        <span className={styles.from}>
          {source === "pullRequest" && <Icon name="toolwindow-pull-requests" size={14} />}
          <span>
            {source === "teamReview"
              ? tx("Review by the team")
              : from
                ? tx`Pull request ${from.label}`
                : tx("Pull request")}
          </span>
        </span>
        <span className={styles.acts}>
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
            <IconButton icon="people" size="small" iconSize={14} title="Send to the Team" onClick={view.sendToTeam} />
          )}
          {view.resolve && (
            <IconButton icon="check" size="small" iconSize={14} title="Resolve" onClick={view.resolve} />
          )}
          {view.reopen && (
            <IconButton
              ref={back}
              icon="undo"
              size="small"
              iconSize={14}
              title={undo ? "Undo" : "Reopen"}
              onClick={view.reopen}
            />
          )}
          {elsewhere && (
            <IconButton
              icon="external-link"
              size="small"
              iconSize={14}
              title={elsewhere.label}
              onClick={elsewhere.run}
            />
          )}
        </span>
      </header>
      {shown && (
        <div className={clsx(styles.talk, !!children && styles.answering)}>
          {view.body && <Said view={view} by={view} />}
          {talk.map((said, i) => {
            if (!Array.isArray(said)) return <Said key={said.id} view={view} by={said} />;
            const before = talk[i - 1];
            const after = before && !Array.isArray(before) ? before.author : view.author;
            return <ToldEachOther key={said[0]!.id} lines={said} after={after} />;
          })}
          {view.state.note && (
            <p className={styles.doing}>
              <CodeText>{view.state.note}</CodeText>
            </p>
          )}
        </div>
      )}
      {children}
    </article>
  );
}

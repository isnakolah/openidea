/**
 * One comment about the work: who wrote it and where, what it says as its source gives it, and what is
 * happening with it. `CommentRow` is a flat row between other rows; `CommentCard` has a frame, for a
 * comment that stands by itself. Every text of the view is already translated.
 */
import clsx from "clsx";
import { useRef, useState, type ReactNode } from "react";
import { writeClipboardText } from "@/platform/clipboard";
import { t, useTx } from "@/platform/i18n";
import type { JiraAttachment, Role } from "@/platform/ipc";
import { Icon, IconButton, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import { mo, type MotionKind } from "@/ui/motion";
import type { Attached } from "../task/activityState";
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
  /** Names of the people it mentions, by their login. */
  people?: ReadonlyMap<string, string>;
  /** What is attached where it was written, for the sizes. */
  files?: readonly JiraAttachment[];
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
  const { source, ref: from, file, tag, state } = view;
  // The footer says it already.
  const thread = view.thread?.status === state.label ? null : view.thread;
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

/** The words of a comment or of an answer to it, in what their source writes. */
function Body({ view, text, id }: { view: CommentCardView; text: string; id?: string }) {
  const { source, openAttached, people, files } = view;
  return (
    <WrittenText
      text={text}
      onFile={openAttached}
      people={people}
      files={files}
      format={source === "jira" ? "jira" : "markdown"}
      id={id}
    />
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
        <Body view={view} text={r.body} />
      </div>
    </div>
  ));
}

const itemsOf = (actions: readonly CommentAction[]): MenuItem[] =>
  actions.flatMap((a): MenuItem[] => [
    ...(a.separatorBefore ? [{ kind: "separator" as const }] : []),
    ...(a.heading ? [{ kind: "header" as const, label: a.heading, verbatim: true }] : []),
    { id: a.id, label: a.label, verbatim: true, checked: a.checked, danger: a.danger, run: a.run },
  ]);

function More({
  items,
  title = "More About This Comment",
  onOpen,
}: {
  items: readonly MenuItem[];
  title?: string;
  onOpen?: (open: boolean) => void;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const show = (next: boolean) => {
    setOpen(next);
    onOpen?.(next);
  };
  if (!items.length) return null;
  return (
    <>
      <IconButton
        ref={anchor}
        icon="more-horizontal"
        size="small"
        iconSize={14}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => show(!open)}
      />
      <Menu
        open={open}
        onClose={() => show(false)}
        anchor={anchor}
        items={[...items]}
        iconColumn={false}
        placement="bottom-end"
        aria-label={tx(title)}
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
        {more && <More items={itemsOf(more)} />}
      </span>
    </footer>
  );
}

/**
 * A comment in a frame. `children`: a reply box, a draft that waits. `answers`: what the person can
 * answer the team with, in the footer.
 */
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
          {view.body && <Body view={view} text={view.body} />}
          <Replies view={view} />
        </div>
      )}
      <Footer view={view} answers={answers} />
      {children}
    </article>
  );
}

// ------------------------------------------------------------------------------------- a flat row

/** What a row is to the person now, as one icon. */
export interface RowState {
  mark: CommentMark;
  /** Already translated. */
  label: string;
}

const STATE_ICON: Record<Exclude<CommentMark, "new">, string> = { bell: "bell", work: "hourglass", check: "check" };

function StateIcon({ id, state: { mark, label } }: { id: string; state: RowState }) {
  return (
    <span
      className={styles.mark}
      role="img"
      aria-label={label}
      data-mark={mark}
      {...tooltipAttrs(label, undefined, true)}
      {...mo(`state:${id}`, undefined, { value: mark })}
    >
      {mark === "new" ? <i /> : <Icon name={STATE_ICON[mark]} size={14} />}
    </span>
  );
}

interface NoteRowProps {
  id: string;
  /** Names the row to a screen reader. */
  label: string;
  face: ReactNode;
  who: string;
  whenMs: number | null;
  /** After the time, in quiet words. */
  side?: ReactNode;
  state: RowState | null;
  /** The left edge: something new, something that waits for the person, something that failed. */
  edge?: "new" | "waits" | "bad" | null;
  file?: CommentCardView["file"];
  from?: { source: CommentCardView["source"]; label: string; tip?: string; open?: () => void } | null;
  ask?: { title: string; tip?: string; run: () => void };
  menu: readonly MenuItem[];
  /** What the menu is called where the row is no comment. */
  menuTitle?: string;
  motion?: MotionKind;
  attributes?: Record<`data-${string}`, string | undefined>;
  children: ReactNode;
}

/** A face, a name and what they say, with two buttons for everything that can be done with it. */
export function NoteRow({
  id,
  label,
  face,
  who,
  whenMs,
  side,
  state,
  edge,
  file,
  from,
  ask,
  menu,
  menuTitle,
  motion = "row",
  attributes,
  children,
}: NoteRowProps) {
  const tx = useTx();
  const stamp = useStamp();
  const [menuOpen, setMenuOpen] = useState(false);
  const at = file && (file.line === null ? file.path : `${file.path}:${file.line}`);
  const where = from && (
    <>
      <Icon name={SOURCE[from.source].icon} size={14} />
      <span>{from.label}</span>
    </>
  );
  return (
    <article
      className={styles.row}
      aria-label={label}
      data-edge={edge ?? undefined}
      {...attributes}
      {...mo(`note:${id}`, motion)}
    >
      <span className={styles.face}>{face}</span>
      <div className={styles.main}>
        <header className={styles.head}>
          <strong>{who}</strong>
          {whenMs !== null && <time>{stamp(whenMs)}</time>}
          {side && <small>{side}</small>}
          {state && <StateIcon id={id} state={state} />}
          <span className={styles.grow} />
          <span className={styles.acts} data-open={menuOpen || undefined}>
            {ask && (
              <IconButton
                icon="review-comment"
                size="small"
                iconSize={14}
                title={ask.title}
                data-action="reply"
                {...(ask.tip ? tooltipAttrs(ask.tip, undefined, true) : {})}
                onClick={ask.run}
              />
            )}
            <More items={menu} title={menuTitle} onOpen={setMenuOpen} />
          </span>
          {file && (
            <span className={styles.file}>
              <FileLabel
                path={file.path}
                line={file.line}
                onOpen={file.open}
                title={tx`${at}. Open the line in Changes`}
              />
            </span>
          )}
          {from &&
            (from.open ? (
              <button
                type="button"
                className={styles.from}
                data-source={from.source}
                aria-label={from.label}
                onClick={from.open}
                {...tooltipAttrs(from.tip ?? from.label, undefined, true)}
              >
                {where}
              </button>
            ) : (
              <span
                className={styles.from}
                data-source={from.source}
                {...tooltipAttrs(from.tip ?? from.label, undefined, true)}
              >
                {where}
              </span>
            ))}
        </header>
        {children}
      </div>
    </article>
  );
}

const DESTINATION = { jira: "jira", pullRequest: "pullRequest", teamReview: "team" } as const;

function useSourceLabel(view: CommentCardView): string {
  const tx = useTx();
  const { source, ref } = view;
  if (source === "pullRequest" && ref) return tx`Pull request ${ref.label}`;
  return tx(SOURCE[source].name);
}

/** What the row's menu holds: what is done with the comment, then what it always has. */
function useRowActions(view: CommentCardView, asks: boolean): CommentAction[] {
  const tx = useTx();
  const { reply, sendToTeam, askLead, resolve, reopen, more = [] } = view;
  const first: CommentAction[] = [];
  if (asks && reply && view.source === "teamReview")
    first.push({ id: "reply", label: tx("Reply to the Reviewer"), run: reply });
  if (sendToTeam) first.push({ id: "send", label: tx("Send to the Team"), run: sendToTeam });
  if (!asks && askLead) first.push({ id: "ask", label: tx("Ask the Lead About This Comment"), run: askLead });
  if (resolve) first.push({ id: "resolve", label: tx("Resolve"), run: resolve });
  if (reopen) first.push({ id: "reopen", label: tx("Reopen"), run: reopen });
  const rest = [...more];
  if (view.body && !more.some((a) => a.id === "copyText"))
    rest.push({ id: "copyText", label: tx("Copy Text"), run: () => void writeClipboardText(view.body) });
  if (first.length && rest[0]) rest[0] = { ...rest[0], separatorBefore: true };
  return [...first, ...rest];
}

/**
 * A comment as a row. `onAsk` brings it to the box below, where the person answers it or asks about it;
 * without it the button answers right here. `children`: a reply box, a draft that waits.
 */
export function CommentRow({
  view,
  onAsk,
  children,
}: {
  view: CommentCardView;
  onAsk?: (what: Attached) => void;
  children?: ReactNode;
}) {
  const tx = useTx();
  const you = tx("You");
  const { source, state, tag, reply } = view;
  const actions = useRowActions(view, !!onAsk);
  const label = useSourceLabel(view);
  // Under the person's own words, what somebody else said there last is what they answer.
  const about = view.author === you ? view.replies.findLast((r) => r.author !== you) : view;
  const ask =
    onAsk && about
      ? {
          title: "Reply or Ask About It",
          run: () =>
            onAsk({
              place: "comment",
              of: view.id,
              who: about.author,
              text: about.body,
              source: DESTINATION[source],
            }),
        }
      : reply && { title: REPLY[source], tip: view.replyTip, run: reply };
  const mark = state.mark === undefined ? markOf(state.tone) : state.mark;
  return (
    <NoteRow
      id={view.id}
      label={tx`Comment by ${view.author}`}
      face={<AuthorFace author={view.author} role={view.role} source={source} size={20} />}
      who={view.author}
      whenMs={view.whenMs}
      side={
        tag && (
          <span className={styles.tag} data-tone={tag.tone}>
            <i aria-hidden="true" />
            <span>{tag.label}</span>
          </span>
        )
      }
      state={mark && { mark, label: state.label }}
      edge={mark === "bell" ? "waits" : mark === "new" ? "new" : null}
      file={view.file}
      from={{ source, label, tip: view.ref?.tip, open: view.ref?.open }}
      ask={ask}
      menu={itemsOf(actions)}
      attributes={{ "data-comment": view.id, "data-source": source }}
    >
      {view.body && (
        <div className={styles.words}>
          <Body view={view} text={view.body} id={view.id} />
        </div>
      )}
      {state.note && (
        <p className={styles.doing}>
          <CodeText>{state.note}</CodeText>
        </p>
      )}
      {view.replies.length > 0 && (
        <div className={styles.replies}>
          {view.replies.map((r) => (
            <div key={r.id} data-reply={r.id} {...mo(`note:${view.id}:${r.id}`, "row")}>
              <AuthorFace author={r.author} role={r.role} source={source} size={16} />
              <div>
                <p>
                  <strong>{r.author}</strong>
                  {r.whenMs !== null && <Time ms={r.whenMs} />}
                </p>
                <Body view={view} text={r.body} id={`${view.id}:${r.id}`} />
              </div>
            </div>
          ))}
        </div>
      )}
      {children}
    </NoteRow>
  );
}

function Time({ ms }: { ms: number }) {
  const stamp = useStamp();
  return <time>{stamp(ms)}</time>;
}

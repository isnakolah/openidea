/** A comment of a task with what the person does under it: an answer, a draft to post, own words to change. */
import clsx from "clsx";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useTx } from "@/platform/i18n";
import type { JiraAttachment, TaskComment, TaskCommentDraft, TaskDetail } from "@/platform/ipc";
import { Button, Icon, IconButton, Menu, Spinner } from "@/ui";
import { mo } from "@/ui/motion";
import { isFixed } from "../board/model";
import { dropDraft, setDraft, useFactory } from "../store";
import { attach, focusBox, rewrite, sourceOf } from "../task/activityState";
import {
  answeredIn,
  authorOf,
  canSend,
  changeDraft,
  discardDraft,
  draftPlace,
  goesToBox,
  isChecked,
  openReply,
  postDraft,
  refOf,
  saveEdit,
  sendReply,
  sendToTeam,
  setCommentBox,
  useCommentBox,
  viewOf,
  type CommentBox,
} from "./comments";
import { CommentCard, CommentRow, type CommentCardView } from "./CommentCard";
import styles from "./CommentThread.module.css";
import { MessageText, Say, TeamLine } from "./Message";
import { WrittenText } from "./MessageText";
import { useMembers } from "./people";
import { reveal } from "./reveal";
import { RoleFace } from "./RoleFace";
import { useSendKey } from "./sendKey";
import { useGrow } from "./useGrow";
import { roleOf } from "./ui";

/** The key that sends in every box sends here too; Escape leaves. */
function useBoxKeys(send: () => void, leave: () => void) {
  const sends = useSendKey();
  return (e: KeyboardEvent) => {
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      leave();
    } else if (sends(e)) {
      e.preventDefault();
      send();
    }
  };
}

/** A box that opens takes the keyboard and comes into view with its buttons. */
function useOpened(field: RefObject<HTMLTextAreaElement | null>, mode: string) {
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (el.form) reveal(el.form);
  }, [field, mode]);
}

interface BoxProps {
  detail: TaskDetail;
  comment: TaskComment;
}

interface CommentThreadProps extends BoxProps {
  /** How the comment is drawn, where that is neither a row nor, in a review, a card. */
  draw?: (view: CommentCardView, under: ReactNode) => ReactNode;
  /** Names of the people who are mentioned, by their login. */
  people?: ReadonlyMap<string, string>;
  /** The files of the ticket, for the sizes of those a comment names. */
  files?: readonly JiraAttachment[];
}

function ReplyBox({ detail, comment: c, mode }: BoxProps & { mode: "reply" | "team" }) {
  const tx = useTx();
  const members = useMembers();
  const task = detail.card.id;
  const place = draftPlace(c.id);
  const text = useFactory((s) => s.drafts[place] ?? "");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useGrow(field, text);
  useOpened(field, mode);
  const team = mode === "team";
  /** A comment of the person's own that is not there yet. */
  const fresh = !c.text;
  const checked = isChecked(detail, members);
  const close = () => setCommentBox(task, null);
  const send = async () => {
    const words = text.trim();
    if (busy || (!team && !words)) return;
    setBusy(true);
    await (team ? sendToTeam(task, c, words) : sendReply(task, c, words));
    setBusy(false);
  };
  const onKeyDown = useBoxKeys(() => void send(), close);
  const who = authorOf(answeredIn(c) ?? c, members).split(" ")[0]!;
  const placeholder = team ? tx("A note for the team (optional)") : fresh ? tx("Your comment") : tx`Reply to ${who}`;
  const hint = team
    ? tx("The team does the work and drafts the reply. You confirm it here")
    : c.source === "teamReview"
      ? tx("The Reviewer reads it at once and answers here")
      : checked
        ? tx("The team checks it first. You confirm it here before it posts")
        : tx("You confirm it here before it posts");
  return (
    <form
      className={styles.box}
      data-box={mode}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void send();
      }}
    >
      {!fresh && (
        <div className={styles.ways}>
          <button type="button" aria-pressed={!team} onClick={() => openReply(task, c, "reply")}>
            <Icon name="arrow-left" size={14} />
            {c.source === "jira"
              ? tx("Reply in Jira")
              : c.source === "pullRequest"
                ? tx("Reply on the Pull Request")
                : tx("Reply to the Reviewer")}
          </button>
          {canSend(detail, c, members) && (
            <button type="button" aria-pressed={team} onClick={() => openReply(task, c, "team")}>
              <Icon name="people" size={14} />
              {tx("Send to the Team")}
            </button>
          )}
        </div>
      )}
      <textarea
        ref={field}
        rows={2}
        value={text}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => setDraft(place, e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className={styles.end}>
        <span>{hint}</span>
        <Button size="small" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button size="small" variant="primary" type="submit" disabled={busy || (!team && !text.trim())}>
          {team ? "Send to the Team" : fresh ? "Change" : "Reply"}
        </Button>
      </div>
    </form>
  );
}

/** The person's own words, changed where they were posted. */
function EditBox({ detail, comment: c, reply }: BoxProps & { reply: string | null }) {
  const tx = useTx();
  const task = detail.card.id;
  const before = reply === null ? c.text : (c.replies.find((r) => r.id === reply)?.text ?? "");
  const place = `edit:${c.id}:${reply ?? ""}`;
  const text = useFactory((s) => s.drafts[place] ?? before);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useGrow(field, text);
  useOpened(field, "edit");
  const close = () => setCommentBox(task, null);
  const save = async () => {
    const next = text.trim();
    if (busy || !next) return;
    if (next === before.trim()) {
      dropDraft(place);
      return close();
    }
    setBusy(true);
    if (await saveEdit(task, c, reply, next)) dropDraft(place);
    setBusy(false);
  };
  const onKeyDown = useBoxKeys(() => void save(), close);
  return (
    <form
      className={styles.box}
      data-box="edit"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void save();
      }}
    >
      <textarea
        ref={field}
        rows={4}
        value={text}
        aria-label={tx("Edit your comment")}
        onChange={(e) => setDraft(place, e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className={styles.end}>
        <span>
          {c.source === "jira" ? tx("Changes your comment in Jira") : tx("Changes your comment on the pull request")}
        </span>
        <Button size="small" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button size="small" variant="primary" type="submit" disabled={busy || !text.trim()}>
          Save
        </Button>
      </div>
    </form>
  );
}

/** What stands behind the words: the Lead's check, or that somebody has the work. */
function Checked({ comment: c, draft }: { comment: TaskComment; draft: TaskCommentDraft }) {
  const tx = useTx();
  const { checked, request, by } = draft;
  if (by !== "You")
    return (
      <p className={styles.checked}>
        <Icon name="check" size={12} />
        <span>
          {c.doing && (
            <>
              <MessageText text={c.doing} />{" "}
            </>
          )}
          {c.source === "jira" ? tx("This goes to Jira as you.") : tx("This goes to the pull request as you.")}
        </span>
      </p>
    );
  if (checked)
    return (
      <p className={clsx(styles.checked, !checked.fine && styles.doubted)}>
        <Icon name={checked.fine ? "check" : "warning"} size={12} />
        <span>
          {tx("The Lead checked it:")} <MessageText text={checked.note} />
        </span>
      </p>
    );
  if (!request) return null;
  return (
    <TeamLine waits>
      {c.source === "jira"
        ? tx("The Lead is checking it. You confirm before it posts in Jira")
        : tx("The Lead is checking it. You confirm before it posts on the pull request")}
    </TeamLine>
  );
}

/** What else can be done with a draft. */
function DraftMenu({
  comment: c,
  busy,
  post,
  discard,
}: {
  comment: TaskComment;
  busy: boolean;
  post: (resolve: boolean) => void;
  discard: () => void;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <IconButton
        ref={anchor}
        icon="more-horizontal"
        size="small"
        iconSize={14}
        title="More for This Reply"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        iconColumn={false}
        placement="bottom-end"
        aria-label={tx("More for This Reply")}
        items={[
          ...(c.source === "pullRequest" && c.thread ? [{ label: "Post and Resolve", run: () => post(true) }] : []),
          { label: "Discard", danger: true, run: discard },
        ]}
      />
    </>
  );
}

/** Post, change or discard what waits. */
function Decide({
  detail,
  comment: c,
  draft,
  boxBelow = false,
}: BoxProps & { draft: TaskCommentDraft; boxBelow?: boolean }) {
  const tx = useTx();
  const task = detail.card.id;
  const [asked, setAsked] = useState(false);
  const jira = c.source === "jira" ? refOf(detail, "jira") : null;
  const busy = asked || draft.postingMs !== null;
  const run = async (what: () => Promise<unknown>) => {
    setAsked(true);
    await what();
    setAsked(false);
  };
  const post = (resolve: boolean) => void run(() => postDraft(task, c, resolve));
  const discard = async () => {
    const gone = await discardDraft(task, c, (words) => rewrite(task, sourceOf(c), words));
    // A comment of the person's own goes with its words; the box it was written in has the keyboard then.
    if (gone && !c.text) focusBox(task);
  };
  return (
    <>
      {draft.failed && !busy && (
        <p className={clsx(styles.checked, styles.failed)} role="alert">
          <Icon name="error" size={12} />
          <span>{tx`It was not posted: ${draft.failed}`}</span>
        </p>
      )}
      <div className={styles.decide}>
        <Button size="small" variant="primary" disabled={busy} onClick={() => post(false)}>
          {jira ? tx`Post in ${jira.label}` : c.source === "jira" ? tx("Post in Jira") : tx("Post on the Pull Request")}
        </Button>
        <Button
          size="small"
          variant="ghost"
          disabled={busy}
          title={
            boxBelow && goesToBox(c)
              ? "Put it in the box below to change it"
              : "Change the words before they are posted"
          }
          onClick={() => changeDraft(task, c)}
        >
          Edit First
        </Button>
        <DraftMenu comment={c} busy={busy} post={post} discard={() => void run(discard)} />
        {busy && <Spinner size={14} />}
      </div>
    </>
  );
}

function Pending({ detail, comment, draft, boxBelow }: BoxProps & { draft: TaskCommentDraft; boxBelow: boolean }) {
  const tx = useTx();
  const members = useMembers();
  const mine = draft.by === "You";
  const by = authorOf({ author: draft.by, role: draft.role }, members);
  const to = authorOf(answeredIn(comment) ?? comment, members);
  const ref = refOf(detail, comment.source)?.label;
  const title =
    ref === undefined
      ? tx`Reply drafted for ${to}`
      : comment.source === "jira"
        ? tx`Reply drafted for ${to}, in ${ref}`
        : tx`Reply drafted for ${to}, on pull request ${ref}`;
  return (
    <section
      className={styles.pending}
      data-draft
      aria-label={tx("Not posted yet")}
      {...mo(`draft:${draft.id}`, "fold")}
    >
      <header>
        <Icon
          name={comment.source === "jira" ? "ticket" : "toolwindow-pull-requests"}
          size={14}
          className={comment.source === "jira" ? styles.jira : styles.pullRequest}
        />
        <b>{mine ? tx("Your reply") : title}</b>
        {!mine && <RoleFace role={draft.role ?? roleOf(draft.by)} size={16} title={by} />}
        <span>{tx("not posted yet")}</span>
      </header>
      <WrittenText text={draft.text} />
      <Checked comment={comment} draft={draft} />
      <Decide detail={detail} comment={comment} draft={draft} boxBelow={boxBelow} />
    </section>
  );
}

/** A comment the person wrote for Jira or the pull request that is not there yet. */
function Fresh({ detail, comment: c, draft, box }: BoxProps & { draft: TaskCommentDraft; box: CommentBox | null }) {
  const tx = useTx();
  const { checked } = draft;
  const ask = box ? (
    <ReplyBox detail={detail} comment={c} mode="reply" />
  ) : (
    <Decide detail={detail} comment={c} draft={draft} />
  );
  return (
    <>
      <Say author="You" atMs={draft.atMs} side={c.source === "jira" ? tx("for Jira") : tx("for the pull request")}>
        <WrittenText text={draft.text} />
        {!checked && <Checked comment={c} draft={draft} />}
        {!checked && ask}
      </Say>
      {checked && (
        <Say author="Lead" atMs={null} tone="soft">
          <p className={styles.found}>
            {checked.fine ? tx("Nothing in it is wrong. Post it as written?") : <MessageText text={checked.note} />}
          </p>
          {ask}
        </Say>
      )}
    </>
  );
}

/** Focus stays on the comment when what had it goes away. */
function useKept(open: unknown) {
  const root = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  useEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const el = root.current;
    const draft = el?.querySelector("[data-draft]");
    if (draft) reveal(draft);
    if (!el || el.contains(document.activeElement) || document.activeElement !== document.body) return;
    const next = ["[data-draft] button", "[data-action='reply']", "footer button", "article button"];
    const found = next.flatMap((s) => el.querySelector<HTMLElement>(s) ?? []);
    found[0]?.focus({ preventScroll: true });
  }, [open]);
  return root;
}

export function CommentThread({ detail, comment: c, draw, people, files }: CommentThreadProps) {
  // What `viewOf` writes follows the language.
  useTx();
  const members = useMembers();
  const reading = useFactory((s) => s.factory != null && isFixed(s.factory));
  const box = useCommentBox((s) => {
    const open = s.boxes[detail.card.id];
    return open?.comment === c.id ? open : null;
  });
  const { draft } = c;
  const root = useKept(`${box?.mode ?? ""}:${draft?.id ?? ""}:${c.thread ?? ""}`);
  let under: ReactNode = null;
  if (box?.mode === "edit") under = <EditBox detail={detail} comment={c} reply={box.reply} />;
  else if (box) under = <ReplyBox detail={detail} comment={c} mode={box.mode} />;
  // Only a page with its activity has a box below.
  else if (draft && !reading)
    under = <Pending detail={detail} comment={c} draft={draft} boxBelow={!draw && !detail.review} />;
  const view: CommentCardView = {
    ...viewOf(detail, c, members, box !== null, reading),
    people,
    files: c.source === "jira" ? files : undefined,
  };
  const shown = () => {
    if (draw) return draw(view, under);
    // A review has no box below that a comment could be brought to.
    if (detail.review) return <CommentCard view={view}>{under}</CommentCard>;
    const task = detail.card.id;
    return (
      <CommentRow view={view} onAsk={reading ? undefined : (what) => attach(task, what)}>
        {under}
      </CommentRow>
    );
  };
  return (
    <div ref={root} className={styles.thread} data-comment-thread>
      {!c.text && draft ? <Fresh detail={detail} comment={c} draft={draft} box={box} /> : shown()}
    </div>
  );
}

/** The Design comments tool window: threads of the page on the canvas, or of every page. */
import { useEffect, useRef } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignComment } from "@/platform/ipc";
import { EmptyState, IconButton, Menu, SegmentedControl, type MenuItem } from "@/ui";
import { personLabel } from "../shared/ui";
import { useFactory } from "../store";
import { Composer } from "./Composer";
import { byState, commentsOn, isHeldByOther, isOpen, stepComment, WHOLE_BOOK } from "./model";
import { Thread, usePlace } from "./Thread";
import {
  newCommentDraft,
  openComment,
  pageOf,
  replyDraft,
  sendComment,
  sendReply,
  useDesign,
  wantBook,
  writeAt,
} from "./state";
import { useState } from "react";
import styles from "./Comments.module.css";

export const COMMENTS_WINDOW = "factory-design-comments";
const NONE: DesignComment[] = [];

export function CommentsActions() {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const filter = useRef<HTMLButtonElement>(null);
  const book = useDesign((s) => s.book);
  const author = useDesign((s) => s.author);
  const authors = [...new Set(book?.comments.flatMap((c) => c.messages.map((m) => m.author)))].sort();
  const items: MenuItem[] = [
    { label: "Everyone", checked: author === null, run: () => useDesign.setState({ author: null }) },
    ...authors.map((a): MenuItem => ({
      label: a === "You" ? tx("You") : personLabel(a),
      verbatim: true,
      checked: author === a,
      run: () => useDesign.setState({ author: a }),
    })),
  ];
  const step = (by: 1 | -1) => {
    const s = useDesign.getState();
    const next = stepComment(s.book ? commentsOn(s.book, pageOf(s)) : NONE, s.comment, by);
    if (next) openComment(next.id);
  };
  return (
    <>
      <IconButton icon="chevron-up" title="Previous Comment" shortcut="⇧N" onClick={() => step(-1)} />
      <IconButton icon="chevron-down" title="Next Comment" shortcut="N" onClick={() => step(1)} />
      <IconButton
        ref={filter}
        icon="filter"
        title="Filter Comments by Person"
        aria-haspopup="menu"
        pressed={author !== null}
        onClick={() => setOpen(true)}
      />
      <Menu open={open} onClose={() => setOpen(false)} anchor={filter} placement="bottom-end" items={items} />
    </>
  );
}

export function CommentsPanel() {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  const error = useDesign((s) => s.error);
  const page = useDesign(pageOf);
  const filter = useDesign((s) => s.filter);
  const author = useDesign((s) => s.author);
  const current = useDesign((s) => s.comment);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    wantBook();
    useDesign.setState({ commentsShown: true });
    return () => useDesign.setState({ commentsShown: false });
  }, []);
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }, [current, filter]);
  if (!book) return error ? <EmptyState title={tx("The design book could not be read")}>{error}</EmptyState> : null;

  const here = commentsOn(book, page);
  const open = here.filter(isOpen);
  const resolved = here.filter((c) => !isOpen(c));
  // A resolved comment closes the list of open ones: what was just settled stays in reach.
  const shown = (filter === "all" ? book.comments : filter === "resolved" ? resolved : [...open, ...resolved.slice(-1)])
    .filter((c) => author === null || c.messages.some((m) => m.author === author))
    .sort(byState);
  const titles = new Map(book.pages.map((p) => [p.id, p.title]));
  return (
    <div className={styles.panel}>
      <div className={styles.filters}>
        <SegmentedControl
          aria-label="Which comments to show"
          value={filter}
          options={[
            { value: "open", label: tx`Open · ${open.length}` },
            { value: "resolved", label: tx`Resolved · ${resolved.length}` },
            { value: "all", label: tx`All pages · ${book.comments.length}` },
          ]}
          onChange={(filter) => useDesign.setState({ filter })}
        />
      </div>
      <div ref={list} className={styles.threads}>
        {shown.map((c) => (
          <Thread
            key={c.id}
            comment={c}
            page={filter === "all" ? (titles.get(c.page) ?? tx("Design book")) : undefined}
          />
        ))}
        {!shown.length && (
          <EmptyState title={tx("No comments")}>
            {tx("Choose Comment under the canvas and click a design, or write below.")}
          </EmptyState>
        )}
      </div>
      <Foot page={page} />
    </div>
  );
}

/** Writes to the open comment, else a new one on the selected frame or the page. */
function Foot({ page }: { page: string }) {
  const tx = useTx();
  const thread = useDesign((s) => s.book?.comments.find((c) => c.id === s.comment && c.state !== "resolved"));
  const selected = useDesign((s) => s.selection[0]);
  const writing = useDesign((s) => (s.writing?.page === page ? s.writing : null));
  const on = thread ? thread.frame : writing ? writing.frame : (selected ?? null);
  const frame = useDesign((s) => s.book?.frames.find((f) => f.id === on));
  const target = { page, frame: thread || page === WHOLE_BOOK ? on : (frame?.id ?? null) };
  const place = usePlace(target);
  const members = useFactory((s) => s.factory?.members);
  const holder = frame && isHeldByOther(frame) ? frame.holder! : null;
  const to = holder
    ? personLabel(
        holder,
        members?.find((m) => m.name === holder),
      )
    : tx("Designers");
  return (
    <div className={styles.foot}>
      <Composer
        key={thread?.id ?? page}
        place={thread ? replyDraft(thread.id) : newCommentDraft(page)}
        label={thread ? tx`Reply to comment ${thread.number}` : tx`Comment on ${place}`}
        placeholder={
          thread ? tx`Reply to comment ${thread.number}` : tx("Comment on this frame, or click anywhere on the canvas.")
        }
        to={
          <div className={styles.to}>
            {tx("To")}{" "}
            <span>
              <b>{to}</b> · {place}
            </span>
          </div>
        }
        onSend={(text) => {
          if (thread) return sendReply(thread.id, text);
          if (!useDesign.getState().writing)
            writeAt(page, { frame: target.frame, x: target.frame ? 0.5 : 0, y: target.frame ? 0.5 : 0 });
          return sendComment(text);
        }}
      />
    </div>
  );
}

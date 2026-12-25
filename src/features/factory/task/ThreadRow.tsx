/**
 * What people wrote on a pull request of the ticket, with the way to answer them there: the box of the page writes to
 * the ticket or the team.
 */
import { useEffect, useRef, useState } from "react";
import { tx, useTx } from "@/platform/i18n";
import { call, commands, type AdoThread, type WorkHost } from "@/platform/ipc";
import { Button } from "@/ui";
import { CommentRow, type CommentCardView } from "../shared/CommentCard";
import { draftPlace } from "../shared/comments";
import { worded } from "../shared/hostWords";
import { useSendKey, useSendKeyName } from "../shared/sendKey";
import { useGrow } from "../shared/useGrow";
import { setDraft, useFactory } from "../store";
import { lostFocus } from "./review";
import styles from "./ThreadRow.module.css";

const why = (e: unknown) => worded(e instanceof Error ? e.message : String(e));

export interface ThreadOf {
  view: CommentCardView;
  /** Posts on the pull request, as the person. */
  answer: (text: string) => Promise<void>;
}

/** "https://github.com/example/orders/pull/36#discussion_r501"; an Enterprise server has its own name. */
const ON_GITHUB = /^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/\d+(?:#discussion_r(\d+))?/;

/** GitHub has threads only on lines: elsewhere an answer is one more comment on the pull request. */
export async function answerThread(host: WorkHost, pr: number, thread: AdoThread, text: string): Promise<void> {
  if (host !== "gitHub") return void (await call(commands.adoThreadReply(null, pr, thread.id, text)));
  const [, server, repo, comment] = ON_GITHUB.exec(thread.webUrl) ?? [];
  if (!server || !repo) throw new Error(tx("The address of this comment could not be read."));
  const endpoint = comment
    ? `repos/${repo}/pulls/${pr}/comments/${comment}/replies`
    : `repos/${repo}/issues/${pr}/comments`;
  const at = server === "github.com" ? null : server;
  const body = JSON.stringify({ body: text });
  await call(commands.ghApi(null, { method: "POST", endpoint, body, paginate: false, host: at }));
}

export function ThreadRow({
  of: { view, answer },
  onPosted,
}: {
  of: ThreadOf;
  /** Left out where the factory only shows its record: then nobody answers from here. */
  onPosted?: () => void;
}) {
  const [replying, setReplying] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !replying) {
      const back = box.current?.querySelector<HTMLElement>("[data-action='reply']") ?? null;
      if (lostFocus(back)) back?.focus({ preventScroll: true });
    }
    was.current = replying;
  }, [replying]);
  return (
    <div ref={box}>
      <CommentRow view={onPosted ? { ...view, reply: () => setReplying(true) } : view}>
        {replying && (
          <Reply
            place={draftPlace(view.id)}
            onClose={() => setReplying(false)}
            send={async (text) => {
              await answer(text);
              onPosted?.();
            }}
          />
        )}
      </CommentRow>
    </div>
  );
}

/** It is posted with the person's own sign-in, and only by them. What is not sent yet waits at `place`. */
function Reply({
  place,
  send,
  onClose,
}: {
  place: string;
  send: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const tx = useTx();
  const sends = useSendKey();
  const sendKey = useSendKeyName();
  const field = useRef<HTMLTextAreaElement>(null);
  const text = useFactory((s) => s.drafts[place] ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => field.current?.focus(), []);
  useGrow(field, text);
  const submit = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      await send(text.trim());
      setDraft(place, "");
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
        onChange={(e) => setDraft(place, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.nativeEvent.isComposing) {
            e.preventDefault();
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

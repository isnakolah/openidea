/** What was said about the review on this board, and the box that writes to the Reviewer or on the pull request. */
import { useId, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { Message, PullRequestReview } from "@/platform/ipc";
import { Icon, IconButton, Menu } from "@/ui";
import { when } from "../shared/format";
import { postOnPullRequest } from "../shared/comments";
import { MessageText } from "../shared/MessageText";
import { RoleFace } from "../shared/RoleFace";
import { personLabel } from "../shared/ui";
import { act, setDraft, useFactory } from "../store";
import styles from "./ReviewPage.module.css";

/** Who the box writes to; the person sees where it goes, not the name in front. */
const TO_REVIEWER = "@Reviewer ";

export function ReviewTalk({ messages }: { messages: readonly Message[] }) {
  const tx = useTx();
  const title = useId();
  const members = useFactory((s) => s.factory?.members);
  // The factory's request to the Reviewer is how it works, not something that happened.
  const shown = messages.filter((m) => !(m.author === "Factory" && m.kind === "handoff"));
  if (!shown.length) return null;
  return (
    <section className={styles.section} aria-labelledby={title}>
      <header>
        <h2 id={title}>{tx("Activity")}</h2>
      </header>
      <ol className={styles.talk}>
        {shown.map((m) => {
          if (m.author === "Factory")
            return (
              <li key={m.id} className={styles.event}>
                <Icon name="code-link" size={12} />
                <div>
                  <MessageText text={m.text} />
                </div>
              </li>
            );
          const you = m.author === "You";
          const member = members?.find((x) => x.name === m.author);
          return (
            <li key={m.id} className={styles.said}>
              <RoleFace role={you ? "person" : (member?.role ?? "reviewer")} size={18} />
              <div>
                <p>
                  <b>{you ? tx("You") : personLabel(m.author, member)}</b> <time>{when(m.atMs)}</time>
                </p>
                <MessageText text={you && m.text.startsWith(TO_REVIEWER) ? m.text.slice(TO_REVIEWER.length) : m.text} />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function ReviewCompose({ task, review }: { task: number; review: PullRequestReview }) {
  const tx = useTx();
  const place = `review:${task}`;
  const text = useFactory((s) => s.drafts[place] ?? "");
  const reviewer = useFactory(
    (s) => s.factory?.members.some((m) => m.role === "reviewer" && m.state !== "gone") ?? false,
  );
  const [picked, setPicked] = useState<"reviewer" | "pullRequest">("reviewer");
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const to = reviewer ? picked : "pullRequest";
  const { id } = review;
  const hint =
    to === "reviewer" ? tx("Goes to the Reviewer. Nothing is posted") : tx("Posts on the pull request as you");
  const placeholder =
    to === "reviewer" ? tx("Ask the Reviewer about this pull request") : tx`Comment on pull request ${id}`;
  const send = async () => {
    const said = text.trim();
    if (!said || sending) return;
    setSending(true);
    const sent =
      to === "reviewer"
        ? await act({ type: "post", task, text: `${TO_REVIEWER}${said}`, replyTo: null, proof: [], pin: null })
        : await postOnPullRequest(task, said);
    setSending(false);
    if (sent) setDraft(place, "");
    field.current?.focus();
  };
  const choose = (next: typeof picked) => () => {
    setPicked(next);
    requestAnimationFrame(() => field.current?.focus());
  };
  return (
    <div className={styles.compose}>
      <textarea
        ref={field}
        rows={2}
        value={text}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => setDraft(place, e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void send();
        }}
      />
      <div>
        <button
          ref={anchor}
          type="button"
          className={styles.where}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={tx("Where this comment goes")}
          disabled={!reviewer}
          onClick={() => setOpen(!open)}
        >
          {to === "reviewer" ? tx("Reviewer") : tx`PR ${id}`}
          <Icon name="chevron-down" size={12} />
        </button>
        <Menu
          open={open}
          onClose={() => setOpen(false)}
          anchor={anchor}
          placement="top-start"
          aria-label={tx("Where this comment goes")}
          items={[
            { label: "The Reviewer, Here", checked: to === "reviewer", run: choose("reviewer") },
            { label: tx`Pull Request ${id}`, checked: to === "pullRequest", run: choose("pullRequest") },
          ]}
        />
        <small>{hint}</small>
        <span className={styles.grow} />
        <IconButton icon="arrow-up" title="Send" disabled={!text.trim() || sending} onClick={() => void send()} />
      </div>
    </div>
  );
}

/** The comments pinned on the game: what was said, what was answered, and the drafts to send together. */
import { useState } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Message } from "@/platform/ipc";
import { Button, EmptyState, Icon, Input, Kbd, SegmentedControl } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { changeDraft, draftCount, removeDraft, sendDrafts, setReply, useComments } from "./comments";
import { timeOf } from "./model";
import { clockOf, Tag } from "./parts";
import { isOpen, pinned, type DraftPin, type PinnedMessage } from "./pins";
import { lastRound } from "./place";
import { act, errorText, usePlace } from "./source";
import styles from "./Pins.module.css";

export function PinsWindow() {
  const tx = useTx();
  const { detail, task } = usePlace();
  const { drafts, replies, sending } = useComments();
  const [shown, setShown] = useState<"open" | "resolved">("open");
  const all = pinned(detail?.messages ?? []);
  const open = all.filter(isOpen);
  const resolved = all.filter((m) => !isOpen(m));
  const count = draftCount({ drafts, replies });
  const round = detail && lastRound(detail);
  const builder = detail?.people.find((m) => m.role === "builder" && m.state !== "gone");
  return (
    <div
      className={styles.window}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        void sendDrafts();
      }}
    >
      <div className={styles.filter}>
        <SegmentedControl
          aria-label="Which Comments to Show"
          value={shown}
          options={[
            { value: "open", label: tx`Open · ${open.length + drafts.length}` },
            { value: "resolved", label: tx`Resolved · ${resolved.length}` },
          ]}
          onChange={setShown}
        />
      </div>
      <div className={styles.list}>
        {shown === "open" && detail && round && round.number > 1 && round.readyMs === null && (
          <section className={styles.round}>
            <h3>
              <Icon name="restart" size={14} /> {tx`Round ${round.number} of #${detail.card.id} ${detail.card.title}`}
            </h3>
            <p>
              {tx`Your first comment started this round at ${clockOf(round.askedMs)}. What you send now joins it. No new task was made.`}
            </p>
            <Button
              size="small"
              variant="ghost"
              onClick={() => void executeAction("factory.task.open", { task: detail.card.id })}
            >
              {tx`Open Round ${round.number}`}
            </Button>
          </section>
        )}
        {(shown === "open" ? open : resolved).map((m, i) => (
          <SentPin key={m.id} message={m} number={i + 1} />
        ))}
        {shown === "open" && drafts.map((d, i) => <Draft key={d.id} draft={d} number={open.length + i + 1} />)}
        {(shown === "open" ? open.length + drafts.length : resolved.length) === 0 && (
          <EmptyState
            title={shown === "open" ? tx("No comments") : tx("Nothing is resolved yet")}
            actions={
              shown === "open" && (
                <Button size="small" icon="comment-pin" onClick={() => void executeAction("game.pin")}>
                  {tx("Pin a Comment")}
                </Button>
              )
            }
          />
        )}
      </div>
      {count > 0 && (
        <footer className={styles.footer}>
          <span>
            {task === null
              ? tx("Open the game from a task to send comments: they go to who builds it.")
              : builder
                ? tx`${builder.label} reads them at the next step.`
                : tx("Whoever takes the task reads them first.")}
          </span>
          <Button size="small" variant="primary" disabled={task === null || sending} onClick={() => void sendDrafts()}>
            {count === 1 ? tx("Send 1 Draft") : tx`Send ${count} Drafts`}{" "}
            <Kbd binding="Meta+Enter" className={styles.key} />
          </Button>
        </footer>
      )}
    </div>
  );
}

/** "Pin on the score · Version 3 · 0:12". */
function useWhere() {
  const tx = useTx();
  return (target: string | null, version: number | null, momentMs: number | null) =>
    [
      target ? tx`Pin on ${target}` : tx("Pin on the picture"),
      ...(version === null ? [] : [tx`Version ${version}`]),
      ...(momentMs === null ? [] : [timeOf(momentMs)]),
    ].join(" · ");
}

function Card({ id, number, children }: { id: string; number: number; children: React.ReactNode }) {
  const tx = useTx();
  const on = useComments((s) => s.selected === id);
  return (
    <section className={clsx(styles.card, on && styles.cardOn)} aria-label={tx`Comment ${number}`}>
      <button
        type="button"
        className={styles.number}
        aria-label={tx`Show comment ${number} on the picture`}
        onClick={() => useComments.setState({ selected: id, editing: false })}
      >
        {number}
      </button>
      <div className={styles.body}>{children}</div>
    </section>
  );
}

const say = (title: string) => (e: unknown) => notifications().notify({ level: "error", title, body: errorText(e) });

function CriterionButton({ text, message }: { text: string; message: string | null }) {
  const tx = useTx();
  const { task, detail } = usePlace();
  if (task === null || !text.trim() || detail?.checks.some((c) => c.text === text.trim())) return null;
  return (
    <Button
      size="small"
      variant="ghost"
      title={tx("Every later version must pass it")}
      onClick={() =>
        void act({ type: "addCriterion", task, text: text.trim(), message }).catch(
          say(tx("The criterion was not added")),
        )
      }
    >
      {tx("Add as Criterion")}
    </Button>
  );
}

function SentPin({ message, number }: { message: PinnedMessage; number: number }) {
  const tx = useTx();
  const where = useWhere();
  const { detail } = usePlace();
  const reply = useComments((s) => s.replies.find((r) => r.to === message.id));
  const [writing, setWriting] = useState(false);
  const answers = (detail?.messages ?? []).filter((m) => m.replyTo === message.id);
  const name = (m: Message) =>
    m.author === "You" ? tx("You") : (detail?.people.find((p) => p.name === m.author)?.label ?? m.author);
  const { pin } = message;
  return (
    <Card id={message.id} number={number}>
      <header>
        <span>{where(pin.target, pin.version, pin.momentMs)}</span>
        {pin.state === "answered" && <Tag tone="accent">{tx("Answered")}</Tag>}
      </header>
      <p>{message.text}</p>
      {answers.map((m) => (
        <p key={m.id} className={styles.reply}>
          <b>{name(m)}</b> <time>{clockOf(m.atMs)}</time>
          <br />
          {m.text}
        </p>
      ))}
      {reply && !writing && (
        <p className={styles.reply}>
          <b>{tx("You")}</b> <Tag tone="draft">{tx("Draft")}</Tag>
          <br />
          {reply.text}
        </p>
      )}
      {writing && (
        <Input
          autoFocus
          value={reply?.text ?? ""}
          aria-label={tx("Reply")}
          onChange={(e) => setReply(message.id, e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setReply(message.id, null);
            if (e.key === "Escape" || (e.key === "Enter" && !e.metaKey && !e.ctrlKey)) setWriting(false);
          }}
          onBlur={() => setWriting(false)}
        />
      )}
      {isOpen(message) && (
        <div className={styles.actions}>
          <Button size="small" variant="ghost" onClick={() => setWriting(true)}>
            {tx("Reply")}
          </Button>
          <Button
            size="small"
            variant="ghost"
            onClick={() =>
              void act({ type: "resolvePin", message: message.id }).catch(say(tx("The comment was not resolved")))
            }
          >
            {tx("Resolve")}
          </Button>
          <CriterionButton text={message.text} message={message.id} />
        </div>
      )}
    </Card>
  );
}

function Draft({ draft, number }: { draft: DraftPin; number: number }) {
  const tx = useTx();
  const where = useWhere();
  return (
    <Card id={draft.id} number={number}>
      <header>
        <span>{where(draft.target, draft.version, draft.momentMs)}</span>
        <Tag tone="draft">{tx("Draft")}</Tag>
      </header>
      <Input
        variant="bare"
        value={draft.text}
        aria-label={tx`Comment ${number}`}
        placeholder={tx("What should change here?")}
        onChange={(e) => changeDraft(draft.id, { text: e.currentTarget.value })}
      />
      <div className={styles.actions}>
        <Button size="small" variant="ghost" onClick={() => removeDraft(draft.id)}>
          {tx("Remove")}
        </Button>
        <CriterionButton text={draft.text} message={null} />
      </div>
    </Card>
  );
}

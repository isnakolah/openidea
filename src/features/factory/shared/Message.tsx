/** A message as it was written, for the record: its words, what became of a request, and what it carries. */
import clsx from "clsx";
import { memo, useContext, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { useTx } from "@/platform/i18n";
import {
  type Decision,
  type Delivery,
  type DeliveryState,
  type Grant,
  type GrantState,
  type LeadChange,
  type Member,
  type Message,
  type Proof,
  type ProofKind,
  type TaskDetail,
} from "@/platform/ipc";
import { Button, Icon, IconButton, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import { act, useFactory } from "../store";
import { clock, duration, useNow, when } from "./format";
import { proofFailed, proofInFull, proofName, proofResult } from "./proof-name";
import { linkTo } from "./mentions";
import styles from "./Message.module.css";
import { oneLine } from "./message-blocks";
import { MessageBody, MessageText, People, WrittenAt } from "./MessageText";
import { ChangeRows, SizeTag, stateWord, Tag, TaskRef, voiceOf, type Tone } from "./ui";
import { inOneVoice } from "./voice";

export { MessageText } from "./MessageText";

const NO_MEMBERS: readonly Member[] = [];

function useLabel(): (name: string) => string {
  const here = useContext(People);
  const all = useFactory((s) => s.factory?.members ?? NO_MEMBERS);
  const tx = useTx();
  return (name) => tx(voiceOf(name, here.find((m) => m.name === name) ?? all.find((m) => m.name === name)));
}

/** Today's time alone; an older one with its day. */
export function useStamp(): (ms: number) => string {
  const now = useNow();
  return (ms) => {
    if (new Date(ms).toDateString() === new Date(now).toDateString()) return clock(ms);
    const text = when(ms);
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
}

// ------------------------------------------------------------------------------------- delivery

const DELIVERY: Record<DeliveryState, { icon: string; word: string; look?: string }> = {
  queued: { icon: "clock", word: "Queued", look: styles.waiting },
  pickedUp: { icon: "step-active", word: "Picked up", look: styles.going },
  answered: { icon: "check", word: "Answered", look: styles.good },
  blocked: { icon: "warning", word: "Blocked", look: styles.bad },
  passedOn: { icon: "arrow-right", word: "Passed on" },
  forInformation: { icon: "eye", word: "For information" },
  notDelivered: { icon: "warning", word: "Not delivered", look: styles.bad },
};

/** What became of a request to one person; the same line for its whole life. */
export function DeliveryLine({ delivery }: { delivery: Delivery }) {
  const tx = useTx();
  const stamp = useStamp();
  const label = useLabel();
  const { icon, word, look } = DELIVERY[delivery.state];
  const who = delivery.member ?? delivery.to;
  const { answer } = delivery;
  return (
    <div className={clsx(styles.delivery, look)} role="status" data-delivery={delivery.state}>
      <Icon name="arrow-right" size={12} />
      <span>{label(who)}</span>
      <Icon name={icon} size={12} className={styles.deliveryIcon} />
      {answer ? (
        <button
          type="button"
          className={styles.word}
          onClick={() => void executeAction("factory.task.showMessage", { message: answer })}
          {...tooltipAttrs("Show the answer")}
        >
          {tx(word)}
        </button>
      ) : (
        <b>{tx(word)}</b>
      )}
      <span>
        {stamp(delivery.atMs)}
        {delivery.reason && (
          <>
            {" · "}
            <MessageText text={delivery.reason} />
          </>
        )}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------------------------- proof

const PROOF_ICON: Record<ProofKind, string> = {
  recording: "run",
  screenshot: "image",
  measurement: "counters",
  log: "text-lines",
  diff: "diff",
  request: "api-flow",
  transcript: "list",
  file: "document",
};

/** A small framed button with a picture place, a name and a line about it. */
export function Attachment({
  icon,
  title,
  detail,
  full,
  onOpen,
  disabled,
}: {
  icon: string;
  title: string;
  detail?: string;
  /** All of a shortened title. */
  full?: string;
  onOpen: () => void;
  disabled?: string;
}) {
  return (
    <button
      type="button"
      className={styles.attachment}
      onClick={onOpen}
      disabled={!!disabled}
      {...tooltipAttrs(disabled ?? full)}
    >
      <span className={styles.thumb}>
        <Icon name={icon} size={14} />
      </span>
      <span className={styles.attachmentText}>
        <span>{title}</span>
        {(disabled ?? detail) && <small>{disabled ?? detail}</small>}
      </span>
    </button>
  );
}

const momentOf = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** Recorded evidence; opens at the moment that matters. */
export function ProofChip({ proof }: { proof: Proof }) {
  const tx = useTx();
  const detail = [proofResult(proof), proof.momentMs === null ? null : tx`from ${momentOf(proof.momentMs)}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <Attachment
      icon={PROOF_ICON[proof.kind]}
      title={proofName(proof)}
      full={proofInFull(proof)}
      detail={detail}
      disabled={proof.available ? undefined : tx("No longer on this machine")}
      onOpen={() => void executeAction("factory.task.proof", { proof })}
    />
  );
}

/** The same in one line of text height, for lists. */
export function ProofTag({ proof }: { proof: Proof }) {
  const tx = useTx();
  const result = proof.kind === "screenshot" ? "" : proofResult(proof);
  return (
    <button
      type="button"
      className={clsx(styles.proofTag, proofFailed(proof) && styles.proofTagFailed)}
      disabled={!proof.available}
      onClick={() => void executeAction("factory.task.proof", { proof })}
      {...tooltipAttrs(proof.available ? proofInFull(proof) : tx("No longer on this machine"))}
    >
      <Icon name={PROOF_ICON[proof.kind]} size={12} />
      <span>{proofName(proof)}</span>
      {result && <small>{result}</small>}
    </button>
  );
}

// ------------------------------------------------------------------------------------- access

interface Access {
  look?: string;
  tone: Tone;
  word: string;
  /** The word of a line under the message that changed it. */
  line: string;
  icon: "lock" | "unlock" | "clock";
}

const ACCESS: Record<GrantState, Access> = {
  waiting: { look: styles.asked, tone: "warning", word: "Asked", line: "Access asked for", icon: "clock" },
  escalated: { look: styles.asked, tone: "warning", word: "Waits for you", line: "Passed on to you", icon: "clock" },
  active: { look: styles.open, tone: "success", word: "Open", line: "Access granted", icon: "unlock" },
  used: { look: styles.open, tone: "success", word: "Open", line: "Access granted", icon: "unlock" },
  ended: { tone: "quiet", word: "Ended", line: "Access ended", icon: "lock" },
  denied: { look: styles.refused, tone: "danger", word: "Declined", line: "Access declined", icon: "lock" },
  revoked: { look: styles.refused, tone: "danger", word: "Revoked", line: "Access revoked", icon: "lock" },
};

type StepTone = "asked" | "good" | "bad" | "ended" | "later";
interface AccessStep {
  word: string;
  tone: StepTone;
  atMs: number | null;
  text: string;
}

function useAccessSteps(grant: Grant): AccessStep[] {
  const tx = useTx();
  const label = useLabel();
  const by = grant.answeredBy ? label(grant.answeredBy) : tx("the Lead");
  const steps: AccessStep[] = [{ word: "Asked", tone: "asked", atMs: grant.askedMs, text: grant.why }];
  if (grant.state === "escalated")
    steps.push({
      word: "Passed on",
      tone: "asked",
      atMs: grant.answeredMs,
      text: grant.note ?? tx("To you. You kept this for yourself."),
    });
  else if (grant.state === "denied")
    steps.push({
      word: "Declined",
      tone: "bad",
      atMs: grant.answeredMs,
      text: grant.note ? tx`By ${by}: ${grant.note}` : tx`By ${by}.`,
    });
  else if (grant.answeredMs !== null)
    steps.push({
      word: grant.note ? "Narrowed" : "Granted",
      tone: "good",
      atMs: grant.answeredMs,
      text: grant.note ? tx`By ${by}: ${grant.note}` : tx`By ${by}, ${grant.until}.`,
    });
  if (grant.state === "active" || grant.state === "used")
    steps.push({ word: "Ends", tone: "later", atMs: null, text: grant.until });
  else if (grant.state === "ended")
    steps.push({
      word: "Ended",
      tone: "ended",
      atMs: grant.endedMs,
      text:
        grant.endedMs !== null && grant.answeredMs !== null
          ? tx`After ${duration(grant.endedMs - grant.answeredMs)}.`
          : grant.until,
    });
  else if (grant.state === "revoked")
    steps.push({ word: "Revoked", tone: "bad", atMs: grant.endedMs, text: tx("Before its time.") });
  return steps;
}

/** Access a worker asked for: one record for its whole life, in the colour of its state. */
export function AccessRecord({ grant, compact }: { grant: Grant; compact?: boolean }) {
  const tx = useTx();
  const stamp = useStamp();
  const label = useLabel();
  const steps = useAccessSteps(grant);
  const { look, tone, word, icon } = ACCESS[grant.state];
  return (
    <section className={clsx(styles.access, look)} aria-label={tx`Extra access: ${tx(word)}`} data-access={grant.state}>
      <header>
        <Icon name={icon} size={14} />
        <b>{tx("Extra access")}</b>
        <span className={styles.who}>
          {label(grant.by)} · #{grant.task}
        </span>
        <Tag tone={tone}>{tx(word)}</Tag>
      </header>
      <div className={styles.scope}>
        <span>{tx(grant.action)}</span>
        <code {...tooltipAttrs(grant.target, undefined, true)}>{grant.target}</code>
      </div>
      <ol className={compact ? styles.stepsLine : styles.steps}>
        {steps.map((s) => (
          <li key={s.word} data-tone={s.tone} {...(compact ? tooltipAttrs(s.text, undefined, true) : undefined)}>
            <i aria-hidden="true" />
            <b>{tx(s.word)}</b>
            <time>{s.atMs === null ? "" : stamp(s.atMs)}</time>
            {!compact && (
              <span>
                <MessageText text={s.text} />
              </span>
            )}
          </li>
        ))}
      </ol>
      {(grant.used || grant.state === "denied") && (
        <footer>
          <span>{grant.used ?? tx("Nothing was given.")}</span>
          {grant.used && (
            <button
              type="button"
              className={styles.link}
              onClick={() => void executeAction("factory.task.changes", { task: grant.task, grant: grant.id })}
            >
              {tx("Show Changes")}
            </button>
          )}
        </footer>
      )}
    </section>
  );
}

/** One line under a later message that changed the access. */
function AccessLine({ grant }: { grant: Grant }) {
  const tx = useTx();
  const { look, line, icon } = ACCESS[grant.state];
  return (
    <div className={clsx(styles.accessLine, look)}>
      <Icon name={icon} size={12} />
      <b>{tx(line)}</b>
      <span>
        {grant.target} · {grant.endedMs === null ? grant.until : clock(grant.endedMs)}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------------------------- the Lead's records

/** Something the Lead decided: what, why, and a way back. Never a question. */
export function LeadRecord({ change, about }: { change: LeadChange; about?: number }) {
  const tx = useTx();
  const card = useFactory((s) =>
    about === undefined
      ? undefined
      : [...(s.factory?.cards ?? []), ...(s.factory?.setAside ?? [])].find((c) => c.id === about),
  );
  const [busy, setBusy] = useState(false);
  const undo = async () => {
    setBusy(true);
    await act({ type: "undoChange", change: change.id });
    setBusy(false);
  };
  return (
    <section className={clsx(styles.record, change.undone && styles.undone)} aria-label={tx("Decided by the Lead")}>
      <header>
        {card && <Icon name="code-link" size={14} />}
        <b>{card ? `#${card.id} ${card.title}` : change.what}</b>
      </header>
      <ChangeRows change={change} />
      <dl>
        {card && (
          <>
            <dt>{tx("Where")}</dt>
            <dd>{card.line ? `${tx(stateWord(card.state))}, ${card.line}` : tx(stateWord(card.state))}</dd>
            <dt>{tx("Size")}</dt>
            <dd>
              <SizeTag size={card.size} />
            </dd>
          </>
        )}
        {change.why && (
          <>
            <dt>{tx("Why")}</dt>
            <dd>
              <MessageText text={change.why} />
            </dd>
          </>
        )}
        {change.wouldAsk && (
          <>
            <dt>{tx("Reaches you")}</dt>
            <dd>{change.wouldAsk}</dd>
          </>
        )}
      </dl>
      <footer>
        {card && (
          <Button size="small" onClick={() => void executeAction("factory.task.open", { task: card.id })}>
            {tx`Open #${card.id}`}
          </Button>
        )}
        {change.undone ? (
          <span>{tx("Undone")}</span>
        ) : (
          change.undoable && (
            <Button size="small" variant="ghost" disabled={busy} onClick={() => void undo()}>
              Undo
            </Button>
          )
        )}
        <small>{tx("Decided by the Lead. Say so here if you want it otherwise.")}</small>
      </footer>
    </section>
  );
}

/** The place in the conversation where a question went to the person. */
function DecisionRecord({ decision }: { decision: Decision }) {
  const tx = useTx();
  const stamp = useStamp();
  const waiting = decision.state === "waiting";
  const answer = decision.options.find((o) => o.id === decision.answer)?.label ?? decision.answer;
  return (
    <section className={clsx(styles.record, waiting && styles.recordWaiting)}>
      <header>
        <Icon name={waiting ? "clock" : "check"} size={14} />
        <b>{waiting ? tx("Waiting for you") : decision.state === "withdrawn" ? tx("Taken back") : tx("You decided")}</b>
      </header>
      <dl>
        <dt>{tx("Asked for")}</dt>
        <dd>{decision.question}</dd>
        {waiting ? (
          <>
            <dt>{tx("Sent")}</dt>
            <dd>{stamp(decision.askedMs)}</dd>
            <dt>{tx("Meanwhile")}</dt>
            <dd>
              {decision.blocks.length
                ? decision.blocks.map((id, i) => (
                    <span key={id}>
                      {i > 0 && ", "}
                      <TaskRef id={id} />
                    </span>
                  ))
                : tx("No other task waits for this.")}
              {decision.blocks.length > 0 && ` ${tx("waits for the answer.")}`}
            </dd>
          </>
        ) : (
          answer && (
            <>
              <dt>{tx("Answer")}</dt>
              <dd>
                {answer}
                {decision.answeredMs !== null && ` · ${stamp(decision.answeredMs)}`}
              </dd>
            </>
          )
        )}
      </dl>
      {waiting && (
        <button
          type="button"
          className={styles.link}
          onClick={() => void executeAction("factory.task.decision", { decision: decision.id })}
        >
          {tx("Open the decision")}
        </button>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------- one message

/** Lines the factory adds by itself: moves, rounds, versions. */
const EVENTS = new Set<Message["kind"]>(["round", "landed", "manualEdit", "notice"]);
export const isEvent = (m: Message) => EVENTS.has(m.kind) && m.author === "Factory";

function EventLine({ message }: { message: Message }) {
  const stamp = useStamp();
  // The time follows what happened: "Back to Building · 10:16 · sent back once".
  const [what = "", ...more] = message.text.split(" · ");
  return (
    <div className={clsx(styles.event, message.kind === "round" && styles.round)} data-message={message.id}>
      <span>
        <MessageText text={what} />
        {` · ${stamp(message.atMs)}`}
        {more.length > 0 && (
          <>
            {" · "}
            <MessageText text={more.join(" · ")} />
          </>
        )}
      </span>
    </div>
  );
}

function EditMessage({ message, onDone }: { message: Message; onDone: () => void }) {
  const tx = useTx();
  const [text, setText] = useState(message.text);
  const save = async () => {
    const next = text.trim();
    if (!next || next === message.text) return onDone();
    if (await act({ type: "editMessage", message: message.id, text: next })) onDone();
  };
  return (
    <div className={styles.edit}>
      <textarea
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person asked to edit it
        autoFocus
        rows={3}
        value={text}
        aria-label={tx("Edit the message")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            e.preventDefault();
            onDone();
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void save();
          }
        }}
      />
      <div>
        <Button size="small" variant="primary" onClick={() => void save()}>
          Save
        </Button>
        <Button size="small" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function MessageMenu({ message, onEdit }: { message: Message; onEdit: () => void }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const { task } = message;
  const items: MenuItem[] = [
    ...(message.author === "You" ? [{ label: "Edit", icon: "edit", run: onEdit }] : []),
    ...(task === null
      ? []
      : [
          {
            label: "Make This a Linked Task",
            icon: "code-link",
            hint: tx`The Lead writes the title and the checks, and links it to #${task}.`,
            run: () =>
              void act({
                type: "post",
                task,
                text: `@Lead ${tx("Please make this a linked task.")}`,
                replyTo: message.id,
                proof: [],
                pin: null,
              }),
          },
          {
            label: "Add as Criterion",
            icon: "plus",
            run: () => void act({ type: "addCriterion", task, text: message.text, message: message.id }),
          },
        ]),
    { kind: "separator" as const },
    { label: "Copy Text", icon: "copy", run: () => void writeClipboardText(message.text) },
    ...(task === null
      ? []
      : [
          {
            label: "Copy Link to This Message",
            hint: tx("Pasted into a message here, it opens this one."),
            run: () => void writeClipboardText(linkTo(task, message.id)),
          },
        ]),
  ];
  return (
    <span className={clsx(styles.more, open && styles.moreOpen)}>
      <IconButton
        ref={anchor}
        icon="more-horizontal"
        size="small"
        title="More for This Message"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={items}
        placement="bottom-end"
        aria-label={tx("More for This Message")}
      />
    </span>
  );
}

function Earlier({ message }: { message: Message }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  if (!message.earlier.length) return null;
  return (
    <div className={styles.earlier}>
      <button type="button" className={styles.link} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? tx("Hide earlier wording") : tx("Show earlier wording")}
      </button>
      {open && message.earlier.map((text) => <p key={text}>{text}</p>)}
    </div>
  );
}

function CandidateChip({ message, detail }: { message: Message; detail: TaskDetail }) {
  const tx = useTx();
  const candidate = detail.candidates.find((c) => c.letter === message.candidate);
  if (!candidate) return null;
  const { letter, files, added, removed } = candidate;
  return (
    <Attachment
      icon="diff"
      title={tx`Try ${letter}`}
      detail={`${candidate.commit.slice(0, 7)} · ${files === 1 ? tx("1 file") : tx`${files} files`}, +${added} −${removed}`}
      onOpen={() => void executeAction("factory.task.changes", { task: detail.card.id, letter })}
    />
  );
}

/** More proof than this is a row of tags: cards would bury the next message. */
const CARDS = 2;

/** What a message carries under its words. */
function Carried({
  message,
  detail,
  children,
}: {
  message: Message;
  detail: TaskDetail | undefined;
  children: ReactNode;
}) {
  const tx = useTx();
  const grant = useFactory((s) =>
    message.grant === null
      ? undefined
      : (detail?.grants.find((g) => g.id === message.grant) ?? s.factory?.grants.find((g) => g.id === message.grant)),
  );
  const decision = useFactory((s) =>
    message.decision === null
      ? undefined
      : (s.factory?.decisions.find((d) => d.id === message.decision) ??
        detail?.decisions.find((d) => d.id === message.decision)),
  );
  const change = useFactory((s) =>
    message.change === null
      ? undefined
      : (detail?.changes.find((c) => c.id === message.change) ??
        s.factory?.plan.changes.find((c) => c.id === message.change)),
  );
  return (
    <>
      {message.kind === "handoff" && message.candidate && detail && <CandidateChip message={message} detail={detail} />}
      {message.proof.length > CARDS ? (
        <div className={styles.proofTags}>
          {message.proof.map((p) => (
            <ProofTag key={p.digest} proof={p} />
          ))}
        </div>
      ) : (
        message.proof.map((p) => <ProofChip key={p.digest} proof={p} />)
      )}
      {grant &&
        (message.author === grant.by ? (
          <AccessRecord grant={grant} compact={grant.state === "revoked"} />
        ) : (
          <AccessLine grant={grant} />
        ))}
      {decision && <DecisionRecord decision={decision} />}
      {change && <LeadRecord change={change} about={message.links[0]} />}
      {children}
      {message.deliveries.map((d) => (
        <DeliveryLine key={d.id} delivery={d} />
      ))}
      {message.kind === "question" && message.replyTo !== null && message.author !== "You" && (
        <div className={styles.fact}>
          <Icon name="info" size={12} />
          <span>{tx("Answered on the side. The run did not stop.")}</span>
        </div>
      )}
    </>
  );
}

export interface MessageViewProps {
  message: Message;
  members: readonly Member[];
  /** Under the message, for the view that shows it. */
  children?: ReactNode;
}

export const MessageView = memo(function MessageView({ message, members, children }: MessageViewProps) {
  const tx = useTx();
  const stamp = useStamp();
  const [editing, setEditing] = useState(false);
  const detail = useFactory((s) => (message.task === null ? undefined : s.details.get(message.task)));
  // An answer in the talk with the Lead is to something said there.
  const answered = useFactory((s) => {
    if (message.replyTo === null) return undefined;
    const said = message.task === null ? s.factory?.leadTalk : s.details.get(message.task)?.messages;
    return said?.find((m) => m.id === message.replyTo);
  });
  if (isEvent(message)) return <EventLine message={message} />;
  const member = members.find((m) => m.name === message.author);
  const you = message.author === "You";
  const who = you ? tx("You") : member?.role === "lead" ? tx("Lead") : tx("The team");
  return (
    <People.Provider value={members}>
      <article
        className={clsx(styles.message, you && styles.mine)}
        data-message={message.id}
        aria-label={`${who}, ${stamp(message.atMs)}`}
      >
        <div className={styles.body}>
          <header>
            <b>{who}</b>
            <time>
              {stamp(message.atMs)}
              {message.editedMs !== null && ` · ${tx`edited ${stamp(message.editedMs)}`}`}
            </time>
            <MessageMenu message={message} onEdit={() => setEditing(true)} />
          </header>
          {answered && (
            <button
              type="button"
              className={styles.answers}
              onClick={() => void executeAction("factory.task.showMessage", { message: answered.id })}
            >
              {oneLine(inOneVoice(answered.text))}
            </button>
          )}
          {editing ? (
            <EditMessage message={message} onDone={() => setEditing(false)} />
          ) : (
            message.text && (
              <div className={styles.text}>
                <WrittenAt.Provider value={message.atMs}>
                  <MessageBody text={message.text} own={you} />
                </WrittenAt.Provider>
              </div>
            )
          )}
          <Earlier message={message} />
          <Carried message={message} detail={detail}>
            {children}
          </Carried>
        </div>
      </article>
    </People.Provider>
  );
});

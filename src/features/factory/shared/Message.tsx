/** The shared conversation: messages, what became of a request, records, the message box and the decision dock. */
import clsx from "clsx";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { choosePaths } from "@/platform/choosePath";
import { writeClipboardText } from "@/platform/clipboard";
import { useTx } from "@/platform/i18n";
import {
  type Decision,
  type DecisionOption,
  type Delivery,
  type DeliveryState,
  type Grant,
  type GrantState,
  type LeadChange,
  type Member,
  type Message,
  type Proof,
  type ProofKind,
  type TaskCard,
  type TaskDetail,
} from "@/platform/ipc";
import { registerKeyClaim } from "@/platform/keymap";
import {
  Button,
  CHANGES_DRAG,
  FILES_DRAG,
  Icon,
  IconButton,
  Input,
  Kbd,
  Menu,
  registerDropTarget,
  Spinner,
  tooltipAttrs,
  type MenuItem,
} from "@/ui";
import { registerFileDropHandler } from "@/workbench/fileDrop";
import { act, setDraft, useFactory } from "../store";
import { addDropped, addedTo, addFiles, removeAdded, useAdded } from "./attachments";
import {
  answerDecision,
  declining,
  dockKey,
  inOrder,
  suggestedTicket,
  ticketKey,
  wantsTicket,
  wantsWords,
} from "./decide";
import { bytes, clock, duration, useNow, when } from "./format";
import { complete, completionAt, linkTo, mentionsOf, piecesOf, unknownMentions, type Completion } from "./mentions";
import styles from "./Message.module.css";
import { Avatar, ChangeRows, personLabel, SizeTag, stateWord, Tag, TaskRef, type Tone } from "./ui";

const NO_MEMBERS: readonly Member[] = [];
const NO_CARDS: readonly TaskCard[] = [];

/** The people of the conversation around a part, for their names. */
const People = createContext<readonly Member[]>(NO_MEMBERS);

function useLabel(): (name: string) => string {
  const here = useContext(People);
  const all = useFactory((s) => s.factory?.members ?? NO_MEMBERS);
  return (name) => personLabel(name, here.find((m) => m.name === name) ?? all.find((m) => m.name === name));
}

// ------------------------------------------------------------------------------------- text

/** Message text: mentions, task links, code and bold. */
export function MessageText({ text }: { text: string }) {
  const pieces = useMemo(() => piecesOf(text), [text]);
  // oxlint-disable-next-line react/no-array-index-key -- pieces repeat; position in the text is the identity
  return pieces.map((p, i) => <PieceView key={i} piece={p} />);
}

function PieceView({ piece: p }: { piece: ReturnType<typeof piecesOf>[number] }) {
  switch (p.type) {
    case "bold":
      return <b>{p.text}</b>;
    case "code":
      return <code>{p.text}</code>;
    case "mention":
      return <span className={styles.mention}>@{p.text}</span>;
    case "task":
      return <TaskRef id={Number(p.text)} />;
    case "message":
      return <MessageLink task={p.task} message={p.id} />;
    case "block":
      return <pre>{p.text}</pre>;
    case "quote":
      return <blockquote>{p.text}</blockquote>;
    default:
      return <span>{p.text}</span>;
  }
}

function MessageLink({ task, message }: { task: number; message: string }) {
  const tx = useTx();
  return (
    <button
      type="button"
      className={styles.link}
      onClick={() => void executeAction("factory.task.showMessage", { message, task })}
    >
      {tx`a message on #${task}`}
    </button>
  );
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
      <Avatar name={who} size="small" />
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
  onOpen,
  disabled,
}: {
  icon: string;
  title: string;
  detail?: string;
  onOpen: () => void;
  disabled?: string;
}) {
  return (
    <button
      type="button"
      className={styles.attachment}
      onClick={onOpen}
      disabled={!!disabled}
      {...tooltipAttrs(disabled)}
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
  const detail = [proof.detail, proof.momentMs === null ? null : tx`from ${momentOf(proof.momentMs)}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <Attachment
      icon={PROOF_ICON[proof.kind]}
      title={proof.title}
      detail={detail}
      disabled={proof.available ? undefined : tx("No longer on this machine")}
      onOpen={() => void executeAction("factory.task.proof", { proof })}
    />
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

/** What a reply answers, by the conversation it goes to (`lead` or a task's number). */
const useReplies = create<{ to: Readonly<Record<string, Message | undefined>> }>(() => ({ to: {} }));
const talkOf = (task: number | null) => (task === null ? "lead" : String(task));
const setReply = (talk: string, message: Message | undefined) =>
  useReplies.setState((s) => ({ to: { ...s.to, [talk]: message } }));

/** Puts the caret in the message box on screen, where it was or `atEnd` of what is written there. */
export function focusMessageBox(atEnd = false): boolean {
  const box = [...document.querySelectorAll<HTMLTextAreaElement>("textarea[data-factory-message]")].find(
    (el) => el.offsetParent !== null,
  );
  if (atEnd) box?.setSelectionRange(box.value.length, box.value.length);
  box?.focus();
  return !!box;
}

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
    {
      label: "Reply",
      icon: "undo",
      run: () => {
        setReply(talkOf(task), message);
        focusMessageBox();
      },
    },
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
      title={tx`Candidate ${letter}`}
      detail={`${candidate.commit.slice(0, 7)} · ${files === 1 ? tx("1 file") : tx`${files} files`}, +${added} −${removed}`}
      onOpen={() => void executeAction("factory.task.changes", { task: detail.card.id, letter })}
    />
  );
}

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
      {message.proof.map((p) => (
        <ProofChip key={p.digest} proof={p} />
      ))}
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
  /** The author works on it now. */
  live?: boolean;
  /** Under the message, for the view that shows it. */
  children?: ReactNode;
}

export const MessageView = memo(function MessageView({ message, members, live, children }: MessageViewProps) {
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
  return (
    <People.Provider value={members}>
      <article
        className={clsx(styles.message, you && styles.mine)}
        data-message={message.id}
        aria-label={tx`${personLabel(message.author, member)}, ${stamp(message.atMs)}`}
      >
        {!you && <Avatar name={message.author} member={member} active={live} />}
        <div className={styles.body}>
          <header>
            <b>{you ? tx("You") : personLabel(message.author, member)}</b>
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
              {answered.text}
            </button>
          )}
          {editing ? (
            <EditMessage message={message} onDone={() => setEditing(false)} />
          ) : (
            message.text && (
              <div className={styles.text}>
                <MessageText text={message.text} />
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

// ------------------------------------------------------------------------------------- the message box

export interface MessageExtras {
  replyTo: string | null;
  /** The files and pictures added to it; empty unless the box takes them (`attaches`). */
  proof: Proof[];
}

export interface MessageBoxProps {
  /** Where the draft is kept: `lead`, `task:42`, `follow:42:Builder-1`. */
  place: string;
  /** Who hears it: "Lead", "Everyone on #42". */
  to: string;
  placeholder: string;
  /** `null` or `false` (also from a promise) keeps the draft: nothing was sent. */
  onSend: (text: string, extras: MessageExtras) => unknown;
  /** The people offered first after `@`; everyone when left out. */
  members?: readonly Member[];
  /** Others it can go to instead. */
  toChoices?: MenuItem[];
  /** Why nothing can be sent now; writing still works. */
  disabled?: string;
  /** `onSend` passes `extras.proof` on: the box takes files and pictures. Without it only paths go in the text. */
  attaches?: boolean;
  /** Messages that arrived below while the person writes. */
  news?: { count: number; from: string; show: () => void } | null;
}

/** Words between the tags light up as they do once sent. */
function Mirror({ text }: { text: string }) {
  return piecesOf(text).length === 0 ? null : (
    <>
      {text.split(/(@[A-Za-z][A-Za-z0-9-]*)/).map((part, i) =>
        i % 2 && mentionsOf(text).includes(part.slice(1)) ? (
          // oxlint-disable-next-line react/no-array-index-key -- parts repeat; position is the identity
          <mark key={i}>{part}</mark>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key -- parts repeat; position is the identity
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/** What will go with the message, each removable, with why one can't go. */
function AddedFiles({ place }: { place: string }) {
  const tx = useTx();
  const added = useAdded((s) => s.by[place]);
  if (!added?.length) return null;
  return (
    <ul className={styles.added} aria-label={tx("Goes with the message")}>
      {added.map(({ key, name, proof, why }) => (
        <li key={key} data-added={why ? "refused" : proof ? "ready" : "adding"}>
          {why || proof ? <Icon name={why ? "warning" : PROOF_ICON[proof!.kind]} size={14} /> : <Spinner size={14} />}
          <span className={styles.addedText} role={why ? "alert" : undefined}>
            <b {...tooltipAttrs(name, undefined, true)}>{name}</b>
            <small>{why ?? (proof ? bytes(proof.bytes) : tx("Adding…"))}</small>
          </span>
          <IconButton
            icon="close"
            size="small"
            title={tx`Remove ${name}`}
            onClick={() => {
              removeAdded(place, [key]);
              focusMessageBox();
            }}
          />
        </li>
      ))}
    </ul>
  );
}

function Suggestions({
  id,
  items,
  at,
  onPick,
}: {
  id: string;
  items: readonly Completion[];
  at: number;
  onPick: (c: Completion) => void;
}) {
  const tx = useTx();
  return (
    <ul id={id} className={styles.suggestions} role="listbox" aria-label={tx("Who or what to name")}>
      {items.map((c, i) => (
        <li
          key={c.insert}
          id={`${id}-${i}`}
          role="option"
          aria-selected={i === at}
          // The caret stays in the box.
          onPointerDown={(e) => {
            e.preventDefault();
            onPick(c);
          }}
        >
          {c.member ? <Avatar name={c.member.name} member={c.member} size="small" /> : null}
          <b>{c.label}</b>
          <span>{c.detail}</span>
        </li>
      ))}
    </ul>
  );
}

export function MessageBox({
  place,
  to,
  placeholder,
  onSend,
  members,
  toChoices,
  disabled,
  attaches,
  news,
}: MessageBoxProps) {
  const tx = useTx();
  const id = useId();
  const text = useFactory((s) => s.drafts[place] ?? "");
  const everyone = useFactory((s) => s.factory?.members ?? NO_MEMBERS);
  const cards = useFactory((s) => s.factory?.cards ?? NO_CARDS);
  const [kind = "", talk = "lead"] = place.split(":");
  const reply = useReplies((s) => s.to[talk]);
  const field = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const added = useAdded((s) => s.by[place]);
  const newsButton = useRef<HTMLButtonElement>(null);
  const toButton = useRef<HTMLButtonElement>(null);
  const [caret, setCaret] = useState(0);
  const [choice, setChoice] = useState(0);
  /** The word whose suggestions were closed with Escape. */
  const [closed, setClosed] = useState<number | null>(null);
  const [toOpen, setToOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [dropping, setDropping] = useState(false);

  const team = useMemo(() => {
    const first = members ?? NO_MEMBERS;
    return [...first, ...everyone.filter((m) => !first.some((f) => f.name === m.name))];
  }, [members, everyone]);
  const typing = completionAt(text, caret);
  const suggestions =
    typing && typing.from !== closed ? complete(typing, team, cards, (role) => tx`One free ${tx(role)}`) : [];
  const suggesting = suggestions.length > 0;
  const at = Math.min(choice, suggestions.length - 1);

  // Escape closes the suggestions before anything else hears it.
  const suggestingNow = useRef(false);
  useLayoutEffect(() => {
    suggestingNow.current = suggesting;
  });
  useEffect(
    () => registerKeyClaim((e, stroke) => e.target === field.current && stroke === "Escape" && suggestingNow.current),
    [],
  );

  const write = (next: string, position: number) => {
    setDraft(place, next);
    setCaret(position);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(position, position);
    });
  };
  const insert = (words: string) => {
    const el = field.current;
    const from = el?.selectionStart ?? text.length;
    const before = text.slice(0, from);
    const gap = before && !/\s$/.test(before) ? " " : "";
    write(before + gap + words + text.slice(el?.selectionEnd ?? from), from + gap.length + words.length);
  };
  const pick = (c: Completion) => {
    if (!typing) return;
    const after = text.slice(caret);
    const words = c.insert + (after.startsWith(" ") ? "" : " ");
    write(text.slice(0, typing.from) + words + after, typing.from + words.length + (after.startsWith(" ") ? 1 : 0));
    setChoice(0);
  };
  const addPaths = useRef<(paths: readonly string[]) => void>(() => {});
  useLayoutEffect(() => {
    addPaths.current = (paths) => {
      if (paths.length) insert(`${paths.map((p) => `\`${p}\``).join(" ")} `);
    };
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    return registerDropTarget(el, {
      accepts: (type) => type === FILES_DRAG || type === CHANGES_DRAG,
      over: () => setDropping(true),
      leave: () => setDropping(false),
      drop: (data) => {
        setDropping(false);
        addPaths.current(data.payload.split("\n").filter(Boolean));
      },
    });
  }, []);

  // Files from outside the window come from the system, as paths.
  useEffect(() => {
    if (!attaches) return;
    return registerFileDropHandler((paths, x, y) => {
      if (!box.current?.contains(document.elementFromPoint(x, y))) return false;
      void addDropped(place, paths);
      return true;
    });
  }, [attaches, place]);

  const adding = added?.some((a) => !a.proof && !a.why) ?? false;
  const empty = !text.trim() && !added?.some((a) => a.proof);
  const send = async () => {
    if (empty || disabled || sending || adding) return;
    setSending(true);
    try {
      const going = addedTo(place);
      // The same picture twice is one.
      const proof = [...new Map(going.flatMap((a) => (a.proof ? [[a.proof.digest, a.proof] as const] : []))).values()];
      const sent = await onSend(text.trim(), { replyTo: reply?.id ?? null, proof });
      if (sent === null || sent === false) return;
      removeAdded(
        place,
        going.map((a) => a.key),
      );
      // What was typed meanwhile stays.
      if (useFactory.getState().drafts[place] === text) setDraft(place, "");
      setReply(talk, undefined);
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    if (suggesting && plain) {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step) {
        e.preventDefault();
        return setChoice((at + step + suggestions.length) % suggestions.length);
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
        e.preventDefault();
        return pick(suggestions[at]!);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return setClosed(typing!.from);
      }
    }
    if (e.key === "Enter" && plain && !e.shiftKey) {
      e.preventDefault();
      void send();
    } else if (e.key === "Tab" && e.shiftKey && newsButton.current) {
      e.preventDefault();
      newsButton.current.focus();
    } else if (e.key === "Backspace" && reply && text === "") setReply(talk, undefined);
  };

  const strangers = unknownMentions(text, team);
  const hint = disabled
    ? null
    : adding
      ? tx("The file is still being added.")
      : strangers.length && !typing
        ? tx`Nobody here is called @${strangers[0]!}.`
        : kind === "task" && !empty && !typing && !mentionsOf(text).length
          ? tx("Everyone can read this. It asks nobody: type @ to ask someone.")
          : null;

  return (
    <div className={styles.foot}>
      {news && (
        <button ref={newsButton} type="button" className={styles.news} onClick={news.show}>
          <Icon name="chevron-down" size={12} />
          <b>{news.count === 1 ? tx("1 new message") : tx`${news.count} new messages`}</b>
          <span>{news.from}</span>
          <Kbd binding="Shift+Tab" />
        </button>
      )}
      {disabled && (
        <div className={styles.off} role="status">
          <Icon name="warning" size={14} />
          <span>{disabled}</span>
        </div>
      )}
      {suggesting && <Suggestions id={id} items={suggestions} at={at} onPick={pick} />}
      <div
        ref={box}
        className={clsx(styles.box, dropping && styles.dropping)}
        role="group"
        aria-label={tx("Message")}
        onDragOver={(e) => {
          if (attaches && e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!attaches || !e.dataTransfer.files.length) return;
          e.preventDefault();
          void addFiles(place, [...e.dataTransfer.files]);
        }}
      >
        <div className={styles.to}>
          {tx("To")}
          {toChoices?.length ? (
            <>
              <button
                ref={toButton}
                type="button"
                aria-haspopup="menu"
                aria-expanded={toOpen}
                onClick={() => setToOpen(!toOpen)}
                {...tooltipAttrs("Who receives this message")}
              >
                <b>{to}</b>
                <Icon name="chevron-down" size={12} />
              </button>
              <Menu
                open={toOpen}
                onClose={() => setToOpen(false)}
                anchor={toButton}
                items={toChoices}
                placement="top-start"
                aria-label={tx("Who receives this message")}
              />
            </>
          ) : (
            <b>{to}</b>
          )}
        </div>
        {reply && (
          <div className={styles.reply}>
            <span>{tx`Replying to ${personLabel(reply.author)}: ${reply.text}`}</span>
            <IconButton icon="close" size="small" title="Don't Reply to It" onClick={() => setReply(talk, undefined)} />
          </div>
        )}
        <div className={styles.field}>
          <div aria-hidden="true">
            <Mirror text={text} />
            {"\u200b"}
          </div>
          <textarea
            ref={field}
            data-factory-message={place}
            rows={2}
            value={text}
            placeholder={placeholder}
            aria-label={tx`Message to ${to}`}
            aria-describedby={hint ? `${id}-hint` : undefined}
            aria-autocomplete="list"
            aria-controls={suggesting ? id : undefined}
            aria-activedescendant={suggesting ? `${id}-${at}` : undefined}
            spellCheck
            onChange={(e) => {
              setDraft(place, e.target.value);
              setCaret(e.target.selectionStart);
              setChoice(0);
              setClosed(null);
            }}
            onFocus={(e) => setCaret(e.currentTarget.selectionStart)}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              // Words copied from a document or a sheet bring a picture of themselves along.
              if (!attaches || !files.length || e.clipboardData.getData("text/plain").trim()) return;
              e.preventDefault();
              void addFiles(place, files);
            }}
          />
        </div>
        <AddedFiles place={place} />
        <div className={styles.tools}>
          <IconButton icon="mention" size="small" title="Mention a Teammate" onClick={() => insert("@")} />
          <IconButton
            icon="plus"
            size="small"
            title="Add a File or a Picture"
            onClick={() =>
              attaches
                ? picker.current?.click()
                : void choosePaths({ directory: false }).then((paths) => addPaths.current(paths))
            }
          />
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              void addFiles(place, [...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <span id={`${id}-hint`} className={styles.hint}>
            {hint}
          </span>
          {!hint && (
            <span className={styles.sendHint}>
              <Kbd binding="Enter" /> {tx("to send")}
            </span>
          )}
          <IconButton
            icon="arrow-up"
            size="small"
            className={clsx(styles.send, !empty && !disabled && !adding && styles.ready)}
            title={disabled ?? "Send"}
            disabled={empty || !!disabled || sending || adding}
            onClick={() => void send()}
          />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------- the decision dock

const TYPING = "input, textarea, select, [contenteditable='true'], .cm-editor";
/** After an answer, keys are ignored this long: a second press was meant for the question before. */
const SETTLE_MS = 300;
/** A ticket key, shown as the example in an empty key field; not text to translate. */
const TICKET_KEY_EXAMPLE = "CRT-719";

export interface DecisionDockProps {
  /** Waiting ones, oldest first. */
  decisions: readonly Decision[];
  /** The one shown first: the question of the task on screen. */
  first?: string;
}

/** What only the person can settle, one at a time, above the message box. */
export function DecisionDock({ decisions, first }: DecisionDockProps) {
  const waiting = useMemo(() => decisions.filter((d) => d.state === "waiting"), [decisions]);
  const [picked, setPicked] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = waiting.find((d) => d.id === (picked ?? first)) ?? waiting[0];
  const dock = useRef<HTMLElement>(null);
  if (!shown) return null;
  const others = waiting.filter((d) => d !== shown);
  return (
    <DockedDecision
      // A new revision is a new question: what was typed for the old one is not its answer.
      key={`${shown.id}:${shown.revision}`}
      dock={dock}
      decision={shown}
      place={waiting.indexOf(shown) + 1}
      total={waiting.length}
      others={others}
      notice={notice}
      onNotice={setNotice}
      onShow={(id) => {
        setNotice(null);
        setPicked(id);
      }}
    />
  );
}

/** The key of the ticket a task is for: checked for its shape here, for its existence by Jira. */
function TicketForm(props: {
  option: DecisionOption;
  value: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSubmit: (key: string) => void;
  onBack: () => void;
}) {
  const { option, value, busy, onChange, onSubmit, onBack } = props;
  const tx = useTx();
  const key = ticketKey(value);
  const wrong = value.trim() !== "" && !key;
  return (
    <form
      className={styles.words}
      onSubmit={(e) => {
        e.preventDefault();
        if (key) onSubmit(key);
      }}
    >
      <Input
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person chose to write it
        autoFocus
        autoSelect
        mono
        value={value}
        invalid={wrong}
        aria-label={option.label}
        placeholder={TICKET_KEY_EXAMPLE}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          onBack();
        }}
      />
      {wrong && (
        <p className={styles.notice} role="alert">
          {tx("A ticket key has letters, a dash and a number, such as CRT-719.")}
        </p>
      )}
      <div className={styles.buttons}>
        <Button size="small" variant="primary" type="submit" disabled={busy || !key}>
          {option.label}
        </Button>
        <Button size="small" variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </form>
  );
}

interface DockedProps {
  dock: RefObject<HTMLElement | null>;
  decision: Decision;
  place: number;
  total: number;
  others: readonly Decision[];
  notice: string | null;
  onNotice: (text: string | null) => void;
  onShow: (id: string) => void;
}

function DockedDecision({ dock, decision, place, total, others, notice, onNotice, onShow }: DockedProps) {
  const tx = useTx();
  const options = useMemo(() => inOrder(decision.options), [decision.options]);
  const no = declining(options);
  const [words, setWords] = useState<DecisionOption | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const since = useRef(0);
  useLayoutEffect(() => {
    since.current = performance.now();
    // Takes the keyboard only when nothing else has it.
    if (!document.activeElement || document.activeElement === document.body)
      dock.current?.focus({ preventScroll: true });
  }, [dock]);

  const answer = async (option: DecisionOption, text: string | null = null) => {
    if (busy) return;
    if (wantsWords(option) && !text) {
      if (wantsTicket(option)) setNote(suggestedTicket(decision));
      return setWords(option);
    }
    setBusy(true);
    onNotice(null);
    const outcome = await answerDecision(decision, option.id, text);
    setBusy(false);
    if (outcome === "stale")
      onNotice(
        tx("The question changed before your answer arrived, so nothing was decided. This is how it stands now."),
      );
    else if (outcome === "done") focusMessageBox();
  };

  const onKey = useRef<(e: globalThis.KeyboardEvent) => void>(() => {});
  useLayoutEffect(() => {
    onKey.current = (e) => {
      const el = dock.current;
      const target = e.target instanceof Element ? e.target : null;
      if (!el || !target || e.defaultPrevented || e.isComposing) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      // An answer can allow something for good: only keys meant for the question count.
      if (!el.contains(target) || target.closest(TYPING)) return;
      // Return on a button presses that button.
      if (e.key === "Enter" && target.closest("button, a")) return;
      const key = dockKey(e.key, options);
      if (!key) return;
      e.preventDefault();
      if (e.repeat || busy || performance.now() - since.current < SETTLE_MS) return;
      void answer(key.option);
    };
  });
  useEffect(() => {
    const listen = (e: globalThis.KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
  // Escape is this dock's answer while the keyboard is on it, not a way back to the editor.
  useEffect(
    () =>
      registerKeyClaim(
        (e, stroke) => (stroke === "Escape" || stroke === "Enter") && !!dock.current?.contains(e.target as Node | null),
      ),
    [dock],
  );

  return (
    <section ref={dock} className={styles.dock} aria-label={tx("Needs you")} tabIndex={-1} data-skip-autofocus="">
      <header>
        <i aria-hidden="true" />
        <b>{tx("Needs you")}</b>
        <span>{tx`${place} of ${total}`}</span>
      </header>
      {notice && (
        <p className={styles.notice} role="alert">
          {notice}
        </p>
      )}
      <p className={styles.question}>{decision.question}</p>
      {decision.why && (
        <p>
          <MessageText text={decision.why} />
        </p>
      )}
      {decision.recommendation && (
        <p>
          <MessageText text={decision.recommendation} />
        </p>
      )}
      <dl>
        {options.map((o) => (
          <OptionDetail key={o.id} option={o} />
        ))}
      </dl>
      {words && wantsTicket(words) ? (
        <TicketForm
          option={words}
          value={note}
          busy={busy}
          onChange={setNote}
          onSubmit={(key) => void answer(words, key)}
          onBack={() => {
            setWords(null);
            dock.current?.focus();
          }}
        />
      ) : words ? (
        <form
          className={styles.words}
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) void answer(words, note.trim());
          }}
        >
          <textarea
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person chose to write it
            autoFocus
            rows={2}
            value={note}
            aria-label={words.label}
            placeholder={tx("What should be different?")}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setWords(null);
                dock.current?.focus();
              } else if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className={styles.buttons}>
            <Button size="small" variant="primary" type="submit" disabled={busy || !note.trim()}>
              {words.label}
            </Button>
            <Button size="small" variant="ghost" onClick={() => setWords(null)}>
              Back
            </Button>
          </div>
        </form>
      ) : (
        <div className={styles.buttons}>
          {options.map((o, i) => (
            <Button
              key={o.id}
              size="small"
              variant={o.recommended ? "primary" : o === no ? "ghost" : "secondary"}
              disabled={busy}
              onClick={() => void answer(o)}
              {...(options.length > 1 ? tooltipAttrs(o.label, String(i + 1), true) : undefined)}
            >
              {o.label}
              {o.recommended ? <Kbd binding="Enter" /> : o === no ? <Kbd>esc</Kbd> : null}
            </Button>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ul className={styles.queue}>
          {others.slice(0, 2).map((d, i) => (
            <li key={d.id}>
              <span>{i === 0 ? tx("Next") : others.length > 2 ? tx`+${others.length - 1} more` : tx("Then")}</span>
              <button type="button" onClick={() => onShow(d.id)}>
                {d.task !== null && `#${d.task} `}
                {d.question}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OptionDetail({ option }: { option: DecisionOption }) {
  if (!option.detail) return null;
  return (
    <>
      <dt>{option.label}</dt>
      <dd>
        <MessageText text={option.detail} />
      </dd>
    </>
  );
}

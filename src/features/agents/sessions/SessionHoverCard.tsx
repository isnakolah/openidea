/**
 * The card a recent-session button shows on hover or focus: what the session is doing, where it
 * works and what it changed — and, when it waits on a question, the question itself, answered
 * here without switching. Agent news reaches the user only through these buttons and this card.
 */
import clsx from "clsx";
import { useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { AgentEntry, AgentQuestion, AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Kbd, Popup, T } from "@/ui";
import { useSessionWork, type SessionQuestion } from "@/workbench/contributions";
import { age, taskDisplayTitle } from "../model";
import { permissionDetails, permissionOption, type PermissionEntry } from "../permission";
import { answerQuestion, respond, useAgents } from "../store";
import { useAwaiting } from "./attention";
import type { SlotState } from "./SessionButtons";
import { workOf } from "./sessionsModel";
import { useWorkStatus } from "./sessionsState";
import styles from "./SessionHoverCard.module.css";

type QuestionEntry = Extract<AgentEntry, { type: "question" }>;
type Pending = QuestionEntry | PermissionEntry;

/** The request session waits on: its last unanswered question or permission. */
export function pendingEntry(entries: readonly AgentEntry[] | undefined): Pending | null {
  if (!entries) return null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if ((e.type === "question" || e.type === "permission") && e.chosen === null) return e;
  }
  return null;
}

/** The agent's latest words, as one short paragraph. */
export function latestWords(entries: readonly AgentEntry[] | undefined, max = 220): string {
  if (!entries) return "";
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (e.type !== "agent" || !e.text.trim()) continue;
    const text = e.text
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[*_`#>]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
  }
  return "";
}

/** The questions a pending request asks, if it asks any. */
const questionsOf = (entry: Pending | null): AgentQuestion[] =>
  !entry ? [] : entry.type === "question" ? entry.questions : (entry.questions ?? []);

/** Sends an answer the way the agent reads it. */
const answerAgent = (task: AgentTask, entry: Pending, question: AgentQuestion) => (picked: string[], other: string) => {
  const items = [...picked, ...(other ? [other] : [])];
  const answer = JSON.stringify({ [question.answerKey ?? question.question]: items });
  return entry.type === "question" ? answerQuestion(task.id, entry.id, answer) : respond(task.id, entry.id, answer);
};

/** A question of the work behind the session, in the words of an agent's question. */
const asAgentQuestion = (q: SessionQuestion) =>
  ({
    question: q.question,
    multiSelect: false,
    options: q.options.map((o) => ({ label: o.label, description: o.detail })),
  }) as AgentQuestion;

const PILL: Record<SlotState, string> = {
  needs: "Needs you",
  failed: "Failed",
  running: "Running",
  done: "Finished · unread",
  seen: "Finished",
  removed: "Worktree removed",
};

export interface SessionHoverCardProps {
  task: AgentTask;
  state: SlotState;
  /** 1-based place of the button, for its shortcut. */
  slot: number;
  anchor: RefObject<HTMLButtonElement | null>;
  onClose: (reason: "escape" | "outside" | "action") => void;
  onPointer: (inside: boolean) => void;
  /** Opens the session: switching to it, or with `chatOnly` showing only its chat. */
  onOpen: (chatOnly?: boolean) => void;
}

export function SessionHoverCard({ task, state, slot, anchor, onClose, onPointer, onOpen }: SessionHoverCardProps) {
  const tx = useTx();
  const entries = useAgents((s) => s.entries.get(task.id));
  const status = useWorkStatus(task.id);
  const awaits = useAwaiting(task.id);
  const pending = pendingEntry(entries);
  const questions = questionsOf(pending);
  const [sent, setSent] = useState<string | null>(null);
  const said = latestWords(entries);
  // A factory's session works on a task: its name, and the question that waits there.
  const work = useSessionWork(task.id);
  const decision = sent || pending ? null : (work?.question ?? null);
  const title = work?.title ?? taskDisplayTitle(task);
  const asks = !sent && (!!decision || (!!pending && questions.length > 0));
  const quote = decision ? decision.why && `“${decision.why}”` : said || work?.line;
  const permission = !sent && pending?.type === "permission" && !questions.length && !pending.form ? pending : null;
  const pill = asks ? tx("Has a question for you") : sent ? tx("Running") : tx(PILL[state]);
  const when = decision
    ? tx`waiting ${decision.waited()}`
    : task.updatedMs
      ? state === "running"
        ? tx`Working · ${age(task.updatedMs)}`
        : age(task.updatedMs) === "now"
          ? tx("now")
          : tx`${age(task.updatedMs)} ago`
      : null;
  const changed = workOf(task, status);
  const where = task.isolation === "worktree" ? task.branch || tx("Worktree") : tx("Main checkout");
  const changes = decision?.proposed
    ? tx`${decision.proposed}, proposed, not applied`
    : awaits
      ? awaits === "commit"
        ? tx("Prepared a commit · press Commit")
        : tx("Prepared a push · press Push")
      : status?.uncommitted
        ? status.uncommitted === 1
          ? tx("1 file not committed")
          : tx`${status.uncommitted} files not committed`
        : changed
          ? tx(changed.label)
          : null;
  const key = shortcutLabel(`agents.switchToRecentSession${slot}`);
  const tone = sent ? "running" : asks ? "needs" : state;
  return (
    <Popup
      open
      anchor={anchor}
      placement="bottom-start"
      offset={6}
      autoFocus={false}
      restoreFocus={false}
      closeOnOutsideClick
      onClose={onClose}
      role="dialog"
      aria-label={title}
      className={styles.card}
    >
      <div
        className={styles.inner}
        data-session-card=""
        onMouseEnter={() => onPointer(true)}
        onMouseLeave={() => onPointer(false)}
        onFocus={() => onPointer(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onPointer(false);
        }}
      >
        <div className={styles.head}>
          <div className={styles.topLine}>
            <span className={clsx(styles.pill, styles[`pill_${tone}`])}>{pill}</span>
            <span className={styles.grow} />
            {when && <span className={styles.time}>{when}</span>}
          </div>
          <span className={styles.title}>{title}</span>
          {sent ? (
            <div className={styles.sent} role="status">
              {tx`Sent “${sent}” · it goes on without you`}
            </div>
          ) : decision ? (
            <>
              {quote && <div className={styles.quote}>{quote}</div>}
              <QuestionBlock
                key={decision.question}
                questions={[asAgentQuestion(decision)]}
                send={(picked, other) =>
                  decision.answer(decision.options.find((o) => o.label === picked[0])?.id ?? null, other || null)
                }
                onSent={setSent}
                onOpen={() => onOpen()}
              />
            </>
          ) : asks ? (
            <QuestionBlock
              questions={questions}
              send={answerAgent(task, pending!, questions[0]!)}
              onSent={setSent}
              onOpen={() => onOpen()}
            />
          ) : permission ? (
            <PermissionBlock task={task} entry={permission} onSent={setSent} />
          ) : quote ? (
            <div className={styles.quote}>{quote}</div>
          ) : null}
        </div>
        <dl className={styles.facts}>
          <dt>
            <T>Where</T>
          </dt>
          <dd className={clsx(task.isolation === "worktree" && styles.mono)}>{where}</dd>
          {changes && (
            <>
              <dt>
                <T>Changes</T>
              </dt>
              <dd>{changes}</dd>
            </>
          )}
        </dl>
        <div className={styles.foot}>
          <span className={styles.grow}>
            {task.factory?.task != null
              ? tx("Click to open the task · ⌥-click for the chat only")
              : tx("Click to switch · ⌥-click for the chat only")}
          </span>
          {key && <Kbd>{key}</Kbd>}
        </div>
      </div>
    </Popup>
  );
}

function QuestionBlock({
  questions,
  send: deliver,
  onSent,
  onOpen,
}: {
  questions: AgentQuestion[];
  /** Gives the picked labels and the typed words to who asked; rejects with the reason when it did not arrive. */
  send: (picked: string[], other: string) => Promise<unknown>;
  onSent: (answer: string) => void;
  onOpen: () => void;
}) {
  const tx = useTx();
  const question = questions[0]!;
  const many = questions.length > 1;
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const groupId = useId();
  const items = [...picked, ...(other.trim() ? [other.trim()] : [])];
  const choose = (label: string) =>
    setPicked((p) =>
      question.multiSelect ? (p.includes(label) ? p.filter((x) => x !== label) : [...p, label]) : [label],
    );
  const send = () => {
    if (pending.current || !items.length) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    void deliver(picked, other.trim())
      .then(() => onSent(items.join(", ")))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (many || e.target instanceof HTMLInputElement) return;
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= question.options.length) {
      e.preventDefault();
      choose(question.options[n - 1]!.label);
    } else if (e.key === "Enter" && items.length) {
      e.preventDefault();
      send();
    }
  };
  return (
    <div className={styles.ask} onKeyDown={onKeyDown}>
      <div className={styles.askText}>
        <span id={groupId} className={styles.question}>
          {question.question}
        </span>
        {many && <span className={styles.why}>{tx`${questions.length} questions · answer them in the session`}</span>}
      </div>
      {!many && (
        <>
          {question.options.length > 0 && (
            <div
              role={question.multiSelect ? "group" : "radiogroup"}
              aria-labelledby={groupId}
              className={styles.options}
            >
              {question.options.map((o, i) => {
                const on = picked.includes(o.label);
                return (
                  <button
                    key={o.label}
                    type="button"
                    role={question.multiSelect ? "checkbox" : "radio"}
                    aria-checked={on}
                    className={clsx(styles.option, on && styles.optionOn)}
                    onClick={() => choose(o.label)}
                  >
                    <span className={styles.optionKey} aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className={styles.optionText}>
                      <span className={styles.optionLabel}>{o.label}</span>
                      {o.description && <span className={styles.optionAbout}>{o.description}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <input
            type="text"
            className={styles.other}
            aria-label={tx("Or type another answer")}
            placeholder={tx("Or type another answer")}
            value={other}
            onChange={(e) => setOther(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
        </>
      )}
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
      <div className={styles.askActions}>
        {!many && (
          <Button variant="primary" size="small" disabled={busy || !items.length} onClick={send}>
            {tx("Answer")} <span className={styles.enter}>↵</span>
          </Button>
        )}
        <span className={styles.grow} />
        <Button variant={many ? "primary" : "ghost"} size="small" onClick={onOpen}>
          {tx("Open Session")}
        </Button>
      </div>
    </div>
  );
}

function PermissionBlock({
  task,
  entry,
  onSent,
}: {
  task: AgentTask;
  entry: PermissionEntry;
  onSent: (answer: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { command } = permissionDetails(entry);
  const answer = (id: string, label: string) => {
    setBusy(true);
    setError(null);
    void respond(task.id, entry.id, id)
      .then(() => onSent(label))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className={styles.ask}>
      <span className={styles.question}>{entry.title}</span>
      {command && <code className={styles.command}>{command}</code>}
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
      <div className={styles.askActions}>
        {entry.options.map((o) => {
          const { label, variant } = permissionOption(o, !!command);
          return (
            <Button key={o.id} size="small" variant={variant} disabled={busy} onClick={() => answer(o.id, label)}>
              {label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

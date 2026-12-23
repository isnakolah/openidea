/** What waits for the person, on top of the Lead's message box: one open at a time, answered here. */
import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import { registerKeyClaim } from "@/platform/keymap";
import type { Decision, DecisionOption, FactorySnapshot, TaskCard, TaskDetail } from "@/platform/ipc";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { notifications, writeInTalk } from "@/workbench/contributions";
import { talkId } from "../place/context";
import { answerDecision, inOrder, suggestedTicket, ticketIn, wantsTicket, wantsWords } from "../shared/decide";
import { CodeText, LinkedText } from "../shared/ui";
import { loadTask, setDraft, useFactory } from "../store";
import { openTask } from "../task/open";
import { isFixed } from "./model";
import { isPutOff, laterIn, putOff, showWait, useWaits, waitsOf, type Wait } from "./waits";
import styles from "./dock.module.css";

const NO_CARDS: readonly TaskCard[] = [];

/** Reads the tasks others can write on, once: who asks there waits here before the task was ever opened. */
function useOutside(cards: readonly TaskCard[], details: ReadonlyMap<number, TaskDetail>) {
  const asked = useRef(new Set<number>());
  useEffect(() => {
    for (const { id, state, ticket, pullRequest } of cards) {
      if (state === "planned" || state === "done" || !(ticket || pullRequest)) continue;
      if (details.has(id) || asked.current.has(id)) continue;
      asked.current.add(id);
      loadTask(id).catch(() => undefined);
    }
  }, [cards, details]);
}

export function Dock({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const details = useFactory((s) => s.details);
  const { open, later } = useWaits();
  const { projectId } = factory;
  useOutside(isFixed(factory) ? NO_CARDS : factory.cards, details);
  const all = useMemo(() => waitsOf(factory, details, tx), [factory, details, tx]);
  const off = laterIn(later, projectId);
  const waits = all.filter((w) => !isPutOff(w, off));
  const putAside = all.filter((w) => isPutOff(w, off));
  const shown = waits.find((w) => w.key === open) ?? waits[0];
  const section = useRef<HTMLElement>(null);
  // The button that was pressed goes with its question: the keyboard goes on to the next one, and
  // to the question rather than to an answer, so that a key still held answers nothing.
  const moving = useRef(false);
  const at = shown?.key;
  useEffect(() => {
    if (!moving.current) return;
    moving.current = false;
    if (at) section.current?.querySelector<HTMLElement>("[data-question]")?.focus({ preventScroll: true });
    else writeInTalk(talkId());
  }, [at]);
  if (!all.length) return null;
  const blocking = waits.filter((w) => w.blocking).length;
  const others = waits.length - blocking;
  const move = () => void (moving.current = true);
  return (
    <section ref={section} className={styles.dock} aria-label={tx("Waits for you")} data-lead-dock="">
      <header>
        <h4>{tx("Waits for you")}</h4>
        {blocking > 0 && <span className={styles.blocking}>{tx`${blocking} blocking`}</span>}
        {others > 0 && <span className={styles.other}>{tx`${others} not blocking`}</span>}
        {putAside.length > 0 && (
          <button
            type="button"
            className={styles.off}
            onClick={() => {
              move();
              showWait(projectId, ...putAside.map((w) => w.key));
            }}
            {...tooltipAttrs("Show what you put off")}
          >
            {tx`${putAside.length} put off`}
          </button>
        )}
      </header>
      <ul>
        {waits.map((w) => (
          <li key={w.key} className={clsx(w.blocking ? styles.amber : styles.blue, w === shown && styles.open)}>
            {w === shown ? (
              <Open wait={w} project={projectId} onLeave={move} onStay={() => void (moving.current = false)} />
            ) : (
              <button
                type="button"
                className={styles.shut}
                aria-expanded={false}
                onClick={() => {
                  move();
                  useWaits.setState({ open: w.key });
                }}
                {...tooltipAttrs(w.question, undefined, true)}
              >
                <i aria-hidden="true" />
                {w.ref !== null && <code>{w.ref}</code>}
                <span>
                  <CodeText>{w.question}</CodeText>
                </span>
                <Icon name="chevron-down" size={12} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface OpenProps {
  wait: Wait;
  project: string;
  /** Called before it goes, and again when it stays after all. */
  onLeave: () => void;
  onStay: () => void;
}

function Open({ wait, project, onLeave, onStay }: OpenProps) {
  const tx = useTx();
  const question = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [changed, setChanged] = useState(false);
  const { task, blocking, decision, need } = wait;
  const heldRef = wait.ref ?? (decision?.blocks.length ? `#${decision.blocks[0]}` : null);
  return (
    <div role="group" aria-labelledby={question} data-wait={wait.key}>
      <div className={styles.about}>
        <i aria-hidden="true" />
        {task !== null && (
          <button type="button" onClick={() => void openTask(task)} {...tooltipAttrs("Open the task")}>
            {wait.ref}
          </button>
        )}
        <span>{wait.title}</span>
        <small
          {...tooltipAttrs(
            !blocking
              ? tx("The work goes on without your answer")
              : heldRef === null
                ? tx("The work cannot go on until you answer")
                : tx`${heldRef} cannot go on until you answer`,
            undefined,
            true,
          )}
        >
          {blocking ? tx("Blocks it") : tx("Not blocking")}
        </small>
      </div>
      {changed && (
        <p className={styles.changed} role="status">
          {tx("The question changed in the meantime. Read it again.")}
        </p>
      )}
      <h5 ref={heading} id={question} tabIndex={-1} data-question="">
        <LinkedText>{wait.question}</LinkedText>
      </h5>
      {wait.why && (
        <p>
          <LinkedText>{wait.why}</LinkedText>
        </p>
      )}
      {decision ? (
        // A changed question is another one: what was being written for the old one stays in its draft.
        <Answers
          key={`${decision.id}:${decision.revision}`}
          decision={decision}
          later={blocking ? null : () => putOff(project, wait.key)}
          onLeave={onLeave}
          onStay={(stale) => {
            onStay();
            setChanged(stale);
            heading.current?.focus({ preventScroll: true });
          }}
        />
      ) : (
        <div className={styles.answers}>
          {need ? (
            <Button
              size="small"
              aria-haspopup={need.popup ? "dialog" : undefined}
              title={need.tip}
              onClick={(e) => need.run(e.currentTarget)}
            >
              {need.kind === "asks" ? "Reply" : "Open"}
            </Button>
          ) : (
            <Button size="small" variant="primary" onClick={() => void openTask(task!, "overview")}>
              See the Result
            </Button>
          )}
          {!blocking && (
            <Later
              onClick={() => {
                onLeave();
                putOff(project, wait.key);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

const Later = ({ onClick }: { onClick: () => void }) => (
  <Button size="small" variant="ghost" title="It stays on its task" onClick={onClick}>
    Later
  </Button>
);

/** An answer in the person's own words. */
const OWN = "own";

interface AnswersProps {
  decision: Decision;
  later: (() => void) | null;
  onLeave: () => void;
  /** Nothing was decided; `stale` when the question is another one by now. */
  onStay: (stale: boolean) => void;
}

const draftOf = (decision: Decision, option: string) => `decision:${decision.id}:${option}`;

const stillAsked = (id: string) =>
  useFactory.getState().factory?.decisions.some((d) => d.id === id && d.state === "waiting") ?? false;

function Answers({ decision, later, onLeave, onStay }: AnswersProps) {
  const tx = useTx();
  const [writing, setWriting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // From the words back to the button that opened them.
  const answers = useRef<HTMLDivElement>(null);
  const opener = useRef<string | null>(null);
  useEffect(() => {
    if (writing !== null || opener.current === null) return;
    answers.current?.querySelector<HTMLElement>(`[data-answer="${CSS.escape(opener.current)}"]`)?.focus();
    opener.current = null;
  }, [writing]);
  const options = inOrder(decision.options);
  const suggested = suggestedTicket(decision);
  const ticket = options.some(wantsTicket);
  // A ticket the record already names is one press away.
  const asIs = (o: DecisionOption) => !wantsWords(o) || (wantsTicket(o) && suggested !== "");

  const answer = async (option: string, note: string | null) => {
    if (busy) return;
    setBusy(true);
    onLeave();
    const outcome = await answerDecision(decision, option, note);
    setBusy(false);
    if (outcome === "done") {
      if (writing !== null) setDraft(draftOf(decision, writing), "");
    } else if (outcome === "failed" || stillAsked(decision.id)) onStay(outcome === "stale");
    else
      notifications().notify({
        level: "info",
        title: tx("This question was already settled, so your answer changed nothing."),
      });
  };

  if (writing !== null) {
    const forTicket = ticket && writing !== "changes";
    return (
      <Words
        place={draftOf(decision, writing)}
        hint={
          forTicket
            ? tx("Write the ticket's key, such as CRT-719")
            : writing === OWN
              ? tx("Your answer")
              : tx("Say what should change.")
        }
        busy={busy}
        onSend={(text) => {
          const key = forTicket ? ticketIn(text) : null;
          void (key ? answer("link", key) : answer(writing === "changes" ? writing : OWN, text));
        }}
        onCancel={() => {
          opener.current = writing;
          setWriting(null);
        }}
      />
    );
  }
  return (
    <div ref={answers} className={styles.answers}>
      {options.map((o, i) => (
        <Button
          key={o.id}
          data-answer={o.id}
          size="small"
          variant={i === 0 ? "primary" : "secondary"}
          title={o.detail ?? undefined}
          disabled={busy}
          onClick={() => (asIs(o) ? void answer(o.id, wantsTicket(o) ? suggested : null) : setWriting(o.id))}
        >
          {wantsTicket(o) && suggested ? tx`Link ${suggested}` : o.label}
        </Button>
      ))}
      {options.every(asIs) && (
        <Button size="small" variant="ghost" data-answer={OWN} disabled={busy} onClick={() => setWriting(OWN)}>
          Other…
        </Button>
      )}
      {later && (
        <Later
          onClick={() => {
            onLeave();
            later();
          }}
        />
      )}
    </div>
  );
}

interface WordsProps {
  place: string;
  hint: string;
  busy: boolean;
  onSend: (text: string) => void;
  onCancel: () => void;
}

/** What is not sent is kept. */
function Words({ place, hint, busy, onSend, onCancel }: WordsProps) {
  const text = useFactory((s) => s.drafts[place]) ?? "";
  const field = useRef<HTMLTextAreaElement>(null);
  // Escape in the field leaves it, not the whole window.
  useEffect(() => registerKeyClaim((e, stroke) => stroke === "Escape" && e.target === field.current), []);
  const send = () => {
    if (!busy && text.trim()) onSend(text.trim());
  };
  return (
    <form
      className={styles.words}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className={styles.field}>
        <textarea
          ref={field}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person asked to write
          autoFocus
          rows={2}
          aria-label={hint}
          placeholder={hint}
          value={text}
          onChange={(e) => setDraft(place, e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") onCancel();
            else if (e.key === "Enter" && !e.shiftKey) send();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      </div>
      <div className={styles.answers}>
        <Button type="submit" size="small" variant="primary" disabled={busy || !text.trim()}>
          Send
        </Button>
        <Button size="small" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

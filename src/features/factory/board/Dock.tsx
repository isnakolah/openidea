/** What waits for the person, on top of the Lead's message box: one open at a time, answered here. */
import clsx from "clsx";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import { registerKeyClaim } from "@/platform/keymap";
import { executeAction } from "@/platform/actions";
import type { Decision, FactorySnapshot, Fault, TaskCard, TaskDetail } from "@/platform/ipc";
import { previewColors } from "@/editor/lineTokens";
import { Button, Icon, StatusMark, tooltipAttrs } from "@/ui";
import { mo, MotionGroup } from "@/ui/motion";
import { tokenSpans } from "@/ui/tokenSpans";
import { notifications, writeInTalk } from "@/workbench/contributions";
import { talkId } from "../place/context";
import { answerDecision, inOrder, wantsWords, type AnswerOutcome } from "../shared/decide";
import { goesOn } from "../shared/goesOn";
import { aboutTask, plainNames, taskName, withNames } from "../shared/names";
import { useSendKey } from "../shared/sendKey";
import { CodeText, LinkedText } from "../shared/ui";
import { useGrow } from "../shared/useGrow";
import { loadTask, setDraft, useFactory } from "../store";
import { isFirstWork } from "../task/firstWork/model";
import { showFirstWork } from "../task/firstWork/open";
import { openTask } from "../task/open";
import { useBrowserView } from "./browserModel";
import { holdsNothing, isFixed, needYou, needYouText } from "./model";
import { canBeSeen, openFault, placeOfFault, quickAsk, useSeeing } from "./quickRun";
import { isPutOff, laterIn, putOff, showWait, useOutsideWaits, useWaits, waitsOf, type Wait } from "./waits";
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
  const outside = useOutsideWaits();
  const all = useMemo(() => waitsOf(factory, details, tx, outside), [factory, details, tx, outside]);
  const off = laterIn(later, projectId);
  const waits = all.filter((w) => !isPutOff(w, off));
  const putAside = all.filter((w) => isPutOff(w, off));
  const shown = waits.find((w) => w.key === open) ?? waits[0];
  const section = useRef<HTMLElement>(null);
  const frame = useCallback((el: HTMLElement | null) => {
    section.current = el;
    return goesOn(el?.querySelector("ul") ?? null);
  }, []);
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
  const needs = needYou(factory);
  // Words to post and comments to answer: nobody of the team waits for them, so the number does not count them.
  const more = waits.filter((w) => !w.decision && w.task !== null && !needs.cards.has(w.task)).length;
  const move = () => void (moving.current = true);
  return (
    <section ref={frame} className={styles.dock} aria-label={tx("Needs you")} data-lead-dock="">
      <header>
        <h4>
          <StatusMark kind="needsYou" size={12} />
          {needs.count > 0 ? needYouText(tx, needs.count) : tx("Needs you")}
        </h4>
        {more > 0 && (
          <span className={styles.other}>
            {more === 1 ? tx("1 comment to see to") : tx`${more} comments to see to`}
          </span>
        )}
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
      <MotionGroup as="ul" className={styles.list} when={[waits.map((w) => w.key).join(), at]}>
        {waits.map((w) => (
          <li
            key={w.key}
            className={clsx(w.blocking ? styles.amber : styles.blue, w === shown && styles.open)}
            {...mo(`wait:${w.key}`, "row", { size: true })}
          >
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
                {...tooltipAttrs(plainNames(w.question, factory), undefined, true)}
              >
                <i aria-hidden="true" />
                {w.ref !== null && !names(w.ref, withNames(w.question, factory)) && <code>{w.ref}</code>}
                <span>
                  <CodeText>{w.question}</CodeText>
                </span>
                <Icon name="chevron-down" size={12} />
              </button>
            )}
          </li>
        ))}
      </MotionGroup>
    </section>
  );
}

/** The question starts with it, so it does not stand before the question as well. */
const names = (ref: string, question: string) =>
  aboutTask(ref, question) === question && question.toLowerCase().startsWith(ref.toLowerCase());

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
  const card = useFactory((s) => s.factory?.cards.find((c) => c.id === task));
  const quick = decision && quickAsk(decision, card);
  const fault = decision?.fault ?? null;
  // Its result runs in front of the person already.
  const watched = useBrowserView((s) => task !== null && s.watching === task);
  const heldRef = wait.ref ?? (decision?.blocks.length ? taskName(decision.blocks[0]!) : null);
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
              ? decision && holdsNothing(decision)
                ? tx("It is left out until you answer. The work goes on")
                : tx("The work goes on without your answer")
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
      {(wait.why || fault) && (
        <p>
          {wait.why && <LinkedText>{wait.why}</LinkedText>}
          {fault && task !== null && <Where task={task} fault={fault} said={wait.why ?? ""} />}
        </p>
      )}
      {watched && quick && fault?.code && <CodeLine code={fault.code} path={fault.file ?? ""} />}
      {task !== null && canBeSeen(quick) && !watched && decision && <See task={task} question={decision.id} />}
      {decision && task !== null && isFirstWork(decision) ? (
        <div className={styles.answers}>
          <Button
            size="small"
            variant="primary"
            title="Its folder, commands and team are on the page of the task"
            onClick={() => void showFirstWork(task)}
          >
            Open
          </Button>
        </div>
      ) : decision ? (
        // A changed question is another one: what was being written for the old one stays in its draft.
        <Answers
          key={`${decision.id}:${decision.revision}`}
          decision={decision}
          // Its answers are all there are: nobody reads one in other words.
          only={holdsNothing(decision) || quick !== null}
          later={blocking ? null : () => putOff(project, wait.key)}
          onLeave={onLeave}
          onStay={(outcome) => {
            onStay();
            setChanged(outcome === "stale");
            // The page it leads to takes the keyboard.
            if (outcome !== "opened") heading.current?.focus({ preventScroll: true });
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

/** The place that failed, which opens it, and what is wrong there. */
function Where({ task, fault, said }: { task: number; fault: Fault; said: string }) {
  const place = placeOfFault(fault);
  return (
    <>
      {place && (
        <>
          {said && " "}
          <button
            type="button"
            className={styles.where}
            onClick={() => void openFault(task, fault)}
            {...tooltipAttrs(fault.file ?? undefined, undefined, true)}
          >
            {place}
          </button>
        </>
      )}
      {fault.text && !said.includes(fault.text) && ` ${fault.text}`}
    </>
  );
}

/** The line that failed, as the editor colours it. */
function CodeLine({ code, path }: { code: string; path: string }) {
  const tx = useTx();
  const text = code.trim();
  const [colours, setColours] = useState<{ text: string; of: Awaited<ReturnType<typeof previewColors>> } | null>(null);
  useEffect(() => {
    let live = true;
    void previewColors(text, path).then((of) => live && setColours({ text, of }));
    return () => {
      live = false;
    };
  }, [text, path]);
  const known = colours?.text === text ? colours.of : null;
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a long line is scrolled with the arrows
    <div className={styles.code} role="group" aria-label={tx("The line that failed")} tabIndex={0}>
      {tokenSpans(text, 0, text.length, known?.(0, text.length) ?? null)}
    </div>
  );
}

/** Shows the result; the keyboard goes on at the first answer. */
function See({ task, question }: { task: number; question: string }) {
  const { label, icon } = useSeeing();
  return (
    <div className={styles.see}>
      <Button
        size="small"
        icon={icon}
        onClick={() => void executeAction("factory.task.seeRunning", { task, question })}
      >
        {label}
      </Button>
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
  /** There is nothing to put off or to add. */
  only: boolean;
  later: (() => void) | null;
  onLeave: () => void;
  /** Nothing was decided; `stale` when the question is another one by now. */
  onStay: (outcome: AnswerOutcome) => void;
}

const draftOf = (decision: Decision, option: string) => `decision:${decision.id}:${option}`;

const stillAsked = (id: string) =>
  useFactory.getState().factory?.decisions.some((d) => d.id === id && d.state === "waiting") ?? false;

function Answers({ decision, only, later, onLeave, onStay }: AnswersProps) {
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

  const answer = async (option: string, note: string | null) => {
    if (busy) return;
    setBusy(true);
    onLeave();
    const outcome = await answerDecision(decision, option, note);
    setBusy(false);
    if (outcome === "done") {
      if (writing !== null) setDraft(draftOf(decision, writing), "");
    } else if (outcome === "failed" || stillAsked(decision.id)) onStay(outcome);
    else
      notifications().notify({
        level: "info",
        title: tx("This question was already settled, so your answer changed nothing."),
      });
  };

  if (writing !== null)
    return (
      <Words
        place={draftOf(decision, writing)}
        hint={writing === OWN ? tx("Your answer") : tx("Say what should change.")}
        busy={busy}
        onSend={(text) => void answer(writing, text)}
        onCancel={() => {
          opener.current = writing;
          setWriting(null);
        }}
      />
    );
  return (
    <div ref={answers} className={styles.answers}>
      {options.map((o, i) => (
        <Button
          key={o.id}
          data-answer={o.id}
          size="small"
          variant={i === 0 ? "primary" : "secondary"}
          title={o.detail ? plainNames(o.detail) : undefined}
          disabled={busy}
          onClick={() => (wantsWords(o) ? setWriting(o.id) : void answer(o.id, null))}
        >
          {plainNames(o.label)}
        </Button>
      ))}
      {!only && !options.some(wantsWords) && (
        <Button size="small" variant="ghost" data-answer={OWN} disabled={busy} onClick={() => setWriting(OWN)}>
          Other…
        </Button>
      )}
      {!only && later && (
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
  useGrow(field, text);
  const sends = useSendKey();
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
            else if (sends(e)) send();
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

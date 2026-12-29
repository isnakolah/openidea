/** Where the person is needed: the amber bell, and the question with its answers in a popover. */
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Decision, DecisionKind, DecisionOption } from "@/platform/ipc";
import { Button, Icon, IconButton, Popup, tooltipAttrs } from "@/ui";
import { PopupDocument } from "@/ui/popupDocument";
import { notifications } from "@/workbench/contributions";
import { ErrorBoundary } from "@/workbench/ErrorBoundary";
import { sayAnswered } from "../board/answered";
import { useBrowserView } from "../board/browserModel";
import { holdsNothing, isFixed } from "../board/model";
import { SeeResult, WhereItFailed } from "../board/QuickParts";
import { canBeSeen, quickAsk } from "../board/quickRun";
import { setDraft, useFactory } from "../store";
import { isFirstWork } from "../task/firstWork/model";
import { showFirstWork } from "../task/firstWork/open";
import { answerDecision, inOrder, wantsWords } from "./decide";
import { duration, useNow } from "./format";
import { ProofTag } from "./Message";
import styles from "./NeedsBadge.module.css";
import { plainNames, titleBeside } from "./names";
import { useSendKey } from "./sendKey";
import { LinkedText, TaskRef } from "./ui";
import { useGrow } from "./useGrow";
import { inOneVoice } from "./voice";

const LABELS: Record<DecisionKind, string> = {
  protected: "Needs your permission",
  limit: "Needs your permission",
  result: "Needs your go-ahead",
  publish: "Needs your go-ahead",
  pullRequest: "Needs your go-ahead",
  plan: "Needs your decision",
  choice: "Needs your decision",
  stuck: "Needs your decision",
  ticket: "Needs your decision",
  firstWork: "Needs your go-ahead",
  brief: "Needs your go-ahead",
  wrongRepository: "Needs your decision",
};

interface Asked {
  decision: Decision;
  anchor: HTMLElement;
}

const useAsked = create<{ asked: Asked | null }>(() => ({ asked: null }));
const close = () => useAsked.setState({ asked: null });

let mounted = false;

/**
 * Opens the question over `anchor`; again on the same control closes it. It has a root of its own:
 * inside a card its presses and keys would reach the card too.
 */
export function openNeed(decision: Decision, anchor: HTMLElement): void {
  const { asked } = useAsked.getState();
  if (asked?.anchor === anchor && asked.decision.id === decision.id) return close();
  if (!mounted) {
    mounted = true;
    const host = document.createElement("div");
    host.dataset.factoryQuestion = "";
    document.body.append(host);
    createRoot(host).render(<OpenQuestion />);
  }
  // WebKit does not focus a pressed button, and the popover gives focus back to what had it.
  anchor.focus({ preventScroll: true });
  useAsked.setState({ asked: { decision, anchor } });
}

function OpenQuestion() {
  const asked = useAsked((s) => s.asked);
  if (!asked) return null;
  return (
    <ErrorBoundary key={asked.decision.id} name="factory question">
      <PopupDocument.Provider value={asked.anchor.ownerDocument}>
        <Question {...asked} />
      </PopupDocument.Provider>
    </ErrorBoundary>
  );
}

export interface NeedsBadgeProps {
  decision: Decision;
  variant?: "card" | "row" | "icon";
}

export function NeedsBadge({ decision, variant = "card" }: NeedsBadgeProps) {
  const tx = useTx();
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const open = useAsked((s) => button !== null && s.asked?.anchor === button);
  const label = tx(LABELS[decision.kind]);
  const icon = variant === "icon";
  return (
    <button
      ref={setButton}
      type="button"
      className={clsx(styles.badge, styles[variant])}
      aria-label={icon ? label : undefined}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        openNeed(decision, e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
      }}
      {...tooltipAttrs(plainNames(inOneVoice(decision.question)), undefined, true)}
    >
      <Icon name="bell" size={icon ? 14 : 12} />
      {!icon && <span>{label}</span>}
    </button>
  );
}

/** `asked` as the window's copy has it now. */
const inRecord = ({ factory, details }: ReturnType<typeof useFactory.getState>, { id, task }: Decision) =>
  factory?.decisions.find((d) => d.id === id) ??
  (task === null ? undefined : details.get(task)?.decisions.find((d) => d.id === id));

/** A card whose question was just answered has no bell any more: focus goes to the card's name, which opens it. */
function focusCard(card: string | undefined, anchor: HTMLElement) {
  requestAnimationFrame(() => {
    const { activeElement, body } = anchor.ownerDocument;
    if (anchor.isConnected || (activeElement && activeElement !== body)) return;
    // The answer may have moved the card to another column.
    if (card)
      anchor.ownerDocument.querySelector<HTMLElement>(`[data-card="${card}"] > button`)?.focus({ preventScroll: true });
  });
}

function Question({ decision: asked, anchor }: Asked) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const found = useFactory((s) => inRecord(s, asked));
  // A question this window's copy never held is shown as it was given.
  const [held] = useState(found !== undefined);
  const decision = found ?? asked;
  const settled = found ? found.state !== "waiting" : held;
  const here = useFactory((s) => s.openTask);
  const [from] = useState(here);
  const [writing, setWriting] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const now = useNow();
  const { task } = decision;
  const card = factory && [...factory.cards, ...factory.setAside].find((c) => c.id === task);
  const quick = quickAsk(decision, card ?? undefined);
  const fault = decision.fault ?? null;
  // Its result runs in front of the person already.
  const watched = useBrowserView((s) => task !== null && s.watching === task);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (settled || here !== from || !anchor.isConnected) close();
  }, [settled, here, from, anchor, factory]);

  /** Back from the words to the answers; the field that had focus goes. */
  const unwrite = () => {
    heading.current?.focus();
    setWriting(null);
  };

  const choose = async (option: DecisionOption, note: string | null) => {
    if (busy) return;
    setBusy(true);
    const name = anchor.closest<HTMLElement>("[data-card]")?.dataset.card;
    const outcome = await answerDecision(decision, option.id, note);
    setBusy(false);
    if (outcome === "failed") return;
    // The page it leads to has the question.
    if (outcome === "opened") return close();
    if (outcome === "stale" && inRecord(useFactory.getState(), asked)?.state === "waiting") {
      unwrite();
      setChanged(true);
      return;
    }
    if (outcome === "stale")
      notifications().notify({
        level: "info",
        title: tx("This question was already settled, so your answer changed nothing."),
      });
    else {
      if (note !== null) setDraft(draftOf(decision, option), "");
      sayAnswered(decision, option, quick !== null);
    }
    if (useAsked.getState().asked?.decision.id === asked.id) close();
    focusCard(name, anchor);
  };

  const off =
    factory && isFixed(factory)
      ? factory.host.connected
        ? tx("This board shows its work and changes nothing.")
        : tx`Lost the connection to ${factory.host.name}.`
      : null;
  const options = inOrder(decision.options);
  const words = options.find((o) => o.id === writing);
  const question = plainNames(inOneVoice(decision.question));
  return (
    <Popup
      open
      onClose={close}
      anchor={anchor}
      offset={6}
      role="dialog"
      aria-label={question}
      trapFocus
      className={styles.question}
    >
      <div className={styles.head}>
        <Icon name="bell" size={14} className={styles.bell} />
        {task !== null && (
          <span className={styles.number}>
            <TaskRef id={task} />
          </span>
        )}
        <span className={styles.title}>{card ? titleBeside(card) : task === null ? factory?.title : null}</span>
        {holdsNothing(decision) ? (
          <span
            className={styles.free}
            {...tooltipAttrs(tx("It is left out until you answer. The work goes on"), undefined, true)}
          >
            {tx("Not blocking")}
          </span>
        ) : (
          <span className={styles.waited}>{tx`waits ${duration(now - decision.askedMs)}`}</span>
        )}
        <IconButton icon="close" size="small" title="Close" onClick={close} />
      </div>
      {changed && (
        <p className={styles.changed} role="status">
          {tx("The question changed before your answer arrived, so nothing was decided. This is how it stands now.")}
        </p>
      )}
      {/* Focus starts here, not on an answer: a key still held from opening it must not decide. */}
      <h3 ref={heading} tabIndex={-1} data-autofocus="">
        <LinkedText>{decision.question}</LinkedText>
      </h3>
      {(decision.why || fault) && (
        <p>
          {decision.why && <LinkedText>{decision.why}</LinkedText>}
          {fault && task !== null && (
            <WhereItFailed task={task} fault={fault} said={decision.why ?? ""} onOpen={close} />
          )}
        </p>
      )}
      {decision.recommendation && (
        <p>
          <b>{tx("The Lead suggests:")}</b> <LinkedText>{decision.recommendation}</LinkedText>
        </p>
      )}
      {decision.impact.length > 0 && (
        <ul className={styles.impact}>
          {decision.impact.map((line) => (
            <li key={line}>
              <LinkedText>{line}</LinkedText>
            </li>
          ))}
        </ul>
      )}
      {decision.proof.length > 0 && (
        <div
          className={styles.proof}
          onClickCapture={(e) => {
            // What it opens would be under the question.
            if ((e.target as Element).closest("button:enabled")) close();
          }}
        >
          {decision.proof.map((p) => (
            <ProofTag key={p.digest} proof={p} />
          ))}
        </div>
      )}
      {decision.diff && task !== null && (
        <Button
          size="small"
          variant="ghost"
          className={styles.change}
          disabled={factory?.host.connected === false}
          onClick={() => {
            close();
            void executeAction("factory.changes.proposal", { task, decision: decision.id });
          }}
        >
          Show What It Changes
        </Button>
      )}
      {task !== null && canBeSeen(quick) && !watched && <SeeResult task={task} question={decision.id} onOpen={close} />}
      {off && <p role="status">{off}</p>}
      {isFirstWork(decision) && task !== null ? (
        <div className={styles.answers}>
          <Button
            size="small"
            variant="primary"
            title="Its folder, commands and team are on the page of the task"
            onClick={() => {
              close();
              void showFirstWork(task);
            }}
          >
            Open
          </Button>
        </div>
      ) : words ? (
        <Words
          key={words.id}
          decision={decision}
          option={words}
          busy={busy || off !== null}
          onSend={(note) => void choose(words, note)}
          onCancel={unwrite}
        />
      ) : (
        <div className={styles.answers}>
          {options.map((o, i) => (
            <Button
              key={o.id}
              size="small"
              variant={i === 0 ? "primary" : "secondary"}
              title={o.detail ? plainNames(o.detail) : undefined}
              disabled={busy || off !== null}
              onClick={() => (wantsWords(o) ? setWriting(o.id) : void choose(o, null))}
            >
              {plainNames(o.label)}
            </Button>
          ))}
        </div>
      )}
    </Popup>
  );
}

const draftOf = (decision: Decision, option: DecisionOption) => `decision:${decision.id}:${option.id}`;

interface WordsProps {
  decision: Decision;
  option: DecisionOption;
  busy: boolean;
  onSend: (note: string) => void;
  onCancel: () => void;
}

/** What the answer needs said: what should change. Unsent words are kept. */
function Words({ decision, option, busy, onSend, onCancel }: WordsProps) {
  const tx = useTx();
  const place = draftOf(decision, option);
  const text = useFactory((s) => s.drafts[place]) ?? "";
  const [wrong, setWrong] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useGrow(field, text);
  const sends = useSendKey();
  const hint = tx("Say what should change.");
  const write = (words: string) => {
    setWrong(false);
    setDraft(place, words);
  };
  const send = () => {
    if (busy) return;
    const note = text.trim();
    if (note) onSend(note);
    else setWrong(true);
  };
  return (
    <form
      className={styles.words}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <textarea
        ref={field}
        autoFocus
        rows={2}
        aria-label={tx(option.label)}
        aria-invalid={wrong || undefined}
        placeholder={hint}
        value={text}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (!sends(e)) return;
          e.preventDefault();
          send();
        }}
      />
      {wrong && (
        <p className={styles.wrong} role="alert">
          {hint}
        </p>
      )}
      <div className={styles.answers}>
        <Button type="submit" size="small" variant="primary" disabled={busy}>
          {plainNames(option.label)}
        </Button>
        <Button size="small" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

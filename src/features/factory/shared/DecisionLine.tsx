/** One quiet line for what the Lead decided or the Factory did by itself: who, what, why, and the way back. */
import clsx from "clsx";
import { memo, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { LeadChange, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Fold, Icon, IconButton, tooltipAttrs } from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import { askLeadAbout } from "../board/leadAsk";
import { isFixed } from "../board/model";
import { act, useFactory } from "../store";
import type { HistoryLine } from "../task/historyLines";
import { HistoryWords } from "../task/HistoryWords";
import { MiddleCut } from "../task/MiddleCut";
import styles from "./DecisionLine.module.css";
import {
  decisionText,
  decisionWords,
  makerOf,
  rememberWork,
  THING,
  workToPutBack,
  type Decided,
  type Said,
  type Thing,
} from "./decisionWords";
import { clock, clockOrDay, when } from "./format";
import { taskTitle } from "./names";
import { askedFor } from "./onWord";
import { ticketOf } from "./ticketSummary";
import { openWork, workOn } from "./ticketWork";
import { ChangeRows, TaskRef } from "./ui";

/** Who decided, for the pointer and a screen reader; the line itself does not say it. */
function By({ decided: { by, change } }: { decided: Decided }) {
  const tx = useTx();
  if (by === "you") return <RoleFace role="person" size={16} />;
  if (by === "factory") {
    const label = tx("Done by the Factory");
    return (
      <span role="img" aria-label={label} {...tooltipAttrs(label, undefined, true)}>
        <Icon name="board-columns" size={14} />
      </span>
    );
  }
  const asked = change && askedFor(change);
  return <RoleFace role="lead" size={16} title={asked ? tx("Done because you asked") : tx("Decided by the Lead")} />;
}

/** What opens the thing, where something does. */
function useOpen(
  thing: Thing | undefined,
  change: string | null,
  key: string | null,
  detail: TaskDetail | undefined,
): (() => void) | undefined {
  const work = useFactory((s) => {
    if (!key) return undefined;
    return workOn(s.factory, key).find(
      (w) => w.change === change || (thing?.of === "pullRequest" && w.kind === "pullRequest" && w.target === thing.id),
    );
  });
  switch (thing?.of) {
    case "branch":
      return () => void executeAction("vcs.showLog", { branch: thing.label });
    case "ticket": {
      const url = detail?.ticket?.key === thing.key ? detail.ticket.url : null;
      return url ? () => void openExternalUrl(url) : undefined;
    }
    case "task":
      return () => void executeAction("factory.task.open", { task: thing.id });
    case "pullRequest": {
      const own = detail?.card.pullRequest;
      const url = work?.url ?? (String(own?.id) === thing.id ? own?.url : null);
      return url ? () => void openExternalUrl(url) : undefined;
    }
    case "commits":
    case "conversation":
      return work && (() => openWork(work));
    default:
      return undefined;
  }
}

const Words = ({ text }: { text: string }) =>
  text && (
    <span className={styles.words}>
      <HistoryWords line={{ text, recorded: true }} />
    </span>
  );

/** The sentence, with the thing in it as a chip or a link. */
function Act({ said, open }: { said: Said; open: (() => void) | undefined }) {
  const { text, thing } = said;
  const title = useFactory((s) => {
    if (thing?.of !== "task") return null;
    const card = [...(s.factory?.cards ?? []), ...(s.factory?.setAside ?? [])].find((c) => c.id === thing.id);
    return card ? taskTitle(card) : null;
  });
  if (!thing) return <Words text={text} />;
  const [before = "", after = ""] = text.split(THING);
  const code = thing.of === "branch" || thing.of === "model";
  const label = title ?? thing.label;
  const name: ReactNode =
    thing.of === "branch" ? <MiddleCut text={label} /> : <span className={styles.name}>{label}</span>;
  const look = clsx(styles.thing, code && styles.code);
  const tip = tooltipAttrs(thing.tip ?? label, undefined, true);
  return (
    <>
      <Words text={before} />
      {open ? (
        <button type="button" className={look} onClick={open} {...tip}>
          {name}
        </button>
      ) : (
        <span className={look} {...tip}>
          {name}
        </span>
      )}
      <Words text={after} />
    </>
  );
}

/** A move of the ticket, as History words it, with its marks. */
function Step({ line }: { line: HistoryLine }) {
  const words = <HistoryWords line={line} />;
  return line.open ? (
    <button type="button" className={styles.step} onClick={line.open}>
      {words}
    </button>
  ) : (
    <span className={styles.step}>{words}</span>
  );
}

interface DecisionLineProps {
  decided: Decided;
  /** Its task's page; without it what is known of the task comes from the board. */
  detail?: TaskDetail;
  task: number | null;
  /** `null` under a message, which says who and when itself. */
  atMs: number | null;
  /** Nothing can be done about it here. */
  reading: boolean;
  /** Among decisions about other tasks and days: it names its task and its day. */
  alone?: boolean;
  /** It stands in the row of its task, which says the name. */
  inRow?: boolean;
  kind?: string;
  className?: string;
  /** Writes about it, where there is a box to write in; `text` is what it says. */
  onReply?: (text: string) => void;
}

export const DecisionLine = memo(function DecisionLine({
  decided,
  detail,
  task,
  atMs,
  reading,
  alone = false,
  inRow = false,
  kind,
  className,
  onReply,
}: DecisionLineProps) {
  const tx = useTx();
  const row = useRef<HTMLDivElement>(null);
  const why = useId();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const { change, step } = decided;
  const said = useMemo(() => decisionWords(decided, tx), [decided, tx]);
  const plain = step ? step.text.replace(/\*\*|`/g, "") : decisionText(said);
  const ticket = useFactory((s) => {
    const { cards = [], setAside = [] } = s.factory ?? {};
    const card = detail?.card ?? [...cards, ...setAside].find((c) => c.id === task);
    return detail?.ticket?.key ?? (card ? ticketOf(card) : null);
  });
  const opens = useOpen(said.thing, change?.id ?? null, ticket, detail);
  const back = useFactory((s) => (ticket ? workToPutBack(decided, workOn(s.factory, ticket)) : null));
  const undone = !!change?.undone;
  /** A change of a text shows what it was and is. */
  const edited = !!(change?.before ?? change?.after) && said.thing?.of !== "model";

  /** Its words name the task already, or it has none. */
  const named =
    task === null ||
    !alone ||
    inRow ||
    said.thing?.of === "task" ||
    (said.thing?.of === "ticket" && said.thing.key === ticket) ||
    new RegExp(`#${task}(?!\\d)`).test(said.text) ||
    (!!ticket && said.text.split(/[^\w-]+/).includes(ticket));

  const send = async (action: Parameters<typeof act>[0]) => {
    setBusy(true);
    const done = await act(action);
    setBusy(false);
    // The button is gone, or is another one now.
    if (done) row.current?.focus({ preventScroll: true });
  };
  const undo = () => {
    if (!change || busy) return;
    if (ticket) rememberWork(change.id, workOn(useFactory.getState().factory, ticket));
    void send({ type: "undoChange", change: change.id });
  };
  const redo = () => {
    if (back && task !== null && !busy) void send({ type: "putBackWork", task, work: back });
  };

  return (
    <>
      <div
        ref={row}
        tabIndex={-1}
        className={clsx(styles.row, className, undone && styles.undone)}
        data-kind={kind}
        data-decided={decided.by}
        data-undone={undone || undefined}
      >
        {atMs !== null && (
          <span className={styles.sign}>
            <By decided={decided} />
          </span>
        )}
        {!named && (
          <span className={styles.of}>
            <TaskRef id={task} />
          </span>
        )}
        <span className={styles.act}>{step ? <Step line={step} /> : <Act said={said} open={opens} />}</span>
        {undone ? (
          <span
            className={styles.reason}
            {...tooltipAttrs(
              decided.undoneMs === null ? undefined : tx`You undid it, ${when(decided.undoneMs)}`,
              undefined,
              true,
            )}
          >
            {decided.asked ? tx("The Lead was asked to undo it") : tx("Undone")}
          </span>
        ) : (
          said.reason && <span className={styles.reason}>{said.reason}</span>
        )}
        {(said.more.length > 0 || edited) && (
          <IconButton
            icon="info"
            iconSize={12}
            className={styles.why}
            title={edited ? "Show What Changed" : "Why"}
            aria-expanded={open}
            aria-controls={why}
            onClick={() => setOpen(!open)}
            {...(!edited && tooltipAttrs(said.more.join("\n").replace(/\*\*|`/g, ""), undefined, true))}
          />
        )}
        <span className={styles.actions}>
          {!reading && onReply && (
            <IconButton
              icon="comment-reply"
              iconSize={14}
              title="Reply or Ask About It"
              aria-label={tx`Reply or ask about it: ${plain}`}
              onClick={() => onReply(plain)}
            />
          )}
          {!reading && change?.undoable && !undone && (
            <IconButton
              icon="undo"
              iconSize={14}
              title="Undo"
              aria-label={tx`Undo: ${plain}`}
              aria-busy={busy}
              onClick={undo}
            />
          )}
          {!reading && back && (
            <IconButton
              icon="redo"
              iconSize={14}
              title="Redo"
              aria-label={tx`Redo: ${plain}`}
              aria-busy={busy}
              onClick={redo}
            />
          )}
        </span>
        {atMs !== null && (
          <time {...(alone && tooltipAttrs(when(atMs), undefined, true))}>
            {alone ? clockOrDay(atMs) : clock(atMs)}
          </time>
        )}
      </div>
      <Fold open={open} id={why}>
        <div className={clsx(styles.more, atMs === null && styles.under)}>
          {said.more.map((text) => (
            <p key={text}>
              <HistoryWords line={{ text, recorded: true }} />
            </p>
          ))}
          {edited && change && <ChangeRows change={change} />}
        </div>
      </Fold>
    </>
  );
});

interface ToldDecisionProps {
  change: LeadChange;
  /** The message that tells it, which it stands under; without one the line says itself who, when and for which task. */
  message?: string;
  /** Nothing can be done about it here, whatever the factory's state. */
  fixed?: boolean;
  /** It stands in the row of its task. */
  inRow?: boolean;
  /** The window has no Lead to write to. */
  mute?: boolean;
}

/** The same line outside a task's activity: in the Lead's talk, and in lists of what was decided. */
export function ToldDecision({ change, message, fixed = false, inRow = false, mute = false }: ToldDecisionProps) {
  const reading = useFactory((s) => fixed || !s.factory || isFixed(s.factory));
  const asked = useFactory(
    (s) =>
      !!s.factory?.leadTalk.some((m) => m.author === "You" && m.text === `@Lead Please take this back: ${change.what}`),
  );
  const { task } = change;
  const detail = useFactory((s) => (task === null ? undefined : s.details.get(task)));
  const alone = message === undefined;
  const by = alone ? makerOf(change) : "lead";
  const tx = useTx();
  const label = by === "factory" ? tx("Done by the Factory") : tx("Decided by the Lead");
  const decided = useMemo(
    // In a list it is about another page than its own: it needs its whole words.
    (): Decided => ({
      by,
      what: change.what,
      change,
      message: message ?? change.id,
      step: null,
      undoneMs: null,
      asked,
    }),
    [by, change, message, asked],
  );
  return (
    <DecisionLine
      decided={decided}
      detail={detail}
      task={task}
      atMs={alone ? change.atMs : null}
      alone={alone}
      inRow={inRow}
      reading={reading}
      onReply={mute ? undefined : (text) => askLeadAbout({ label, text, task })}
    />
  );
}

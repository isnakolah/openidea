/** The brief on a ticket's page: which repositories it needs, what is still open, and its one button. */
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useT, useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import {
  Button,
  Icon,
  IconButton,
  Input,
  SegmentedControl,
  Select,
  tooltipAttrs,
} from "@/ui";
import { isFixed } from "../../board/model";
import { ask, askArchitect } from "../../manage/repositories/ask";
import { useNetwork } from "../../manage/repositories/model";
import { worded } from "../../shared/hostWords";
import { nameOf } from "../../shared/names";
import { RoleFace } from "../../shared/RoleFace";
import type { RepositoryId } from "../../shared/repositoryTypes";
import { ticketOf } from "../../shared/ticketSummary";
import { CodeText, LinkedText } from "../../shared/ui";
import { loadTask, setDraft, useFactory } from "../../store";
import { chooseFor } from "../firstWork/choose";
import { takeAskedFor, useAskedFor } from "../firstWork/open";
import { Marked } from "../HistoryWords";
import { approveBrief, planAgain } from "./act";
import { addMenu } from "./menus";
import {
  answerDraft,
  canApprove,
  changing,
  chosenIn,
  landingDraft,
  shownAs,
  stagesOf,
  undoOf,
  type Chosen,
} from "./model";
import { Evidence, Rows } from "./Rows";
import {
  briefOf,
  type Brief as BriefOf,
  type BriefQuestion,
  type LandingWay,
} from "./types";
import {
  approveNote,
  approveWord,
  landingNote,
  LANDING_WORDS,
  lineOf,
  readWords,
} from "./words";
import styles from "./Brief.module.css";

interface PartProps {
  detail: TaskDetail;
  brief: BriefOf;
  factory: FactorySnapshot;
}

/** The section takes the keyboard when somebody comes for it, from the board or the Dock. */
function useCalled(task: number, section: RefObject<HTMLElement | null>): void {
  const wanted = useAskedFor((s) => s?.task === task);
  useEffect(() => {
    if (!wanted) return;
    // After the page itself, which takes the keyboard as it opens.
    const frame = requestAnimationFrame(() => {
      if (!takeAskedFor(task)) return;
      section.current?.scrollIntoView({ block: "nearest" });
      section.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted, task, section]);
}

function Question({
  task,
  question,
  answer,
  fixed,
}: {
  task: number;
  question: BriefQuestion;
  answer: string | undefined;
  fixed: boolean;
}) {
  const tx = useTx();
  const drafts = useFactory((s) => s.drafts);
  const { id, text, options } = question;
  const place = answerDraft(task, id);
  return (
    <li
      className={styles.question}
      data-question={id}
      data-waits={answer === undefined || undefined}
    >
      <Icon name={answer === undefined ? "bell" : "check"} size={14} />
      <span>
        <LinkedText>{text}</LinkedText>
      </span>
      {options.length > 0 ? (
        <SegmentedControl
          className={styles.options}
          aria-label={text}
          value={answer ?? null}
          disabled={fixed}
          options={options.map((o) => ({
            value: o.id,
            label: o.label,
            detail: o.recommended
              ? tx("The Architect suggests this")
              : undefined,
          }))}
          onChange={(option) => setDraft(place, option)}
        />
      ) : (
        <Input
          className={styles.answer}
          aria-label={text}
          placeholder={tx("Your answer")}
          value={drafts[place] ?? question.answer ?? ""}
          readOnly={fixed}
          onChange={(e) => setDraft(place, e.target.value)}
        />
      )}
    </li>
  );
}

const WAYS = Object.keys(LANDING_WORDS) as LandingWay[];

function Landing({
  task,
  brief,
  way,
  fixed,
}: {
  task: number;
  brief: BriefOf;
  way: LandingWay;
  fixed: boolean;
}) {
  const tx = useTx();
  const id = useId();
  const parts = changing(brief).length;
  const note = landingNote(way, parts);
  return (
    <div className={styles.landing}>
      <label htmlFor={id}>{tx("How it lands")}</label>
      <Select
        id={id}
        className={styles.way}
        aria-label={tx("How it lands")}
        value={way}
        disabled={fixed}
        options={WAYS.map((value) => ({ value, label: LANDING_WORDS[value] }))}
        onChange={(to) => setDraft(landingDraft(task), to)}
      />
      {note ? (
        <span className={styles.note}>{note}</span>
      ) : (
        <ol className={styles.steps}>
          {stagesOf(brief).map(({ repositories, why }, i) => (
            <li key={repositories[0]!.repository}>
              {i > 0 && <Icon name="arrow-right" size={12} />}
              <span
                className={styles.step}
                {...tooltipAttrs(why.join("\n"), undefined, true)}
              >
                {repositories.map((r) => r.name).join(", ")}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** What the factory did by itself on the way; each can be taken back. */
function Kept({
  task,
  brief,
  fixed,
}: {
  task: number;
  brief: BriefOf;
  fixed: boolean;
}) {
  const tx = useTx();
  const lines = brief.kept.filter((k) => !k.undone);
  if (lines.length === 0) return null;
  const undo = async (id: string) => {
    if (await ask({ type: "undoKnowledge", change: id, keep: "mine" }))
      await loadTask(task).catch(() => undefined);
  };
  return (
    <ul className={styles.kept}>
      {lines.map(({ id, text }) => (
        <li key={id}>
          <Icon name="plus" size={12} />
          <span>
            <CodeText>{text}</CodeText>
          </span>
          {!fixed && (
            <IconButton
              icon="undo"
              size="small"
              iconSize={14}
              title="Undo"
              aria-label={tx`Undo: ${worded(text)}`}
              onClick={() => void undo(id)}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function Asks({ detail, brief, factory }: PartProps) {
  const t = useT();
  const tx = useTx();
  const { card } = detail;
  const task = card.id;
  const drafts = useFactory((s) => s.drafts);
  const section = useRef<HTMLElement>(null);
  const ids = useId();
  const [busy, setBusy] = useState(false);
  const fixed = isFixed(factory);
  useCalled(task, section);

  const chosen: Chosen = chosenIn(brief, task, drafts);
  const parts = changing(brief).length;
  const ready = canApprove(brief, chosen);
  const inJira = ticketOf(card) !== null;
  const tip = !ready
    ? tx("First settle what is marked")
    : parts > 1 && inJira
      ? tx`Sub-tasks of ${ticketOf(card)} in Jira, one for each repository that changes`
      : undefined;
  const approve = async () => {
    if (busy || !ready) return;
    setBusy(true);
    await approveBrief(task, brief, chosen);
    setBusy(false);
  };
  /** A button that went with its answer leaves the keyboard on its row, or on the brief. */
  const land = (repository: RepositoryId | null) =>
    requestAnimationFrame(() => {
      const root = section.current;
      if (
        !root ||
        (document.activeElement && document.activeElement !== document.body)
      )
        return;
      const row = [
        ...root.querySelectorAll<HTMLElement>("[data-brief-row]"),
      ].find((el) => el.dataset.briefRow === repository);
      (row?.querySelector<HTMLElement>("[data-toggle]") ?? root).focus({
        preventScroll: true,
      });
    });

  return (
    <section
      ref={section}
      className={styles.brief}
      aria-labelledby={`${ids}:title`}
      data-brief="asks"
      data-waits=""
      tabIndex={-1}
    >
      <header>
        <RoleFace role="architect" size={18} />
        <h2 id={`${ids}:title`}>{t("factory.brief.title")}</h2>
        <span className={styles.about}>{readWords(brief)}</span>
        {!fixed && (
          <IconButton
            icon="plus"
            size="small"
            iconSize={14}
            title="Add a Repository"
            aria-haspopup="menu"
            onClick={(e) =>
              addMenu(e.currentTarget, factory, task, brief.rows, () =>
                land(null),
              )
            }
          />
        )}
        <IconButton
          icon="toolwindow-comments"
          size="small"
          iconSize={14}
          title="Ask the Architect"
          onClick={() => askArchitect(nameOf(card))}
        />
      </header>
      <Rows
        task={task}
        rows={brief.rows}
        factory={factory}
        fixed={fixed}
        onChanged={land}
      />
      {brief.questions.length > 0 && (
        <ul className={styles.questions} aria-label={tx("Questions")}>
          {brief.questions.map((q) => (
            <Question
              key={q.id}
              task={task}
              question={q}
              answer={chosen.answers[q.id]}
              fixed={fixed}
            />
          ))}
        </ul>
      )}
      {parts > 1 && (
        <Landing task={task} brief={brief} way={chosen.landing} fixed={fixed} />
      )}
      <Kept task={task} brief={brief} fixed={fixed} />
      {brief.trouble && (
        <p className={styles.trouble}>
          <Icon name="warning" size={14} />
          <span>
            <LinkedText>{brief.trouble}</LinkedText>
          </span>
        </p>
      )}
      <footer>
        {/* It stays reachable while something is open, and says what. */}
        <Button
          variant="primary"
          className={styles.go}
          disabled={fixed}
          aria-disabled={!ready || busy || undefined}
          aria-busy={busy || undefined}
          aria-describedby={`${ids}:note`}
          onClick={() => void approve()}
          {...tooltipAttrs(tip, undefined, true)}
        >
          {approveWord(brief)}
        </Button>
        <span id={`${ids}:note`} className={styles.note} role="status">
          {approveNote(brief, chosen, inJira)}
        </span>
      </footer>
    </section>
  );
}

/** A settled brief in one line; what it went by opens under it. */
function Line({ detail, brief, factory }: PartProps) {
  const t = useT();
  const tx = useTx();
  const { card } = detail;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const section = useRef<HTMLElement>(null);
  const network = useNetwork();
  const id = useId();
  const fixed = isFixed(factory);
  useCalled(card.id, section);
  const approved = brief.state === "approved";
  const [first] = changing(brief);
  const undo = undoOf(detail, brief, factory);
  const takeBack = async () => {
    if (busy) return;
    setBusy(true);
    await planAgain(
      card.id,
      undo === "placed" ? (first?.repository ?? null) : null,
    );
    setBusy(false);
  };
  const words = approved
    ? [tx("Show"), tx("Hide")]
    : [tx("Why"), tx("Hide why")];
  return (
    <section
      ref={section}
      className={styles.settled}
      aria-label={t("factory.brief.title")}
      data-brief="line"
      tabIndex={-1}
    >
      <div className={styles.placed}>
        <RoleFace role="architect" size={18} />
        <span
          {...tooltipAttrs(
            brief.why ? worded(brief.why) : undefined,
            undefined,
            true,
          )}
        >
          <Marked text={lineOf(brief)} />
        </span>
        <button
          type="button"
          className={styles.link}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
        >
          {words[open ? 1 : 0]}
        </button>
        {!fixed && undo && (
          <IconButton
            icon="undo"
            size="small"
            iconSize={14}
            title={
              undo === "placed" && first
                ? tx`Not in ${first.name}. Plan it again`
                : tx("Take the approval back")
            }
            aria-disabled={busy || undefined}
            onClick={() => void takeBack()}
          />
        )}
      </div>
      {open && (
        <div id={id} className={styles.why}>
          {approved ? (
            <Rows
              task={card.id}
              rows={brief.rows}
              factory={factory}
              fixed
              onChanged={() => {}}
            />
          ) : (
            <>
              {brief.why && (
                <p>
                  <LinkedText>{brief.why}</LinkedText>
                </p>
              )}
              {first && <Evidence row={first} network={network} />}
            </>
          )}
        </div>
      )}
      <Kept task={card.id} brief={brief} fixed={fixed} />
    </section>
  );
}

function Failed({ detail, brief, factory }: PartProps) {
  const t = useT();
  const tx = useTx();
  const { card } = detail;
  const [busy, setBusy] = useState(false);
  const section = useRef<HTMLElement>(null);
  const fixed = isFixed(factory);
  useCalled(card.id, section);
  const again = async () => {
    if (busy) return;
    setBusy(true);
    await planAgain(card.id);
    setBusy(false);
  };
  return (
    <section
      ref={section}
      className={styles.brief}
      aria-label={t("factory.brief.title")}
      data-brief="failed"
      data-waits=""
      tabIndex={-1}
    >
      <div className={styles.failed}>
        <RoleFace role="architect" size={18} />
        <span className={styles.what}>
          {tx`The Architect could not place ${nameOf(card)}.`}{" "}
          {brief.trouble && (
            <span className={styles.about}>
              <LinkedText>{brief.trouble}</LinkedText>
            </span>
          )}
        </span>
        {!fixed && (
          <>
            <Button
              size="small"
              aria-haspopup="menu"
              onClick={(e) => chooseFor(card, factory, e.currentTarget)}
            >
              Choose Its Repository…
            </Button>
            <IconButton
              icon="refresh"
              size="small"
              iconSize={14}
              title="Try Again"
              aria-disabled={busy || undefined}
              onClick={() => void again()}
            />
          </>
        )}
      </div>
    </section>
  );
}

export function Brief({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const brief = briefOf(detail);
  const shown = shownAs(detail);
  if (!factory || !brief || !shown) return null;
  const props = { detail, brief, factory };
  switch (shown) {
    case "reading":
      return (
        <div className={styles.placed} data-brief="reading" role="status">
          <RoleFace role="architect" size={18} />
          <span>{tx("The Architect is placing it.")}</span>
        </div>
      );
    case "failed":
      return <Failed {...props} />;
    case "asks":
      return <Asks {...props} />;
    case "line":
      return <Line {...props} />;
  }
}

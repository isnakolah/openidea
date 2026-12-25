import type { AgentEntry, AgentQuestion } from "@/bindings";
import { useActiveWorkspace, type TaskTarget } from "@/platform/phoneWorkspace";
import { useTx } from "@/platform/i18n";
import { useAgentSettings } from "@/platform/agentSettings";
import { useFormFactor } from "@/platform/formFactor";
import { isImeKey, proseInputProps } from "@/platform/ime";
import { Button, Icon, T } from "@/ui";
import { RequestActions, type ChatCardButton } from "@/workbench/ChatCard";
import clsx from "clsx";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEventHandler,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { Markdown } from "../Markdown";
import styles from "../Session.module.css";
import {
  asksInCard,
  commandPrefix,
  permissionDetails,
  permissionOption,
  permissionResult,
  type PermissionEntry,
} from "../permission";
import { answerQuestion, openTask, respond } from "../store";
import { sendKeyAction } from "../Composer";
import { Fold } from "./Folds";
import { codeKind, splitQuestion, textParts } from "./questionText";
import { providerName, type RowTask, shortTitle } from "./shared";

export type SubmitDecision = (value: string | null) => Promise<void>;

/** A comparison or other secondary view must not bypass live review on a phone. */
function ReviewTask({ task, entry }: { task: RowTask; entry: PermissionEntry | AsyncQuestionEntry }) {
  const review = () => {
    const request: TaskTarget["request"] =
      entry.type === "permission" ? { type: "permission", id: entry.id } : { type: "question", id: entry.id };
    useActiveWorkspace.setState({ target: { task: task.id, request } });
    openTask(task.id);
  };
  return (
    <Button icon="toolwindow-agents" onClick={review}>
      Open Agent Task
    </Button>
  );
}

/**
 * The answers to an open permission request. A request without options (some agents send
 * none) can still be cancelled, so the agent doesn't wait for an answer it can't get.
 */
function PermissionAnswers({
  task,
  entry,
  className,
  onReply,
}: {
  task: RowTask;
  entry: PermissionEntry;
  className?: string;
  onReply?: SubmitDecision;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const phone = useActiveWorkspace((s) => !!s.current);
  if (phone && !onReply) return <ReviewTask task={task} entry={entry} />;
  const { command } = permissionDetails(entry);
  const answer = (option: string | null) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    void (onReply ? onReply(option) : respond(task.id, entry.id, option))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  };
  return (
    <span className={className}>
      {entry.options.length ? (
        entry.options.map((o) => {
          const { label, variant } = permissionOption(o, !!command);
          return (
            <Button
              key={o.id}
              variant={variant}
              className={styles.permissionOption}
              size="small"
              aria-label={label}
              title={o.name}
              disabled={busy}
              onClick={() => answer(o.id)}
            >
              <span className={styles.permissionOptionLabel}>{label}</span>
            </Button>
          );
        })
      ) : (
        <Button variant="ghost" disabled={busy} onClick={() => answer(null)}>
          Cancel
        </Button>
      )}
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

const SHORT_QUESTION_CHARS = 100;

interface QuestionContextItem {
  header?: string;
  text: string;
}

const collapseWhitespace = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Compact record for a settled question or form: always wraps the user's chosen answer(s)
 * inline in full, while folding long or multi-item question context behind a disclosure row.
 */
export function QuestionRecord({
  task,
  entry,
  regionRef,
  onFocusCapture,
  onBlurCapture,
  onDiagramDrawn,
}: {
  task: RowTask;
  entry: PermissionEntry | AsyncQuestionEntry;
  regionRef?: Ref<HTMLDivElement>;
  onFocusCapture?: FocusEventHandler<HTMLDivElement>;
  onBlurCapture?: FocusEventHandler<HTMLDivElement>;
  onDiagramDrawn?: () => void;
}) {
  const tx = useTx();
  const chosen = entry.chosen ?? "";
  let answered: boolean;
  let answerText: string;
  if (entry.type === "question") {
    answered = chosen !== "Skipped";
    if (!answered) {
      answerText = tx("Skipped");
    } else if (entry.questions.length === 1) {
      const single = entry.questions[0]!.question;
      answerText = chosen.startsWith(`${single}: `) ? chosen.slice(single.length + 2) : chosen;
    } else {
      answerText = chosen;
    }
  } else {
    const result = permissionResult(entry);
    answered = result.allowed;
    answerText = result.label ?? "";
  }

  const questions = entry.questions ?? [];
  const form = entry.type === "permission" ? (entry.form ?? null) : null;
  const fallbackTitle = shortTitle(task, entry.title.trim());

  let items: QuestionContextItem[] = [];
  let leadMessage = "";
  let needsFold = false;
  let collapsedSummary = "";
  let expandedSummary = "";

  if (questions.length > 0) {
    items = questions
      .map((q) => ({
        header: q.header?.trim() || undefined,
        text: shortTitle(task, q.question.trim()),
      }))
      .filter((item) => item.text);
    if (!items.length && fallbackTitle) items = [{ text: fallbackTitle }];
    const single = items.length === 1 ? items[0]! : null;
    needsFold =
      items.length > 1 || (!!single && (single.text.includes("\n") || single.text.length > SHORT_QUESTION_CHARS));
    if (needsFold) {
      if (single) {
        collapsedSummary = collapseWhitespace(single.text);
        expandedSummary = single.header && single.header.toLowerCase() !== "question" ? single.header : tx("Question");
      } else {
        const count = items.length;
        const countLabel = tx`${count} questions`;
        const headers = items.map((item) => item.header).filter((header): header is string => !!header);
        collapsedSummary = headers.length
          ? `${countLabel} · ${headers.join(", ")}`
          : `${countLabel} · ${collapseWhitespace(items[0]!.text)}`;
        expandedSummary = countLabel;
      }
    }
  } else if (form && form.fields.length > 0) {
    const fields = form.fields;
    const message =
      fallbackTitle && !fields.some((field) => shortTitle(task, field.title.trim()) === fallbackTitle)
        ? fallbackTitle
        : "";
    if (fields.length === 1 && !message) {
      const field = fields[0]!;
      const description = field.description?.trim();
      const singleText = description
        ? `${field.title.trim()} — ${shortTitle(task, description)}`
        : shortTitle(task, field.title.trim());
      items = [{ text: singleText }];
      needsFold = singleText.includes("\n") || singleText.length > SHORT_QUESTION_CHARS;
      collapsedSummary = collapseWhitespace(singleText);
      expandedSummary = tx("Form");
    } else {
      leadMessage = message;
      items = fields.map((field) => ({
        header: field.title.trim(),
        text: shortTitle(task, field.description?.trim() || field.title.trim()),
      }));
      needsFold = true;
      const count = fields.length;
      const countLabel = count > 1 ? tx`${count} fields` : tx("Form");
      collapsedSummary = message
        ? `${collapseWhitespace(message)} · ${countLabel}`
        : `${countLabel} · ${fields.map((field) => field.title.trim()).join(", ")}`;
      expandedSummary = countLabel;
    }
  } else if (fallbackTitle || (entry.type === "permission" && entry.urlElicitation)) {
    const text = fallbackTitle || (entry.type === "permission" ? (entry.urlElicitation?.url ?? "") : "");
    items = [{ text }];
    needsFold = text.includes("\n") || text.length > SHORT_QUESTION_CHARS;
    collapsedSummary = collapseWhitespace(text);
    expandedSummary = tx("Question");
  }

  return (
    <div
      ref={regionRef}
      role="region"
      aria-label={entry.title || tx("Question")}
      tabIndex={-1}
      onFocusCapture={onFocusCapture}
      onBlurCapture={onBlurCapture}
      className={clsx(styles.permissionLine, styles.permissionDone, styles.questionRecord)}
    >
      <Icon name={answered ? "check" : "minus"} size={14} />
      <div className={styles.questionRecordBody}>
        {needsFold ? (
          <Fold
            id={`question:${entry.type}:${entry.id}`}
            className={styles.questionRecordFold}
            summary={
              <summary className={styles.questionRecordSummary}>
                <Icon name="chevron-right" size={12} className={styles.questionRecordChevron} />
                <span className={styles.questionRecordPreview}>{collapsedSummary}</span>
                <span className={styles.questionRecordOpenLabel}>{expandedSummary}</span>
              </summary>
            }
          >
            <div className={styles.questionRecordContext}>
              {leadMessage && (
                <div className={styles.questionRecordPrompt}>
                  <Markdown
                    text={leadMessage}
                    cwd={task.cwd}
                    projectRoot={task.projectRoot}
                    isolation={task.isolation}
                    sessionKey={task.id}
                    onDiagramDrawn={onDiagramDrawn}
                  />
                </div>
              )}
              {items.map((item, i) => {
                const showHeader = !!item.header && (items.length > 1 || !!leadMessage);
                const showPrompt = !showHeader || item.text !== item.header;
                return (
                  // oxlint-disable-next-line react/no-array-index-key -- question/field wording can repeat; position is identity
                  <div key={i} className={styles.questionRecordContextItem}>
                    {showHeader && <span className={styles.questionRecordContextHeader}>{item.header}</span>}
                    {showPrompt && (
                      <div className={styles.questionRecordPrompt}>
                        <Markdown
                          text={item.text}
                          cwd={task.cwd}
                          projectRoot={task.projectRoot}
                          isolation={task.isolation}
                          sessionKey={task.id}
                          onDiagramDrawn={onDiagramDrawn}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Fold>
        ) : (
          items[0] && (
            <div className={styles.questionRecordInlinePrompt}>
              <Markdown
                text={items[0].text}
                cwd={task.cwd}
                projectRoot={task.projectRoot}
                isolation={task.isolation}
                sessionKey={task.id}
                onDiagramDrawn={onDiagramDrawn}
              />
            </div>
          )
        )}
        <span className={clsx(styles.questionRecordAnswer, !answered && styles.questionRecordDismissed)}>
          {answerText}
        </span>
      </div>
    </div>
  );
}

/** A single inline decision, reduced to a compact record after it is answered. */
export function PermissionLine({
  task,
  entry,
  onDiagramDrawn,
  onReply,
  children,
}: {
  task: RowTask;
  entry: PermissionEntry;
  onDiagramDrawn?: () => void;
  onReply?: SubmitDecision;
  children?: ReactNode;
}) {
  const tx = useTx();
  const ref = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const { title, detail, command } = permissionDetails(entry, providerName(task.provider));
  const result = permissionResult(entry);
  useLayoutEffect(() => {
    if (entry.chosen && hadFocus.current && document.activeElement === document.body)
      ref.current?.focus({ preventScroll: true });
  }, [entry.chosen]);
  if (entry.chosen && asksInCard(entry)) {
    return (
      <QuestionRecord
        regionRef={ref}
        task={task}
        entry={entry}
        onDiagramDrawn={onDiagramDrawn}
        onFocusCapture={() => {
          hadFocus.current = true;
        }}
        onBlurCapture={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) hadFocus.current = false;
        }}
      />
    );
  }
  return (
    <div
      ref={ref}
      role="region"
      aria-label={title}
      tabIndex={entry.chosen ? -1 : undefined}
      onFocusCapture={() => {
        hadFocus.current = true;
      }}
      onBlurCapture={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) hadFocus.current = false;
      }}
      className={clsx(styles.permissionLine, entry.chosen ? styles.permissionDone : styles.permissionAsking)}
    >
      <Icon name={!entry.chosen ? "warning" : result.allowed ? "check" : "minus"} size={14} />
      <div className={styles.permissionBody}>
        {entry.chosen ? (
          <span className={styles.permissionRecord} title={detail}>
            {result.label}:{" "}
            <span className={command ? styles.permissionPrefix : undefined}>
              {command ? commandPrefix(command) : shortTitle(task, detail)}
            </span>
          </span>
        ) : (
          <>
            <span className={styles.permissionTitle}>{title}</span>
            {command ? (
              <pre className={styles.permissionCommand} tabIndex={0} aria-label={tx("Command")}>
                <code>{command}</code>
              </pre>
            ) : (
              <span className={styles.permissionDetail}>{shortTitle(task, detail)}</span>
            )}
            {entry.reason && <span className={styles.permissionDetail}>{entry.reason}</span>}
            {children}
            {!asksInCard(entry) && (
              <PermissionAnswers task={task} entry={entry} className={styles.permissionAnswers} onReply={onReply} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

export interface QuestionAnswer {
  question: AgentQuestion;
  picked: string[];
  /** The typed answer; `null` while "Other" isn't chosen. */
  other: string | null;
}

const answerItems = ({ picked, other }: QuestionAnswer) => [...picked, ...(other?.trim() ? [other.trim()] : [])];

const isAnswered = (answer: QuestionAnswer) => answerItems(answer).length > 0 && answer.other?.trim() !== "";

const RECOMMENDED_SUFFIX = " (Recommended)";

const isRecommended = (label: string) => label.endsWith(RECOMMENDED_SUFFIX);

const plainLabel = (label: string) => (isRecommended(label) ? label.slice(0, -RECOMMENDED_SUFFIX.length) : label);

type AsyncQuestionEntry = Extract<AgentEntry, { type: "question" }>;

/** The questions an agent asks, one at a time: in the chat's requests (`docked`) or in a Sessions row. */
export function QuestionForm({
  task,
  entry,
  questions,
  drafts,
  docked = false,
  actionsStart,
  onReply,
}: {
  task: RowTask;
  entry: PermissionEntry | AsyncQuestionEntry;
  questions: AgentQuestion[];
  drafts: RefObject<Map<string, QuestionAnswer[]>>;
  /** Among the requests above the message box, which frame it and give it its keys. */
  docked?: boolean;
  /** Between the answers, in the button row (Sessions' Switch to Session). */
  actionsStart?: ReactNode;
  /** Answers in place of `respond` (the phone's request panel). */
  onReply?: SubmitDecision;
}) {
  const tx = useTx();
  const cacheKey = `${entry.type}:${entry.id}`;
  const phone = useActiveWorkspace((s) => !!s.current);
  const touch = useFormFactor((s) => s.touch);
  const { sendWith } = useAgentSettings();
  const [answers, setAnswers] = useState<QuestionAnswer[]>(
    () =>
      drafts.current.get(cacheKey) ??
      questions.map((question) => ({
        question,
        picked: [],
        other: question.options.length ? null : "",
      })),
  );
  useLayoutEffect(() => {
    drafts.current.set(cacheKey, answers);
  }, [drafts, cacheKey, answers]);
  const [position, setPosition] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const questionPrefix = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Paging with the buttons lands the keyboard focus on the question itself.
  const focusPanel = useRef(false);
  const multiple = answers.length > 1;
  const complete = answers.every(isAnswered);
  const last = position === answers.length - 1;
  const questionId = (part: string, index: number) => `${questionPrefix}-${part}-${index}`;
  useEffect(() => {
    if (!focusPanel.current) return;
    focusPanel.current = false;
    panelRef.current?.focus();
  }, [position]);
  if (phone && !onReply) return <ReviewTask task={task} entry={entry} />;
  const send = (option: string) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    const value = entry.type === "question" && option === "reject" ? null : option;
    const sent = onReply
      ? onReply(value)
      : entry.type === "question"
        ? answerQuestion(task.id, entry.id, value)
        : respond(task.id, entry.id, option);
    void sent
      .catch((error: unknown) => setError(String(error)))
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  };
  const submit = () =>
    send(
      JSON.stringify(
        Object.fromEntries(
          answers.map((answer) => [answer.question.answerKey ?? answer.question.question, answerItems(answer)]),
        ),
      ),
    );
  const update = (previous: QuestionAnswer, next: QuestionAnswer) =>
    setAnswers(answers.map((answer) => (answer === previous ? next : answer)));
  const goTo = (next: number, moveFocus = false) => {
    if (next < 0 || next >= answers.length) return;
    focusPanel.current = moveFocus;
    setPosition(next);
    setHovered(null);
  };
  const choose = (answer: QuestionAnswer, label: string, checked: boolean) => {
    update(
      answer,
      answer.question.multiSelect
        ? {
            ...answer,
            picked: checked ? [...answer.picked, label] : answer.picked.filter((picked) => picked !== label),
          }
        : { ...answer, picked: [label], other: null },
    );
  };
  const chooseOther = (answer: QuestionAnswer, checked: boolean) =>
    update(
      answer,
      answer.question.multiSelect ? { ...answer, other: checked ? "" : null } : { ...answer, picked: [], other: "" },
    );
  const chooseByNumber = (number: number) => {
    const answer = answers[position];
    if (!answer?.question.options.length) return;
    const option = answer.question.options[number - 1];
    if (option) choose(answer, option.label, !answer.picked.includes(option.label));
    else if (number === answer.question.options.length + 1) chooseOther(answer, answer.other === null);
  };
  const current = answers[position];
  const next = () => {
    if (!current || !isAnswered(current)) return;
    if (last) {
      if (complete) submit();
    } else goTo(position + 1, true);
  };
  const buttons: ChatCardButton[] = [
    {
      id: "answer",
      label: last ? (onReply ? tx("Send Answer") : tx("Submit")) : tx("Next"),
      kind: "main",
      disabled: busy || !current || !isAnswered(current) || (last && !complete),
      busy,
      run: next,
    },
    {
      id: "skip",
      label: tx("Skip"),
      kind: "no",
      disabled: busy,
      run: () => send("reject"),
    },
    ...(position > 0
      ? [{ id: "back", label: tx("Back"), kind: "link" as const, disabled: busy, run: () => goTo(position - 1, true) }]
      : []),
  ];
  return (
    <form
      className={clsx(styles.questionCard, docked && styles.questionCardDocked)}
      aria-label={entry.title}
      onSubmit={(event) => {
        event.preventDefault();
        next();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        // The Other field's own keys send or add a line (see its textarea).
        const field = event.target instanceof HTMLInputElement && event.target.type === "text";
        const typing = field || event.target instanceof HTMLTextAreaElement;
        // A choice is picked with the pointer, Space or its number; Enter sends the answer.
        const picking =
          event.target instanceof HTMLElement && !!event.target.closest("[role='radio'], [role='checkbox']");
        if (event.key === "Enter" && (field || picking)) {
          event.preventDefault();
          next();
        } else if (event.key === "Escape" && !onReply) {
          event.preventDefault();
          send("reject");
        } else if (!typing && !event.ctrlKey && !event.metaKey && !event.altKey && /^[1-9]$/.test(event.key)) {
          event.preventDefault();
          chooseByNumber(Number(event.key));
        }
      }}
    >
      {(multiple || current?.question.header?.trim()) && (
        <div className={styles.questionHead}>
          <span>{current?.question.header?.trim()}</span>
          <span className={styles.questionHeadSpacer} />
          {multiple && <span>{tx`${position + 1} of ${answers.length}`}</span>}
        </div>
      )}
      {/* All questions stay mounted in one grid cell, so the card keeps the tallest one's height. */}
      <div className={styles.questionPanels}>
        {answers.map((item, index) => {
          const shown = index === position;
          const group = questionId("group", index);
          const { title, context } = splitQuestion(item.question.question);
          const hasPreviews = item.question.options.some((option) => option.preview);
          const targetLabel = (shown ? hovered : null) ?? item.picked[0] ?? (item.other !== null ? group : undefined);
          const previewed =
            targetLabel === undefined
              ? item.question.options.find((option) => option.preview)
              : item.question.options.find((option) => option.label === targetLabel);
          const multi = !!item.question.multiSelect;
          const choices = [
            ...item.question.options.map((option) => ({
              key: option.label,
              checked: item.picked.includes(option.label),
              toggle: () => choose(item, option.label, !item.picked.includes(option.label)),
              label: <QuestionText text={plainLabel(option.label)} />,
              recommended: isRecommended(option.label),
              detail: option.description,
            })),
            ...(item.question.options.length
              ? [
                  {
                    key: group,
                    checked: item.other !== null,
                    toggle: () => chooseOther(item, item.other === null),
                    label: <T>Other</T>,
                    recommended: false,
                    detail: null,
                  },
                ]
              : []),
          ];
          return (
            <div
              key={group}
              ref={shown ? panelRef : undefined}
              id={questionId("panel", index)}
              aria-hidden={!shown}
              inert={!shown}
              tabIndex={multiple && shown ? 0 : -1}
              className={clsx(styles.questionPanel, !shown && styles.questionPanelHidden)}
            >
              <fieldset className={styles.question} disabled={busy}>
                <legend className={styles.questionTitle}>
                  <QuestionText text={title} />
                </legend>
                {context && (
                  <div className={styles.questionContext}>
                    <Markdown
                      text={context}
                      cwd={task.cwd}
                      projectRoot={task.projectRoot}
                      isolation={task.isolation}
                      sessionKey={task.id}
                      codeClass={chipClass}
                    />
                  </div>
                )}
                <div className={clsx(styles.questionBody, hasPreviews && styles.questionBodyWithPreview)}>
                  <div className={styles.questionChoices} role={multi ? "group" : "radiogroup"} aria-label={title}>
                    {choices.map((choice, choiceIndex) => (
                      <button
                        key={choice.key}
                        type="button"
                        role={multi ? "checkbox" : "radio"}
                        aria-checked={choice.checked}
                        className={clsx(styles.questionOption, choice.checked && styles.questionOptionOn)}
                        onClick={choice.toggle}
                        onMouseEnter={() => setHovered(choice.key)}
                        onMouseLeave={() => setHovered(null)}
                      >
                        <span className={multi ? styles.questionBox : styles.questionRadio} aria-hidden="true">
                          {multi && choice.checked && <Icon name="check" size={10} />}
                        </span>
                        <span className={styles.questionLabel}>
                          <span className={styles.questionLabelText}>{choice.label}</span>
                          {choice.recommended && (
                            <span className={styles.questionRecommended}>
                              <T>Recommended</T>
                            </span>
                          )}
                        </span>
                        <kbd className={styles.questionKey}>{choiceIndex + 1}</kbd>
                        {choice.detail && <span className={styles.questionDescription}>{choice.detail}</span>}
                      </button>
                    ))}
                    {item.other !== null && (
                      <div
                        // A hidden copy of the text sizes the field: measuring it in JS collapses it and moves the scroll.
                        className={clsx(
                          styles.questionAnswer,
                          item.question.options.length > 0 && styles.questionOther,
                        )}
                        data-value={item.other}
                      >
                        <textarea
                          rows={1}
                          {...proseInputProps(touch, {
                            enterKeyHint: sendWith === "enter" ? "send" : "enter",
                          })}
                          autoFocus={(!onReply && entry.type === "permission") || item.question.options.length > 0}
                          value={item.other}
                          placeholder={tx("Type your answer")}
                          onChange={(event) => update(item, { ...item, other: event.target.value })}
                          onKeyDown={(event) => {
                            // The chat's send key submits; any other Enter is a new line.
                            if (!isImeKey(event.nativeEvent) && sendKeyAction(event, sendWith, "queue")) {
                              event.preventDefault();
                              event.currentTarget.form?.requestSubmit();
                            } else if (event.key === "Escape" && item.other) {
                              event.stopPropagation();
                              update(item, { ...item, other: "" });
                            }
                          }}
                        />
                      </div>
                    )}
                  </div>
                  {hasPreviews && (
                    <div className={styles.questionPreview}>
                      {[...item.question.options, null].map((option) => {
                        const active = option === (previewed ?? null);
                        return (
                          <div
                            key={option?.label ?? group}
                            className={clsx(styles.questionPreviewItem, active && styles.questionPreviewActive)}
                            aria-hidden={!active}
                          >
                            <span className={styles.questionPreviewCaption}>
                              {option ? plainLabel(option.label) : <T>Other</T>}
                            </span>
                            {option?.preview ? (
                              <pre className={styles.questionPreviewBody}>{option.preview}</pre>
                            ) : (
                              <span className={styles.questionPreviewEmpty}>
                                <T>No preview</T>
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </fieldset>
            </div>
          );
        })}
      </div>
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
      <RequestActions
        buttons={buttons}
        digits={choicesOf(current).map((_, i) => () => chooseByNumber(i + 1))}
        extra={actionsStart}
      />
    </form>
  );
}

/** The current question's options, and "Other" after them. */
const choicesOf = (answer: QuestionAnswer | undefined) =>
  answer?.question.options.length ? [...answer.question.options, null] : [];

const chipClass = (code: string) => (codeKind(code) === "branch" ? styles.codeBranch! : styles.codeRef!);

/** Agent text with its backtick-quoted code as chips: branches blue, commits and paths grey. */
export function QuestionText({ text }: { text: string }) {
  // Keyed by where each part starts in the text: parts never move, and repeat freely.
  const parts = textParts(text).reduce<(ReturnType<typeof textParts>[number] & { start: number })[]>((all, part) => {
    const last = all.at(-1);
    const start = last ? last.start + last.text.length + (last.code ? 2 : 0) : 0;
    return [...all, { ...part, start }];
  }, []);
  return (
    <>
      {parts.map((part) =>
        part.code ? (
          <code key={part.start} className={chipClass(part.text)}>
            {part.text}
          </code>
        ) : (
          <span key={part.start}>{part.text}</span>
        ),
      )}
    </>
  );
}

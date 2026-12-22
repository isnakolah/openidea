/** The agents' chat over a conversation another feature keeps (`TalkProps`). */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type UIEvent,
} from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { Icon, IconButton, Spinner } from "@/ui";
import { ReportLine } from "@/workbench/ChatCard";
import type { TalkLine, TalkProps, TalkQuestion } from "@/workbench/contributions";
import type { AgentEntry } from "@/bindings";
import { Composer } from "../Composer";
import { canSend, isAttachment } from "../composerModel";
import { formatSentAt } from "../conversation";
import { Markdown } from "../Markdown";
import { ReferencedText } from "../ReferenceChip";
import { composerDraft, removeComposerDraft, updateComposer, useAgents } from "../store";
import { SubmitButton } from "../SubmitButton";
import { RecipientChoice } from "../place/RecipientChoice";
import { QuestionForm, type QuestionAnswer } from "../session/QuestionForm";
import type { RowTask } from "../session/shared";
import { Elapsed } from "../session/WorkingRow";
import session from "../Session.module.css";
import styles from "./Talk.module.css";

const NO_COMMANDS: never[] = [];
const NO_CONFIG: never[] = [];
/** So close to the end, new lines take the page along. */
const NEAR_END = 40;

/** How agents mark the answer they would pick; the form shows it as a tag. */
const RECOMMENDED = " (Recommended)";

const draftKey = (id: string) => `talk:${id}`;
const carets = new Map<string, () => void>();

export function writeIn(id: string, text: string): void {
  const key = draftKey(id);
  const before = composerDraft(key).text;
  if (text && !before.includes(text.trim())) updateComposer(key, { text: before ? `${text}${before}` : text });
  // The conversation may only now be coming on screen.
  requestAnimationFrame(() => carets.get(key)?.());
}

/** The fields the chat's parts read of a session, for a conversation that has none. */
const rowTask = (id: string, root: string): RowTask => ({
  id,
  provider: "claude",
  cwd: root,
  projectRoot: root,
  status: "ready",
  error: null,
  isolation: "local",
  branch: null,
  base: null,
});

function Line({ line, root }: { line: TalkLine; root: string }) {
  if (line.kind === "answered")
    return (
      <div className={styles.answered}>
        <Icon name="green-checkmark" size={14} />
        <span>
          {line.question}
          <b>{line.answer}</b>
        </span>
      </div>
    );
  const time = line.atMs !== null && (
    <span className={session.messageTime} title={new Date(line.atMs).toLocaleString()}>
      {formatSentAt(line.atMs)}
    </span>
  );
  if (line.kind === "you")
    return (
      <div className={clsx(session.message, session.userMessage)}>
        <div className={session.messageHead}>{time}</div>
        {line.text && (
          <div className={session.user}>
            <ReferencedText text={line.text} cwd={root} />
          </div>
        )}
        {line.below}
      </div>
    );
  return (
    <div className={session.agentMessage}>
      <div className={session.agentCard}>
        <Markdown text={line.text} cwd={root} projectRoot={root} />
      </div>
      {line.below}
      {time && <div className={session.messageFooter}>{time}</div>}
    </div>
  );
}

function Question({
  question,
  task,
  drafts,
  onLater,
}: {
  question: TalkQuestion;
  task: RowTask;
  drafts: RefObject<Map<string, QuestionAnswer[]>>;
  onLater: () => void;
}) {
  const { id, text, options, answer } = question;
  const entry = useMemo(
    (): Extract<AgentEntry, { type: "question" }> => ({
      type: "question",
      id,
      title: text,
      chosen: null,
      questions: [
        {
          answerKey: "answer",
          header: "",
          question: text,
          multiSelect: false,
          options: options.map((o) => ({
            label: o.recommended ? o.label + RECOMMENDED : o.label,
            description: o.detail ?? "",
            preview: null,
          })),
        },
      ],
    }),
    [id, text, options],
  );
  return (
    <div className={styles.question} data-requests="">
      <QuestionForm
        task={task}
        entry={entry}
        questions={entry.questions!}
        drafts={drafts}
        docked
        onLater={onLater}
        onReply={async (value) => {
          const [said] = value ? ((JSON.parse(value) as { answer?: string[] }).answer ?? []) : [];
          if (!said) return;
          const picked = options.find((o) => said === o.label || said === `${o.label} (Recommended)`);
          if (picked) await answer(picked.id);
        }}
      />
    </div>
  );
}

/** Where the talk rests: at its end, or at the start of news that came last and is too long to see whole. */
const endOf = (el: HTMLElement): number => {
  const news = el.querySelector<HTMLElement>(":scope > [data-news]");
  const said = news?.nextElementSibling?.hasAttribute("data-line");
  return news && !said ? Math.min(news.offsetTop - el.offsetTop, el.scrollHeight) : el.scrollHeight;
};

export function Talk({ id, root, lines, working, question, placeholder, off, show, news, send }: TalkProps) {
  const tx = useTx();
  const key = draftKey(id);
  const task = useMemo(() => rowTask(key, root), [key, root]);
  const sendable = useAgents((s) => {
    const draft = s.composers.get(key);
    return !!draft && canSend(draft);
  });
  const [sending, setSending] = useState(false);
  const [later, setLater] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const [focus, setFocus] = useState(0);
  const drafts = useRef(new Map<string, QuestionAnswer[]>());
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const offId = useId();

  const toEnd = useCallback(() => {
    const el = list.current;
    if (!el) return;
    el.scrollTop = endOf(el);
    atEnd.current = true;
    setAway(false);
  }, []);
  // Your own message always comes into view; others only when you are not reading further up.
  const last = lines.at(-1);
  useLayoutEffect(() => {
    if (atEnd.current || last?.kind === "you") toEnd();
  }, [last?.id, last?.kind, working?.text, toEnd]);
  // The end stays in view while the window, the question or the box changes height.
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      if (atEnd.current) el.scrollTop = endOf(el);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    atEnd.current = Math.min(endOf(el), el.scrollHeight - el.clientHeight) - el.scrollTop < NEAR_END;
    setAway(!atEnd.current);
  };
  useEffect(() => {
    if (!show) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(show.id)}"]`);
    if (!row) return;
    atEnd.current = false;
    row.scrollIntoView({ block: "center" });
  }, [show]);
  useEffect(() => {
    const caret = () => setFocus((n) => n + 1);
    carets.set(key, caret);
    return () => {
      if (carets.get(key) === caret) carets.delete(key);
    };
  }, [key]);

  const history = useMemo(() => lines.flatMap((l) => (l.kind === "you" && l.text ? [l.text] : [])).reverse(), [lines]);
  const submit = async () => {
    const draft = composerDraft(key);
    if (off || sending || !canSend(draft)) return;
    setSending(true);
    try {
      const { text, files, images } = draft;
      const sent = await send({ text: text.trim(), files: files.filter(isAttachment).map((f) => f.path), images });
      if (sent) removeComposerDraft(key);
    } finally {
      setSending(false);
    }
  };
  const since = news ? lines.findIndex((l) => l.kind !== "answered" && l.atMs !== null && l.atMs > news.atMs) : -1;
  const before = since < 0 ? lines : lines.slice(0, since);
  const put = question !== null && later === question.id;
  // A question that was answered or put off goes with the keyboard in it: the message box is next.
  const asking = question && !put ? question.id : null;
  const asked = useRef(asking);
  useEffect(() => {
    if (asked.current !== null && asked.current !== asking && document.activeElement === document.body)
      setFocus((n) => n + 1);
    asked.current = asking;
  }, [asking]);

  return (
    <div className={clsx(session.session, styles.talk)}>
      <div className={session.conversation}>
        <div className={session.streamArea}>
          <div
            ref={list}
            className={clsx(session.stream, styles.stream)}
            role="log"
            aria-label={tx("Conversation")}
            tabIndex={0}
            onScroll={onScroll}
          >
            {before.map((line) => (
              <div key={line.id} className={session.conversationRow} data-line={line.id}>
                <Line line={line} root={root} />
              </div>
            ))}
            {news && <div data-news="">{news.node}</div>}
            {lines.slice(before.length).map((line) => (
              <div key={line.id} className={session.conversationRow} data-line={line.id}>
                <Line line={line} root={root} />
              </div>
            ))}
            {put && (
              <ReportLine
                title={question.text}
                figure={tx("Waiting for you")}
                icon="arrow-down"
                onShow={() => setLater(null)}
              />
            )}
            {working && (
              <div className={session.working} role="status">
                <Spinner size={12} />
                <span className={styles.now}>{working.text}</span>
                {working.sinceMs !== null && <Elapsed since={working.sinceMs} />}
              </div>
            )}
          </div>
          {away && (
            <IconButton icon="arrow-down" title="Jump to Latest" className={session.jumpToLatest} onClick={toEnd} />
          )}
        </div>
        <div className={session.composerArea}>
          {off && (
            <div id={offId} className={clsx(session.banner, session.bannerNeutral)} role="status">
              <span className={session.bannerText}>{off}</span>
            </div>
          )}
          <div className={session.messageFrame}>
            {question && !put && (
              <Question
                key={question.id}
                question={question}
                task={task}
                drafts={drafts}
                onLater={() => setLater(question.id)}
              />
            )}
            <Composer
              id={key}
              className={session.framedComposer}
              placeholder={question && !put ? tx("Or tell me what you want instead") : placeholder}
              root={root}
              projectRoot={root}
              commands={NO_COMMANDS}
              history={history}
              config={NO_CONFIG}
              focusRequest={focus}
              hideStash
              toolbar={<RecipientChoice />}
              readOnly={sending}
              onSubmit={() => void submit()}
              actions={
                <SubmitButton
                  label="Send"
                  pending={sending}
                  disabled={!sendable || sending || off !== null}
                  onClick={() => void submit()}
                />
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}

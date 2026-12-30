/**
 * What the person just asked and what became of it, over the box it was written in. Closed, each part
 * goes up to its row in the activity (`row:message:<id>`).
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Member, Message, Role, TaskComment, TaskDetail } from "@/platform/ipc";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { Dots, mo } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { authorOf, refOf } from "../shared/comments";
import { now, useStamp } from "../shared/format";
import { worded } from "../shared/hostWords";
import { LeadAnswer } from "../shared/LeadAnswer";
import { calledIn } from "../shared/mentions";
import { MessageDesign, ProofTag } from "../shared/Message";
import { oneLine } from "../shared/message-blocks";
import { MessageBody, Named } from "../shared/MessageText";
import { taskName, withNames } from "../shared/names";
import type { DraftedReply, Exchange, Stage, Told } from "./exchange";
import styles from "./OpenExchange.module.css";

const ROLES: readonly Role[] = [
  "lead",
  "builder",
  "committer",
  "tester",
  "reviewer",
  "designer",
  "architect",
  "specialist",
];

const roleOf = (who: string, members: readonly Member[]): Role =>
  members.find((m) => m.name === who)?.role ??
  ROLES.find((r) => r === who.toLowerCase().replace(/-\d+$/, "")) ??
  "lead";

const STOPPED: Partial<Record<Stage, { icon: string; word: string }>> = {
  waiting: { icon: "hourglass", word: "Waits" },
  answered: { icon: "check", word: "Answered" },
  passedOn: { icon: "comment-reply", word: "Passed on" },
  blocked: { icon: "warning", word: "Blocked" },
  notDelivered: { icon: "warning", word: "Not delivered" },
};

/** "now" for what was just said, then the time. */
function useSaidAt(): (ms: number) => string {
  const tx = useTx();
  const stamp = useStamp();
  return (ms) => (now() - ms < 60_000 ? tx("now") : stamp(ms));
}

interface OpenExchangeProps {
  exchange: Exchange;
  detail: TaskDetail;
  members: readonly Member[];
  draft: DraftedReply | null;
  onClose: () => void;
  onPost: (comment: TaskComment) => Promise<void>;
  /** Puts the drafted reply in the box, to be changed there. */
  onEdit: (comment: TaskComment) => void;
  /** Puts the person's own words back in the box. */
  onPutBack: () => void;
}

export function OpenExchange({
  exchange,
  detail,
  members,
  draft,
  onClose,
  onPost,
  onEdit,
  onPutBack,
}: OpenExchangeProps) {
  const tx = useTx();
  const saidAt = useSaidAt();
  const { turn, id, told, about } = exchange;
  // Named after its message only in a later drawing: it is the same thing, and does not arrive twice.
  const [first] = useState(id ?? `new:${turn}`);
  const name = id ?? first;
  const list = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const answers = told.filter((t) => t.answer).length;
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    setScrolls(el.scrollHeight > el.clientHeight + 1);
    const last = answers ? [...el.querySelectorAll<HTMLElement>("[data-answer]")].at(-1) : undefined;
    // The answer is read from its beginning.
    if (last) el.scrollTop = last.offsetTop - el.offsetTop;
  }, [answers, draft?.posted]);
  const called = (who: string) => tx(calledIn(who, members));
  const who = told.map((t) => called(t.who)).join(", ");
  const from = about?.who ?? "";
  const words = about ? oneLine(about.text) : "";
  const reply = draft && (
    <Drafted key={draft.comment.id} draft={draft} detail={detail} members={members} onPost={onPost} onEdit={onEdit} />
  );
  return (
    <Named.Provider value>
      <div
        ref={list}
        className={styles.exchange}
        role="log"
        aria-label={tx("Your message and its answer")}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a long answer scrolls from the keyboard
        tabIndex={scrolls ? 0 : undefined}
      >
        <div className={styles.row} {...mo(`say:${name}`, "say", { from: "chat", to: `row:message:${name}` })}>
          <RoleFace role="person" size={20} />
          <div className={styles.body}>
            <div className={styles.head}>
              <strong>{tx("You")}</strong>
              <time>{saidAt(exchange.atMs)}</time>
              {who && <span className={styles.to}>{tx`to the ${who}`}</span>}
              <span className={styles.grow} />
              <IconButton
                icon="close"
                size="small"
                title="Close"
                onClick={onClose}
                {...tooltipAttrs("Close. It becomes a row in Activity")}
              />
            </div>
            {about && (
              <div className={styles.about}>
                <Icon name="comment-reply" size={12} />
                <span>{tx`${from}: ${words}`}</span>
              </div>
            )}
            <div className={styles.text} data-mo-words="">
              <MessageBody text={exchange.text} own />
            </div>
            {!!exchange.question?.proof.length && (
              <div className={styles.chips}>
                {exchange.question.proof.map((p) => (
                  <ProofTag key={p.digest} proof={p} />
                ))}
              </div>
            )}
          </div>
        </div>
        {told.map((t, i) => (
          <Heard
            key={t.id.startsWith("soon:") ? i : t.id}
            told={t}
            question={exchange.question}
            place={`wr:${turn}:${i}`}
            name={called(t.who)}
            role={roleOf(t.who, members)}
            when={saidAt}
            onPutBack={onPutBack}
            under={
              <>
                {t.answer && <Does answer={t.answer} question={exchange.question} detail={detail} />}
                {i === told.length - 1 && reply}
              </>
            }
          />
        ))}
        {exchange.unheard && (
          <p className={styles.alone}>
            <Icon name="warning" size={12} />
            {tx("There is no Lead to answer it. It is kept in the activity.")}
          </p>
        )}
      </div>
    </Named.Provider>
  );
}

/** One of those who were asked: writing, stopped with the reason, or with the answer. */
function Heard({
  told: { stage, reason, answer },
  question,
  place,
  name,
  role,
  when,
  under,
  onPutBack,
}: {
  told: Told;
  /** `null` while it is on its way. */
  question: Message | null;
  place: string;
  name: string;
  role: Role;
  when: (ms: number) => string;
  under: ReactNode;
  onPutBack: () => void;
}) {
  const tx = useTx();
  if (answer)
    return (
      <div
        className={styles.row}
        data-answer=""
        {...mo(`say:${answer.id}`, "say", { from: place, to: `row:message:${answer.id}` })}
      >
        <RoleFace role={role} size={20} title={name} />
        <div className={styles.body}>
          <div className={styles.head}>
            <strong>{name}</strong>
            <time>{when(answer.atMs)}</time>
          </div>
          <div className={styles.text} data-mo-read="">
            <MessageBody text={answer.text} />
          </div>
          <MessageDesign message={answer} />
          {under}
        </div>
      </div>
    );
  const isWithLead = role === "lead" && !(stage === "answered" || stage === "passedOn");
  if (isWithLead && (stage !== "blocked" || reason === "You stopped it."))
    return (
      <div className={styles.row} {...mo(place, "fade")}>
        <RoleFace role={role} size={20} title={name} />
        <div className={styles.body}>
          <LeadAnswer message={question} soon={question === null} />
          {under}
        </div>
      </div>
    );
  const stopped = STOPPED[stage];
  return (
    <div className={styles.row} {...mo(place, "fade")}>
      <RoleFace role={role} size={20} title={name} />
      <div className={styles.body}>
        <div className={styles.state} data-stage={stage}>
          <strong>{name}</strong>
          {stopped ? (
            <>
              <Icon name={stopped.icon} size={12} />
              <span>{reason ? withNames(worded(reason)) : tx(stopped.word)}</span>
            </>
          ) : (
            <>
              <span>{tx("is writing")}</span>
              <Dots />
            </>
          )}
        </div>
        {stage === "notDelivered" && (
          <div className={styles.actions}>
            <Button size="small" onClick={onPutBack}>
              {tx("Put It Back in the Box")}
            </Button>
          </div>
        )}
        {under}
      </div>
    </div>
  );
}

/** What it did or will do, as the record has it: evidence, a change, whom it passed the work to, other tasks. */
function Does({ answer, question, detail }: { answer: Message; question: Message | null; detail: TaskDetail }) {
  const tx = useTx();
  const change = answer.change === null ? undefined : detail.changes.find((c) => c.id === answer.change);
  const passed = question?.passed ?? [];
  const here = detail.card.id;
  const others = [...new Set([...answer.links, ...passed.map((p) => p.task)])].filter((id) => id !== here);
  if (!answer.proof.length && !change && !passed.length && !others.length) return null;
  return (
    <div className={styles.chips} data-mo-late="">
      {answer.proof.map((p) => (
        <ProofTag key={p.digest} proof={p} />
      ))}
      {change && (
        <span className={styles.chip}>
          <Icon name="check" size={14} />
          <span>{withNames(worded(change.what))}</span>
        </span>
      )}
      {passed.map((p) => {
        const who = tx(calledIn(p.to.charAt(0).toUpperCase() + p.to.slice(1), []));
        return (
          <span key={p.message} className={styles.chip}>
            <Icon name={`role-${p.to}`} size={14} />
            <span>{tx`Passed on to the ${who}`}</span>
          </span>
        );
      })}
      {others.map((task) => (
        <button
          key={task}
          type="button"
          className={styles.chip}
          onClick={() => void executeAction("factory.task.open", { task })}
        >
          <Icon name="ticket" size={14} />
          <span>{taskName(task)}</span>
        </button>
      ))}
    </div>
  );
}

function Drafted({
  draft: { comment, text, posted },
  detail,
  members,
  onPost,
  onEdit,
}: {
  draft: DraftedReply;
  detail: TaskDetail;
  members: readonly Member[];
  onPost: (comment: TaskComment) => Promise<void>;
  onEdit: (comment: TaskComment) => void;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const jira = comment.source === "jira";
  const ref = refOf(detail, comment.source)?.label ?? "";
  const who = authorOf(comment, members);
  const failed = comment.draft?.failed ? withNames(worded(comment.draft.failed)) : null;
  const posting = busy || comment.draft?.postingMs != null;
  const post = () => {
    setBusy(true);
    void onPost(comment).finally(() => setBusy(false));
  };
  return (
    <div className={styles.draft} data-mo-late="">
      <div className={styles.for} data-source={comment.source}>
        <Icon name={jira ? "ticket" : "toolwindow-pull-requests"} size={14} />
        <span>
          {jira ? tx`Reply drafted for ${who}, in ${ref}` : tx`Reply drafted for ${who}, on the pull request`}
        </span>
      </div>
      <div className={styles.text}>
        <MessageBody text={text} own />
      </div>
      {posted ? (
        <p className={styles.posted}>
          <Icon name="check" size={12} />
          {jira ? tx`Posted in ${ref} as you` : tx("Posted on the pull request as you")}
        </p>
      ) : (
        <>
          {failed && (
            <p className={styles.failed} role="alert">
              {tx`It was not posted: ${failed}`}
            </p>
          )}
          <div className={styles.actions}>
            <Button size="small" disabled={posting} onClick={post}>
              {posting ? tx("Posting…") : jira ? tx`Post in ${ref}` : tx("Post on the Pull Request")}
            </Button>
            <Button
              size="small"
              variant="ghost"
              disabled={posting}
              onClick={() => onEdit(comment)}
              {...tooltipAttrs("Put it in the box below to change it")}
            >
              {tx("Edit First")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/** The one conversation the person has: with the Lead, about the whole work or one task, in the agents' chat. */
import { useCallback, useMemo, type ReactNode } from "react";
import { tx, useTx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, Message, TaskDetail } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Spinner } from "@/ui";
import {
  AGENTS_WINDOW,
  pickAgent,
  toolWindowService,
  useTalkView,
  writeInTalk,
  type TalkLine,
  type TalkQuestion,
  type TalkSent,
} from "@/workbench/contributions";
import { isFixed, lead, waitingDecisions } from "../board/model";
import { recorded } from "../shared/attachments";
import { answerDecision, inOrder, wantsWords, suggestedTicket, ticketIn, wantsTicket } from "../shared/decide";
import { ProofTag } from "../shared/Message";
import { TaskRef } from "../shared/ui";
import { act, refused, useFactory } from "../store";
import { ProofPicture } from "../task/parts";
import { usePlace } from "../task/open";
import { asksBack, doingNow, standing, talkOf } from "./talk";
import { holderOf, LEAD_ROW, taskRow } from "./rows";
import styles from "./place.module.css";

type TalkNews = { atMs: number; node: ReactNode };
const NO_LINES: readonly TalkLine[] = [];

const talkId = (task: number | null) =>
  `factory:${useFactory.getState().factory?.projectId ?? ""}:${task === null ? "lead" : task}`;

/** Puts the caret in the conversation's message box, after `words` when they are not there yet. */
export function writeToLead(task: number | null, words = ""): void {
  pickAgent(task === null ? LEAD_ROW : taskRow(task), { quiet: true });
  toolWindowService().show(AGENTS_WINDOW, false);
  writeInTalk(talkId(task), words);
}

function Below({
  message,
  about,
  ready,
}: {
  message: Message | null;
  about: number | null;
  ready: boolean;
}): ReactNode {
  const proof = message?.proof ?? [];
  const pictures = proof.filter((p) => p.kind === "screenshot");
  const others = proof.filter((p) => p.kind !== "screenshot");
  const task = message?.task ?? about;
  return (
    <>
      {pictures.map((p) => (
        <div key={p.digest} className={styles.picture}>
          <ProofPicture proof={p} />
        </div>
      ))}
      {others.length > 0 && (
        <div className={styles.files}>
          {others.map((p) => (
            <ProofTag key={p.digest} proof={p} />
          ))}
        </div>
      )}
      {ready && task !== null && (
        <div className={styles.ready}>
          <Button size="small" icon="run" onClick={() => pickAgent(taskRow(task), { view: "overview" })}>
            See the Result
          </Button>
          <Button size="small" variant="ghost" onClick={() => pickAgent(taskRow(task), { view: "changes" })}>
            See What Changed
          </Button>
        </div>
      )}
      {about === null && message?.task != null && (
        <small className={styles.about}>
          <TaskRef id={message.task} />
        </small>
      )}
    </>
  );
}

const asksTicket = (d: Decision): boolean => d.options.some(wantsTicket);

function questionOf(waiting: readonly Decision[]): TalkQuestion | null {
  const [d] = waiting;
  if (!d) return null;
  const suggested = suggestedTicket(d);
  return {
    id: `${d.id}:${d.revision}`,
    text: d.question,
    // Asking for a change is saying it: that is what the message box under the question is for.
    // A ticket the record already names is one press away; another one is written.
    options: inOrder(d.options).flatMap((o) =>
      wantsTicket(o) && suggested ? [{ ...o, label: tx`Link ${suggested}` }] : wantsWords(o) ? [] : [o],
    ),
    more: waiting.length - 1,
    answer: async (option) => {
      const outcome = await answerDecision(d, option, asksTicket(d) && option === "link" ? suggested : null);
      if (outcome === "stale") throw new Error(tx("The question changed in the meantime. Read it again."));
    },
  };
}

function LeadTalk({
  factory,
  detail,
  task,
  news,
  fresh,
}: {
  factory: FactorySnapshot;
  detail: TaskDetail | undefined;
  /** `null` for the whole work. */
  task: number | null;
  news?: TalkNews;
  /** Only the box: a new message, sent into the conversation. */
  fresh?: boolean;
}) {
  const t = useTx();
  const Talk = useTalkView((s) => s.view?.Talk);
  const root = useProject((s) => s.project?.root) ?? "";
  const show = usePlace((s) => s.show);
  const { members, host, decisions, leadTalk } = factory;
  const messages = task === null ? leadTalk : detail?.messages;
  const known = useMemo(
    () => [...decisions, ...(detail?.decisions.filter((d) => !decisions.some((o) => o.id === d.id)) ?? [])],
    [decisions, detail],
  );
  const card = task === null ? undefined : (factory.cards.find((c) => c.id === task) ?? detail?.card);
  const lines = useMemo((): TalkLine[] => {
    const said = talkOf(messages ?? [], known, members, task);
    const last = said.findLast((l) => l.kind === "them");
    const out = said.map((l): TalkLine =>
      l.kind === "answered"
        ? l
        : {
            kind: l.kind,
            id: l.id,
            text: l.text,
            atMs: l.atMs,
            below: <Below message={l.message} about={task} ready={l === last && card?.state === "done"} />,
          },
    );
    const text = !last && card ? standing(card) : null;
    if (text)
      out.push({
        kind: "them",
        id: "standing",
        text,
        atMs: null,
        below: <Below message={null} about={task} ready={card?.state === "done"} />,
      });
    return out;
  }, [messages, known, members, task, card]);
  const waiting = isFixed(factory) ? [] : waitingDecisions({ decisions: known }).filter((d) => d.task === task);
  const [first] = waiting;
  // One object per question, or every news of the project would take what was picked.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const question = useMemo(() => questionOf(waiting), [first?.id, first?.revision, waiting.length]);
  const who = lead(factory);
  const working = !host.connected
    ? null
    : card
      ? doingNow(card, holderOf(factory, card))
      : who?.state === "working"
        ? { text: who.activity ?? t("Thinking"), sinceMs: who.sinceMs }
        : null;

  const send = useCallback(
    async ({ text, files, images }: TalkSent): Promise<boolean> => {
      if (!fresh && first && text && !files.length && !images.length && !asksBack(text)) {
        const ticket = asksTicket(first) ? ticketIn(text) : null;
        const outcome = await (ticket ? answerDecision(first, "link", ticket) : answerDecision(first, "own", text));
        if (outcome === "done") return true;
        if (outcome === "failed") return false;
      }
      let proof;
      try {
        proof = await recorded({ files, images });
      } catch (error) {
        refused("The file could not be added", error);
        return false;
      }
      if ((await act({ type: "post", task, text, replyTo: null, proof, pin: null })) === null) return false;
      if (fresh) pickAgent(LEAD_ROW, { quiet: true });
      return true;
    },
    [first, task, fresh],
  );
  if (!Talk || !messages)
    return (
      <div className={styles.waiting}>
        <Spinner size={18} />
      </div>
    );
  return (
    <Talk
      key={fresh ? "new" : talkId(task)}
      id={fresh ? `${talkId(null)}:new` : talkId(task)}
      root={root}
      news={news}
      lines={fresh ? NO_LINES : lines}
      working={fresh ? null : working}
      question={fresh ? null : question}
      placeholder={
        fresh
          ? t("What do you want built next?")
          : first && asksTicket(first)
            ? t("Write the ticket's key, such as CRT-719")
            : task !== null && factory.kind.surface === "game"
              ? t("Message the Lead, or pause and point at it")
              : t("Message the Lead")
      }
      off={host.connected ? null : t`${host.name} is not connected. You can write now and send it later.`}
      show={show && { id: show.message, turn: show.turn }}
      send={send}
    />
  );
}

/** About the whole work; `news` stands where it belongs in time. */
export function WorkTalk({ factory, news }: { factory: FactorySnapshot; news?: TalkNews }) {
  return <LeadTalk factory={factory} detail={undefined} task={null} news={news} />;
}

/** A new message to the Lead, before its conversation shows. */
export function NewTalk({ factory }: { factory: FactorySnapshot }) {
  return <LeadTalk factory={factory} detail={undefined} task={null} fresh />;
}

export function TaskConversation({ task }: { task: number }) {
  const factory = useFactory((s) => s.factory);
  const detail = useFactory((s) => s.details.get(task));
  return factory ? <LeadTalk factory={factory} detail={detail} task={task} /> : null;
}

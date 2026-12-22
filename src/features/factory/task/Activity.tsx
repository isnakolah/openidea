/**
 * The activity of a task, read the way one reads a ticket: what the team did and said, what people
 * wrote in Jira and on the pull request, what waits for the person, and the box to write from.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Decision, DecisionOption, FactorySnapshot, Member, Message, TaskDetail, TaskState } from "@/platform/ipc";
import { Button, Icon, IconButton, Menu } from "@/ui";
import { isFixed } from "../board/model";
import { readComments } from "../commentsReading";
import { CommentThread } from "../shared/CommentThread";
import { answerDecision, inOrder, wantsWords } from "../shared/decide";
import { bytes } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { MessageText, ProofTag, Say, TeamLine, TeamMessage, useStamp } from "../shared/Message";
import { Named, People } from "../shared/MessageText";
import { openNeed } from "../shared/NeedsBadge";
import { RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { stateWord } from "../shared/ui";
import { act, useFactory } from "../store";
import styles from "./Activity.module.css";
import { ActivityBox } from "./ActivityBox";
import { destinationsOf, markSeen, seenAt, setActivity, useActivityOf } from "./activityState";
import { Checked, checkedIn, Made, madeBy, WorkFold } from "./Brought";
import { usePlace } from "./open";
import { foldedOf, isUnread, isWaiting, matches, rowsOf, type StreamFilter, type StreamRow } from "./stream";

// ------------------------------------------------------------------------------------- one row

function Status({ state, atMs }: { state: TaskState; atMs: number }) {
  const tx = useTx();
  const stamp = useStamp();
  return (
    <p className={styles.status}>
      <StatusGlyph state={state} />
      <span>
        {tx("Status changed to")} <b>{tx(stateWord(state))}</b>
      </span>
      <time>{stamp(atMs)}</time>
    </p>
  );
}

/** A line the factory writes by itself. One that can be taken back says so. */
function EventRow({ message: m, detail }: { message: Message; detail: TaskDetail }) {
  const tx = useTx();
  const stamp = useStamp();
  const [busy, setBusy] = useState(false);
  const change = m.change === null ? undefined : detail.changes.find((c) => c.id === m.change);
  const undo = async (id: string) => {
    setBusy(true);
    await act({ type: "undoChange", change: id });
    setBusy(false);
  };
  return (
    <p className={styles.event} data-message={m.id}>
      <Icon name="code-link" size={14} />
      <span>
        <MessageText text={m.text} />
      </span>
      <time>{stamp(m.atMs)}</time>
      {change?.undoable && !change.undone && (
        <button type="button" className={styles.link} disabled={busy} onClick={() => void undo(change.id)}>
          {tx("Undo")}
        </button>
      )}
    </p>
  );
}

function Cleaned({ atMs, freedBytes }: { atMs: number; freedBytes: number }) {
  const tx = useTx();
  const stamp = useStamp();
  return (
    <p className={styles.event}>
      <Icon name="branch" size={14} />
      <span>{tx`Worktree removed, ${bytes(freedBytes)} freed. The conversation and its proof are kept.`}</span>
      <time>{stamp(atMs)}</time>
    </p>
  );
}

const ASKS = /^(?:Add|Allow|Are|Can|Change|Do|Does|How|Is|Keep|May|Merge|Open|Remove|Should|Use|What|When|Which|Who)\b/;

/** A question begins a sentence of its own; after a name it goes on. */
const afterName = (question: string) => question.replace(ASKS, (word) => word.toLowerCase());

/** A question or a permission: it carries its own answers, and stays when it is answered. */
function Question({ decision: d, reading }: { decision: Decision; reading: boolean }) {
  const tx = useTx();
  const stamp = useStamp();
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const waiting = d.state === "waiting";
  const root = useRef<HTMLDivElement>(null);
  const answer = async (option: DecisionOption, button: HTMLElement) => {
    // Some answers need words first: the popover has the place for them.
    if (wantsWords(option)) return openNeed(d, button);
    setBusy(true);
    const outcome = await answerDecision(d, option.id);
    setBusy(false);
    setStale(outcome === "stale");
    if (outcome === "done") root.current?.focus({ preventScroll: true });
  };
  return (
    <div ref={root} tabIndex={-1} className={styles.question} data-question={d.id} data-state={d.state}>
      <Say author={d.by === "Factory" ? "Lead" : d.by} atMs={d.askedMs} tone={waiting ? "waiting" : undefined}>
        <p>
          <MessageText text={`@You ${[afterName(d.question), d.why].filter(Boolean).join(" ")}`} />
        </p>
        {waiting && d.impact.length > 0 && (
          <ul className={styles.impact}>
            {d.impact.map((line) => (
              <li key={line}>
                <MessageText text={line} />
              </li>
            ))}
          </ul>
        )}
        {d.proof.length > 0 && (
          <div className={styles.proof}>
            {d.proof.map((p) => (
              <ProofTag key={p.digest} proof={p} />
            ))}
          </div>
        )}
        {waiting ? (
          <TeamLine waits>{tx("Waits for you")}</TeamLine>
        ) : (
          <TeamLine>
            {d.state === "withdrawn"
              ? tx("Taken back")
              : d.answeredMs === null
                ? tx("You answered")
                : tx`You answered, ${stamp(d.answeredMs)}`}
          </TeamLine>
        )}
        {stale && waiting && (
          <p className={styles.stale} role="alert">
            {tx("The question changed in the meantime. Read it again.")}
          </p>
        )}
        {waiting && !reading && (
          <div className={styles.answers}>
            {inOrder(d.options).map((o, i) => (
              <Button
                key={o.id}
                size="small"
                variant={i === 0 ? "primary" : "secondary"}
                disabled={busy}
                onClick={(e) => void answer(o, e.currentTarget)}
              >
                {o.label}
              </Button>
            ))}
            {d.diff && d.task !== null && (
              <Button
                size="small"
                variant="ghost"
                onClick={() => void executeAction("factory.task.changes", { task: d.task })}
              >
                Show What It Changes
              </Button>
            )}
          </div>
        )}
      </Say>
    </div>
  );
}

function Spoken({ message: m, detail }: { message: Message; detail: TaskDetail }) {
  const made = madeBy(detail, m);
  if (made) return <TeamMessage message={m} brought={<Made detail={detail} message={m} made={made} />} />;
  if (checkedIn(detail, m).length) return <TeamMessage message={m} brought={<Checked detail={detail} message={m} />} />;
  return <TeamMessage message={m} before={m.trail && <WorkFold message={m} files={[]} />} />;
}

const Row = memo(function Row({ row, detail, reading }: { row: StreamRow; detail: TaskDetail; reading: boolean }) {
  switch (row.type) {
    case "status":
      return <Status state={row.state} atMs={row.atMs} />;
    case "event":
      return <EventRow message={row.message} detail={detail} />;
    case "cleanup":
      return <Cleaned atMs={row.atMs} freedBytes={row.freedBytes} />;
    case "question":
      return <Question decision={row.decision} reading={reading} />;
    case "comment":
      return <CommentThread detail={detail} comment={row.comment} />;
    default:
      return <Spoken message={row.message} detail={detail} />;
  }
});

/** Who is at work on it now, and a way to watch them. */
function Typing({ members, task }: { members: readonly Member[]; task: number }) {
  const tx = useTx();
  return members
    .filter((m) => m.task === task && m.state === "working" && m.role !== "lead" && m.activity)
    .map((m) => (
      <p key={m.name} className={styles.typing} data-typing={m.name}>
        <RoleFace role={m.role} />
        <span>
          {tx(calledIn(m.name, members))}: {m.activity}
        </span>
        {m.session && (
          <button
            type="button"
            className={styles.link}
            onClick={() => void executeAction("agents.followSession", m.session)}
          >
            {tx("Follow")}
          </button>
        )}
      </p>
    ));
}

// ------------------------------------------------------------------------------------- what is shown

const FILTERS: readonly { id: StreamFilter; label: string; note: string }[] = [
  { id: "all", label: "Everything", note: "" },
  { id: "you", label: "Only What Is for You", note: "Only what is for you" },
  { id: "comments", label: "Only Jira and Pull Requests", note: "Only Jira and the pull request" },
  { id: "team", label: "Only the Team", note: "Only the team" },
  { id: "changes", label: "Only Changes", note: "Only changes" },
];

function Filter({ task, filter }: { task: number; filter: StreamFilter }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <IconButton
        ref={anchor}
        icon="filter"
        title="Show in the Activity"
        pressed={filter !== "all"}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        aria-label={tx("Show in the Activity")}
        items={FILTERS.map((f) => ({
          id: f.id,
          label: f.label,
          checked: f.id === filter,
          run: () => setActivity(task, { filter: f.id }),
        }))}
      />
    </>
  );
}

/** Reads the comments again where they were written, while the task is open. `first`: none are known yet. */
function Reading({ task, first }: { task: number; first: boolean }) {
  const tx = useTx();
  const [busy, setBusy] = useState(true);
  const [turn, setTurn] = useState(0);
  const [failed, setFailed] = useState<readonly string[]>([]);
  useEffect(() => {
    const { done, stop } = readComments(task);
    let live = true;
    done.then(
      ({ jira, pullRequest }) => {
        if (!live) return;
        setBusy(false);
        setFailed([
          ...(jira ? [tx`Jira can't be read now: ${jira}`] : []),
          ...(pullRequest ? [tx`The pull request can't be read now: ${pullRequest}`] : []),
        ]);
      },
      (e: unknown) => {
        if (!live) return;
        setBusy(false);
        setFailed([e instanceof Error ? e.message : String(e)]);
      },
    );
    return () => {
      live = false;
      stop();
    };
    // A change of language does not read them again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task, turn]);
  if (busy && first)
    return (
      <p className={styles.empty} role="status">
        {tx("Reading the comments in Jira and on the pull request…")}
      </p>
    );
  if (!failed.length) return null;
  const again = () => {
    setBusy(true);
    setTurn((n) => n + 1);
  };
  return (
    <div className={styles.failed} role="status">
      <Icon name="warning" size={14} />
      <span>
        {failed.join(" ")} {tx("What was read before stays here.")}
      </span>
      <button type="button" className={styles.link} disabled={busy} onClick={again}>
        {tx("Try Again")}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------------------------- the activity

const NO_DECISIONS: readonly Decision[] = [];
/** The last message somebody asked for that was shown: opening the task again does not go back to it. */
let brought: { message: string; turn: number } | null = null;

/** What was new when the task was opened stays marked until it is opened the next time. */
function useSeen(factory: FactorySnapshot | null | undefined, task: number, rows: readonly StreamRow[]) {
  const project = factory?.projectId ?? "";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read once for each task
  const before = useMemo(() => seenAt(project, task), [project, task]);
  const newest = rows.reduce((ms, r) => (r.atMs === Number.MAX_SAFE_INTEGER ? ms : Math.max(ms, r.atMs)), 0);
  useEffect(() => {
    if (!newest) return;
    const mark = () => document.visibilityState === "visible" && markSeen(project, task, newest);
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [project, task, newest]);
  return before;
}

export function TaskActivity({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const task = detail.card.id;
  const { filter, whole } = useActivityOf(task);
  const list = useRef<HTMLOListElement>(null);
  const decisions = factory?.decisions ?? NO_DECISIONS;
  const members = factory?.members.length ? factory.members : detail.people;
  const reading = factory != null && isFixed(factory);
  const all = useMemo(() => rowsOf(detail, decisions), [detail, decisions]);
  const seen = useSeen(factory, task, all);
  const rows = useMemo(() => all.filter((r) => matches(r, filter)), [all, filter]);
  const hidden = filter === "all" ? foldedOf(rows) : 0;
  const shown = whole ? rows : rows.slice(hidden);
  const bring = useCallback((id: string) => {
    const el = [...(list.current?.children ?? [])].find((o) => (o as HTMLElement).dataset.row === id);
    el?.scrollIntoView({ block: "nearest" });
    return el !== undefined;
  }, []);

  // The page opens so that what waits last for the person is in view.
  const last = all.findLast(isWaiting)?.id;
  const opened = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (opened.current === task) return;
    opened.current = task;
    if (last !== undefined) bring(last);
  }, [task, last, bring]);

  // Somebody asked for one message of it.
  const show = usePlace((s) => s.show);
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (!show || show === brought || !all.some((r) => r.id === show.message)) return;
    setActivity(task, { filter: "all", whole: true });
    const frame = requestAnimationFrame(() => {
      brought = show;
      if (bring(show.message)) setFound(show.message);
    });
    const over = setTimeout(() => setFound(null), 1600);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(over);
    };
    // Once for each time it is asked, not for each new message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, task, bring]);

  const note = FILTERS.find((f) => f.id === filter)!.note;
  return (
    <People.Provider value={members}>
      <section className={styles.activity} aria-label={tx("Activity")}>
        <header className={styles.head}>
          <h2>{tx("Activity")}</h2>
          {note && <span className={styles.note}>{tx(note)}</span>}
          {hidden > 0 && (
            <button
              type="button"
              className={styles.earlier}
              aria-expanded={whole}
              onClick={() => setActivity(task, { whole: !whole })}
            >
              <Icon name="chevron-down" size={12} />
              {whole ? tx`Hide ${hidden} earlier` : tx`Show ${hidden} earlier`}
            </button>
          )}
          <span className={styles.grow} />
          <Filter task={task} filter={filter} />
        </header>
        <Named.Provider value>
          <ol ref={list} className={styles.stream}>
            {shown.map((row) => {
              const fresh = isUnread(row, seen);
              return (
                <li
                  key={`${row.type}:${row.id}`}
                  className={found === row.id ? styles.found : undefined}
                  data-row={row.id}
                  data-type={row.type}
                  data-wait={isWaiting(row) || undefined}
                >
                  {fresh && <span className={styles.mark} role="img" aria-label={tx("New since you last looked")} />}
                  <Row row={row} detail={detail} reading={reading} />
                </li>
              );
            })}
          </ol>
          {!rows.length && <p className={styles.empty}>{tx("Nothing here for this choice.")}</p>}
          {(filter === "all" || filter === "team") && <Typing members={members} task={task} />}
        </Named.Provider>
        {!reading && destinationsOf(detail).length > 1 && <Reading task={task} first={!detail.comments?.length} />}
        {factory && <ActivityBox detail={detail} factory={factory} />}
      </section>
    </People.Provider>
  );
}

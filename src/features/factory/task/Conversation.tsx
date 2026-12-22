/** One conversation for the whole task: every person and every round, oldest first. */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Member, Message, TaskDetail } from "@/platform/ipc";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { MessageView } from "../shared/Message";
import { clock, duration, money, useNow } from "../shared/format";
import { CodeText, personLabel } from "../shared/ui";
import { useFactory } from "../store";
import { showTrail } from "./follow";
import { showTab, usePlace } from "./open";
import { NUMBER } from "./BriefPage";
import { Card } from "./parts";
import { proofOf } from "./places";
import { earlier, including, newest, sticks } from "./window";
import styles from "./task.module.css";

const NOBODY: readonly Member[] = [];
/** Pixels from the end that still count as being at it. */
const AT_END = 24;
/** Pixels from the top at which the messages before are brought. */
const NEAR_TOP = 200;
const MARK_MS = 1600;

function Activity({ text, session }: { text: string; session: string }) {
  const tx = useTx();
  return (
    <button
      type="button"
      className={styles.activity}
      onClick={() => showTrail(session)}
      {...tooltipAttrs("Everything this session did, step by step")}
    >
      <Icon name="chevron-right" size={12} />
      <span>{text}</span>
      <b>{tx("Show Trail")}</b>
    </button>
  );
}

function Agreement({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const n = detail.checks.length;
  const count = NUMBER[n] ? tx(NUMBER[n]).toLowerCase() : String(n);
  return (
    <Card title={n === 1 ? tx("Done means this check passes") : tx`Done means these ${count} checks pass`}>
      <ul className={styles.checks}>
        {detail.checks.map((c) => (
          <li key={c.id} className={styles.check}>
            <Icon name="step-pending" size={12} />
            <span>
              <CodeText>{c.text}</CodeText>
            </span>
          </li>
        ))}
      </ul>
      {detail.checksLocked && (
        <p className={styles.quiet}>{tx("Locked when the plan was approved. None has run yet.")}</p>
      )}
    </Card>
  );
}

/** How long it was built, tested and merged: the moves between columns, as recorded. */
export function phases(detail: TaskDetail): { phase: "building" | "testing" | "merging"; ms: number }[] {
  const { landing, rounds, candidates } = detail;
  if (!landing || !rounds.length) return [];
  const out: { phase: "building" | "testing" | "merging"; ms: number }[] = [];
  for (const [i, round] of rounds.entries()) {
    const candidate = candidates.find((c) => c.round === round.number);
    if (!candidate) return [];
    const until = rounds[i + 1]?.askedMs ?? round.readyMs ?? landing.atMs;
    out.push(
      { phase: "building", ms: candidate.atMs - round.askedMs },
      { phase: "testing", ms: until - candidate.atMs },
    );
    if (i === rounds.length - 1) out.push({ phase: "merging", ms: landing.atMs - until });
  }
  return out.filter((p) => p.ms > 0);
}

const PHASE = { building: "Building", testing: "Testing", merging: "Merging" } as const;

function DoneCard({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { landing, card, rounds, timeMs } = detail;
  if (!landing) return null;
  const parts = phases(detail);
  const proof = proofOf(detail, landing.candidate).find((p) => p.available);
  const against = detail.candidates.at(-2)?.letter ?? null;
  const passed = detail.checks.filter((c) => c.state === "passed").length;
  return (
    <section className={styles.doneCard} aria-label={tx`Done, Version ${landing.version}`}>
      <header>
        <span>
          <Icon name="check" size={12} />
        </span>
        <b>{tx("Done")}</b>
        <time>{clock(landing.atMs)}</time>
        <em>{tx`Version ${landing.version}`}</em>
      </header>
      <dl>
        <div>
          <dd>{card.costUsd === null ? tx("not known") : money(card.costUsd)}</dd>
          <dt>{tx("cost")}</dt>
        </div>
        {timeMs === null ? (
          <div>
            <dd>{tx`${passed} of ${detail.checks.length}`}</dd>
            <dt>{tx("checks passed")}</dt>
          </div>
        ) : (
          <div>
            <dd>{duration(timeMs)}</dd>
            <dt>{tx("request to done")}</dt>
          </div>
        )}
        <div>
          <dd>{rounds.length === 1 ? tx("1 round") : tx`${rounds.length} rounds`}</dd>
          <dt>
            {card.returns === 0
              ? tx("passed first time")
              : card.returns === 1
                ? tx("sent back once")
                : tx`sent back ${card.returns} times`}
          </dt>
        </div>
      </dl>
      {parts.length > 0 && (
        <>
          <div className={styles.phases} aria-hidden="true">
            {parts.map((p, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- phases repeat; position is the identity
              <i key={i} data-phase={p.phase} style={{ flexGrow: p.ms }} />
            ))}
          </div>
          <ul className={styles.legend}>
            {(["building", "testing", "merging"] as const)
              .filter((phase) => parts.some((p) => p.phase === phase))
              .map((phase) => (
                <li key={phase}>
                  <i data-phase={phase} aria-hidden="true" />
                  {tx(PHASE[phase])}
                </li>
              ))}
          </ul>
        </>
      )}
      <footer>
        <Button
          size="small"
          variant="ghost"
          icon="diff"
          onClick={() => void showTab({ task: card.id, view: "changes", letter: landing.candidate, against }, true)}
        >
          What Changed
        </Button>
        {proof && (
          <Button
            size="small"
            variant="ghost"
            icon="run"
            onClick={() => void executeAction("factory.task.proof", { proof })}
          >
            Play the Proof
          </Button>
        )}
      </footer>
    </section>
  );
}

const isMine = (m: Message | undefined) => m?.author === "You";

export interface News {
  count: number;
  from: string;
  show: () => void;
}

export function Conversation({ detail, onNews }: { detail: TaskDetail; onNews: (news: News | null) => void }) {
  const tx = useTx();
  const now = useNow();
  const { messages, people, card } = detail;
  const everyone = useFactory((s) => s.factory?.members ?? NOBODY);
  const lastHeard = useFactory((s) => (s.factory && !s.factory.host.connected ? s.factory.host.asOfMs : null));
  const [shown, setShown] = useState(() => newest(messages.length));
  const [marked, setMarked] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const show = usePlace((s) => s.show);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const seen = useRef(messages.length);
  /** Height below what is being read, kept while earlier messages come in above it. */
  const keep = useRef<number | null>(null);

  const toEnd = useCallback(() => {
    const el = list.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atEnd.current = true;
    seen.current = useFactory.getState().details.get(card.id)?.messages.length ?? 0;
    setAway(false);
    onNews(null);
  }, [card.id, onNews]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (keep.current !== null) {
      el.scrollTop = el.scrollHeight - keep.current;
      keep.current = null;
    }
  }, [shown.from]);

  // New messages: the page goes along, unless the person reads further up or is writing.
  useLayoutEffect(() => {
    const fresh = messages.slice(seen.current);
    const box = document.activeElement;
    const writing = box instanceof HTMLTextAreaElement && !!box.dataset.factoryMessage && box.value.trim() !== "";
    if (!fresh.length || isMine(fresh.at(-1)) || sticks(atEnd.current, writing)) {
      if (atEnd.current || isMine(fresh.at(-1))) toEnd();
      return;
    }
    const from = [...new Set(fresh.map((m) => m.author))].map((name) =>
      name === "Factory"
        ? tx("the factory")
        : personLabel(
            name,
            people.find((m) => m.name === name),
          ),
    );
    atEnd.current = false;
    onNews({ count: fresh.length, from: from.join(", "), show: toEnd });
  }, [messages, people, toEnd, onNews, tx]);

  // The end stays in view while the panel or the box under it changes height.
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      if (atEnd.current) el.scrollTop = el.scrollHeight;
    });
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!show) return;
    const index = messages.findIndex((m) => m.id === show.message);
    if (index < 0) return;
    atEnd.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- brings the asked message into the page
    setShown((s) => including(s, index));
    setMarked(show.message);
    const frame = requestAnimationFrame(() => {
      const el = list.current?.querySelector(`[data-message="${CSS.escape(show.message)}"]`);
      // The page's own move to the end may have come in between.
      atEnd.current = false;
      el?.scrollIntoView({ block: "center" });
    });
    const timer = setTimeout(() => setMarked(null), MARK_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
    // Only a new request moves the page, not a new message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const onScroll = () => {
    const el = list.current!;
    const end = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_END;
    atEnd.current = end;
    setAway(!end);
    if (end) {
      seen.current = messages.length;
      onNews(null);
    }
    if (el.scrollTop < NEAR_TOP && shown.from > 0 && keep.current === null) {
      keep.current = el.scrollHeight - el.scrollTop;
      setShown(earlier);
    }
  };

  const members = [...people, ...everyone.filter((m) => !people.some((p) => p.name === m.name))];
  const working = (card.state === "building" || card.state === "testing" ? everyone : NOBODY).filter(
    (m) => m.task === card.id && m.state === "working" && m.session,
  );
  const visible = messages.slice(shown.from);
  const latest = messages.at(-1);
  const landedAt = messages.findLastIndex((m) => m.kind === "landed");
  const first = messages.findIndex((m) => m.kind !== "notice" && m.author !== "Factory");
  return (
    <div className={styles.thread}>
      <div
        ref={list}
        className={styles.scroll}
        onScroll={onScroll}
        role="log"
        aria-label={tx`Conversation of #${card.id}`}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrolled with the keyboard
        tabIndex={0}
      >
        <div className={styles.messages}>
          {shown.from > 0 && (
            <Button size="small" variant="ghost" onClick={() => setShown(earlier)}>
              {tx`${shown.from} earlier messages`}
            </Button>
          )}
          {visible.map((m, i) => {
            const index = shown.from + i;
            const { trail } = m;
            return (
              <Fragment key={m.id}>
                {trail && <Activity text={trail.summary} session={trail.session} />}
                <div className={marked === m.id ? styles.marked : undefined}>
                  <MessageView
                    message={m}
                    members={members}
                    live={m === latest && working.some((w) => w.name === m.author)}
                  >
                    {index === first &&
                      card.state === "building" &&
                      detail.candidates.length === 0 &&
                      detail.checks.length > 0 && <Agreement detail={detail} />}
                  </MessageView>
                </div>
                {index === landedAt && <DoneCard detail={detail} />}
              </Fragment>
            );
          })}
          {working.map((m) => (
            <Activity
              key={m.name}
              session={m.session!}
              text={[
                lastHeard === null
                  ? tx`${personLabel(m.name, m)} is working`
                  : tx`${personLabel(m.name, m)} was working at ${clock(lastHeard)}`,
                m.sinceMs !== null && lastHeard === null && duration(now - m.sinceMs),
                m.activity !== card.title && m.activity,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </div>
      </div>
      {away && latest && (
        <button type="button" className={styles.toLatest} onClick={toEnd}>
          <Icon name="chevron-down" size={12} />
          {tx`Go to the latest message, ${clock(latest.atMs)}`}
        </button>
      )}
    </div>
  );
}

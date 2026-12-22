/** The Lead tool window: its update, one continuous conversation, the question that waits, and the message box. */
import clsx from "clsx";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { executeAction, useActions } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, Member, Message } from "@/platform/ipc";
import { Button, Icon, IconButton } from "@/ui";
import { DecisionDock, isEvent, MessageBox, MessageView, type MessageExtras } from "../shared/Message";
import { clock } from "../shared/format";
import { LinkedText, TaskRef } from "../shared/ui";
import { Unread } from "../shared/Unread";
import { act, useFactory } from "../store";
import { useActiveTab } from "./activeTab";
import { Inspecting } from "./Inspecting";
import { isFixed, lead, leadAway, waitingDecisions } from "./model";
import { questionsSeen } from "./notify";
import { AwayRecap, Update } from "./Update";
import styles from "./lead.module.css";

export function LeadHeader() {
  const factory = useFactory((s) => s.factory);
  const memory = useActions((s) => s.actions.has("factory.manage.memory"));
  if (!factory) return null;
  return (
    <>
      {!isFixed(factory) && (
        <Button
          size="small"
          variant="ghost"
          icon={factory.paused ? "resume" : "pause"}
          onClick={() => void executeAction(factory.paused ? "factory.resume" : "factory.pause")}
        >
          {factory.paused ? "Resume the Factory" : "Pause the Factory"}
        </Button>
      )}
      {memory && <IconButton icon="history" size="small" action="factory.manage.memory" />}
    </>
  );
}

export function LeadPanel() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const unread = useFactory((s) => s.unread !== null);
  if (!factory)
    return (
      <div className={styles.none}>
        {factory === undefined && unread && <Unread />}
        {factory === null && (
          <>
            <p>{tx("This project has no software factory.")}</p>
            <Button onClick={() => void executeAction("factory.setup.enable")}>Set Up a Software Factory…</Button>
          </>
        )}
      </div>
    );
  return <Conversation factory={factory} />;
}

/** Within this distance of the end the conversation follows new messages. */
const NEAR_END = 40;

function Conversation({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { host, recap, leadTalk, members } = factory;
  const tab = useActiveTab();
  const planning = tab === "factory.plan";
  const away = leadAway(factory);
  // On the plan the talk is about the plan, and without the Lead the update is old: it steps back.
  const [fold, setFold] = useState<{ on: string; folded: boolean } | null>(null);
  const folded = fold?.on === tab ? fold.folded : planning || away;

  const list = useRef<HTMLDivElement>(null);
  // After a time away the recap is read first, from its top.
  const following = useRef(!recap);
  const top = useRef(0);
  const height = useRef(0);
  // By name, not by number: only the latest messages are sent along, so their count stands still.
  const end = leadTalk.at(-1)?.id ?? null;
  const [read, setRead] = useState(end);
  const toEnd = () => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
    following.current = true;
    setRead(end);
  };
  useLayoutEffect(() => {
    const mine = leadTalk.at(-1)?.author === "You";
    if (following.current || mine) toEnd();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only when messages come
  }, [end]);
  const show = useFactory((s) => s.leadShow);
  useEffect(() => {
    if (!show) return;
    following.current = false;
    const frame = requestAnimationFrame(() => {
      const el = list.current?.querySelector(`[data-message="${CSS.escape(show.message)}"]`);
      el?.scrollIntoView?.({ block: "center" });
      top.current = list.current?.scrollTop ?? 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [show]);
  // A decision that opens, or a taller box, must not hide the end that was being read.
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      height.current = el.clientHeight;
      if (el.clientHeight > 0) el.scrollTop = following.current ? el.scrollHeight : top.current;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const waiting = useMemo(() => waitingDecisions(factory), [factory]);
  useEffect(() => questionsSeen(waiting), [waiting]);
  // The last one read may be too old to be sent along: then all of these are new.
  const news = leadTalk.slice(leadTalk.findIndex((m) => m.id === read) + 1).filter((m) => m.author !== "You");
  const send = async (text: string, { replyTo, proof }: MessageExtras) =>
    act({ type: "post", task: null, text, replyTo, proof, pin: null });
  const bare = factory.cards.length === 0 && leadTalk.length < 2;
  const placeholder = away
    ? tx("You can write now. The Lead reads it when it is back.")
    : planning
      ? tx("Ask for a change, or ask why something is in the plan.")
      : bare
        ? tx("What do you want built next?")
        : recap
          ? tx("Ask about anything that happened while you were away.")
          : tx("Ask about anything the team is doing. Asking never pauses the work.");

  return (
    <div className={styles.lead}>
      <div
        ref={list}
        className={styles.scroll}
        onScroll={(e) => {
          const el = e.currentTarget;
          // Hiding the window puts its scrolling back to the start; only a person's own counts.
          if (el.clientHeight !== height.current) return;
          top.current = el.scrollTop;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END;
          if (following.current) setRead(end);
        }}
      >
        <div className={styles.top}>
          {away && <LeadAway factory={factory} />}
          {factory.external === "inspect" ? (
            <Inspecting factory={factory} />
          ) : recap && !planning ? (
            <AwayRecap factory={factory} recap={recap} />
          ) : (
            <Update factory={factory} folded={folded} onFold={() => setFold({ on: tab ?? "", folded: !folded })} />
          )}
        </div>
        <Talk messages={leadTalk} members={members} low={planning} show={show?.message ?? null} />
        {planning && !isFixed(factory) && (
          <p className={styles.hint}>
            {tx("The Lead changes the plan when you ask. The team keeps going while you talk.")}
          </p>
        )}
      </div>
      <div className={styles.bottom}>
        {!isFixed(factory) && <DecisionDock decisions={waiting} />}
        {factory.external === "inspect" ? (
          <p className={styles.hint}>{tx("Another tool runs this project, so there is no Lead to write to.")}</p>
        ) : (
          <MessageBox
            place="lead"
            to={planning ? tx("Lead about the plan") : tx("Lead")}
            placeholder={placeholder}
            members={members}
            onSend={send}
            attaches
            disabled={host.connected ? undefined : tx`Not sent: ${host.name} is not connected.`}
            news={news.length ? { count: news.length, from: news.at(-1)!.author, show: toEnd } : null}
          />
        )}
      </div>
    </div>
  );
}

type Piece = { type: "message"; message: Message } | { type: "handled"; id: string; messages: Message[] };

/** What the Lead noticed and settled stands together, not as a run of single lines. */
function piecesOf(messages: readonly Message[]): Piece[] {
  const out: Piece[] = [];
  for (const message of messages) {
    const last = out.at(-1);
    if (message.kind !== "notice" || !isEvent(message)) out.push({ type: "message", message });
    else if (last?.type === "handled") last.messages.push(message);
    else out.push({ type: "handled", id: message.id, messages: [message] });
  }
  return out;
}

/** Older messages wait behind a button: a long talk opens as fast as a short one. */
const SHOWN = 80;

function Talk({
  messages,
  members,
  low,
  show,
}: {
  messages: readonly Message[];
  members: readonly Member[];
  /** A short talk stands next to the message box. */
  low: boolean;
  /** A message that was asked for, however old. */
  show: string | null;
}) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const first = Math.max(0, messages.length - SHOWN);
  const older = show !== null && messages.slice(0, first).some((m) => m.id === show);
  const hidden = all || older ? 0 : first;
  const pieces = useMemo(() => piecesOf(messages.slice(hidden)), [messages, hidden]);
  return (
    <div className={clsx(styles.talk, low && styles.low)} role="log" aria-label={tx("Conversation with the Lead")}>
      {hidden > 0 && (
        <button type="button" className={styles.link} onClick={() => setAll(true)}>
          {tx`Show ${hidden} earlier messages`}
        </button>
      )}
      {pieces.map((p) =>
        p.type === "handled" && p.messages.length > 1 ? (
          <section key={p.id} className={styles.handled}>
            <b>{tx("Noticed and handled without asking you")}</b>
            <ul>
              {p.messages.map((m) => (
                <li key={m.id}>
                  <Icon name="check" size={12} />
                  <span>
                    {clock(m.atMs)} · <LinkedText>{m.text}</LinkedText>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <MessageView
            key={p.type === "message" ? p.message.id : p.id}
            message={p.type === "message" ? p.message : p.messages[0]!}
            members={members}
          >
            {p.type === "message" && p.message.task !== null && (
              <small className={styles.about}>
                {tx("On")} <TaskRef id={p.message.task} />
              </small>
            )}
          </MessageView>
        ),
      )}
    </div>
  );
}

function LeadAway({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const who = lead(factory)!;
  const fallback = factory.team.find((r) => r.role === "lead")?.fallback.find((m) => m !== who.model);
  const requests = factory.leadTalk.flatMap((m) => m.deliveries).filter((d) => d.state === "queued").length;
  const rows = [
    [tx("Continues"), tx("Work that needs no decision")],
    [
      tx("Waits"),
      requests === 0
        ? tx("Nothing yet")
        : requests === 1
          ? tx("1 request")
          : tx`${requests} requests, in the order they came`,
    ],
    [tx("Starts"), tx("Nothing new")],
    [tx("Approved"), tx("Nothing. Nobody decides in the Lead's place.")],
  ];
  return (
    <section className={styles.away} aria-label={tx("The Lead is not answering")}>
      <header>
        <Icon name="clock" size={14} />
        <b>{tx("The Lead is not answering")}</b>
      </header>
      <p>
        {who.activity ??
          (who.sinceMs === null
            ? tx("It has not answered yet.")
            : tx`It has not answered since ${clock(who.sinceMs)}.`)}{" "}
        {tx("It is tried again by itself, so you can simply wait.")}
      </p>
      <dl>
        {rows.map(([name, text]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      {fallback && (
        <Button
          size="small"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await act({
              type: "setModel",
              member: who.name,
              model: fallback,
              effort: null,
              reason: "The Lead was not answering",
            });
            setBusy(false);
          }}
        >
          {tx`Restart the Lead on ${fallback}`}
        </Button>
      )}
    </section>
  );
}

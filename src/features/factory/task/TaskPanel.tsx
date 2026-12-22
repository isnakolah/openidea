/** The Task tool window: one task's facts, its people, its conversation and the box to speak in it. */
import clsx from "clsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Decision, Member, Role, TaskDetail } from "@/platform/ipc";
import { Button, Icon, IconButton, Menu, Spinner, tooltipAttrs, type MenuItem } from "@/ui";
import { DecisionDock, focusMessageBox, MessageBox, type MessageExtras } from "../shared/Message";
import { clock, duration, money, useNow } from "../shared/format";
import { mentionsOf } from "../shared/mentions";
import { Avatar, personLabel, PriorityTag, SizeTag, StateTag, stateWord, Tag } from "../shared/ui";
import { act, loadTask, setDraft, useFactory } from "../store";
import { Conversation, type News } from "./Conversation";
import { stopFollowing } from "./follow";
import { BOX, followPerson, landOn, openTask, showTab, TASK_KIND, usePlace } from "./open";
import { awayBecause, waitingDecision, type TaskTab } from "./places";
import { useRead } from "./proof";
import { maybeEditorService } from "@/workbench/contributions";
import styles from "./task.module.css";

const NOBODY: readonly Member[] = [];
const NO_DECISIONS: readonly Decision[] = [];

/** Which of the task's own tabs is in front, for the header's buttons. */
function useFrontView(task: number): TaskTab["view"] | null {
  const read = () => {
    const input = maybeEditorService()?.activeInput?.();
    const tab = input?.kind === TASK_KIND ? (input.data as TaskTab) : null;
    return tab?.task === task ? tab.view : null;
  };
  const [view, setView] = useState(read);
  useEffect(() => maybeEditorService()?.onActiveInputChange?.(() => setView(read())));
  return view;
}

/** In the tool window's own title row: the task names the window. */
export function TaskHeader() {
  const tx = useTx();
  const detail = useFactory((s) => (s.openTask === null ? undefined : s.details.get(s.openTask)));
  return detail ? <Header detail={detail} /> : <h2 className={styles.panelTitle}>{tx("Task")}</h2>;
}

function Header({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { card } = detail;
  const view = useFrontView(card.id);
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const letter = card.candidate;
  const items: MenuItem[] = [
    {
      label: "Show the Brief or the Result",
      icon: "document",
      run: () => void showTab({ task: card.id, view: "place" }, true),
    },
    ...(letter
      ? [
          {
            label: "Show What Changed",
            icon: "diff",
            run: () => void showTab({ task: card.id, view: "changes", letter, against: null }, true),
          },
        ]
      : []),
    ...(detail.workspace.state === "ready" && detail.workspace.path
      ? [
          {
            label: "Go to the Worktree",
            icon: "branch",
            run: () => void executeAction("factory.task.worktree", { task: card.id }),
          },
        ]
      : []),
    { kind: "separator" as const },
    ...(card.state === "done"
      ? []
      : card.hold?.reason === "setAside"
        ? [{ label: "Take It Back", icon: "undo", run: () => void act({ type: "takeBack", task: card.id }) }]
        : [
            {
              label: "Set It Aside",
              icon: "archive",
              run: () => void act({ type: "setAside", task: card.id, reason: tx("Set aside by you") }),
            },
          ]),
    { label: "Back to Work", icon: "arrow-left", run: () => void executeAction("factory.task.back") },
  ];
  return (
    <div className={styles.panelHeader}>
      <h2 {...tooltipAttrs(card.title, undefined, true)}>
        <span>#{card.id}</span> {card.title}
      </h2>
      <IconButton
        icon="history"
        title="History of This Task"
        pressed={view === "history"}
        onClick={() => void showTab({ task: card.id, view: "history" }, true)}
      />
      <IconButton
        icon="code-link"
        title="Linked Work"
        pressed={view === "links"}
        onClick={() => void executeAction("factory.task.links", { task: card.id })}
      />
      <IconButton
        ref={more}
        icon="more-horizontal"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={more}
        items={items}
        placement="bottom-end"
        aria-label={tx("More for This Task")}
      />
    </div>
  );
}

/** What the last words of the facts row say, by state. */
function useSince(detail: TaskDetail): string {
  const tx = useTx();
  const now = useNow();
  const host = useFactory((s) => s.factory?.host);
  const { card, checks } = detail;
  if (host && !host.connected) return tx`as of ${clock(host.asOfMs)}`;
  const time = duration(now - card.sinceMs);
  if (now - card.sinceMs < 60_000 && (card.state === "building" || card.state === "testing")) return tx("just moved");
  switch (card.state) {
    case "planned":
      return checks.length === 1 ? tx("1 check") : tx`${checks.length} checks`;
    case "building":
      return tx`${time} in Building`;
    case "testing":
      return tx`${time} in Testing`;
    case "review":
      return tx`${time} in review`;
    case "needsYou":
      return tx`waiting ${time}`;
    case "done":
      return money(card.costUsd);
  }
}

function FactsRow({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const since = useSince(detail);
  const { card } = detail;
  return (
    <div className={styles.factsRow}>
      <StateTag state={card.state} />
      {card.state === "testing" && card.candidate && <Tag tone="quiet">{tx`Candidate ${card.candidate}`}</Tag>}
      {card.state === "done" && card.version !== null && <Tag tone="quiet">{tx`Version ${card.version}`}</Tag>}
      {card.state === "planned" && card.next && <Tag tone="quiet">{tx("Next")}</Tag>}
      {card.state === "building" && card.returns > 0 && <Tag tone="warning">{tx`Sent back ${card.returns}×`}</Tag>}
      <SizeTag size={card.size} />
      <PriorityTag priority={card.priority} />
      <span>{since}</span>
    </div>
  );
}

const ORDER: readonly Role[] = ["lead", "builder", "tester", "designer", "architect", "reviewer", "specialist"];

/** The state of a person in words, for the tooltip: the row itself shows only the small mark. */
function useDoing(): (m: Member, task: number) => string {
  const tx = useTx();
  return (m, task) => {
    const label = personLabel(m.name, m);
    const queued = m.queued ? ` · ${m.queued === 1 ? tx("1 request waits") : tx`${m.queued} requests wait`}` : "";
    if (m.state === "gone") return tx`${label} has left the team`;
    if (m.state === "notAnswering") return tx`${label} is not answering`;
    if (m.state === "paused") return tx`${label} is paused` + queued;
    if (m.task !== null && m.task !== task) return tx`${label} is on #${m.task}` + queued;
    return (m.activity ? `${label} · ${m.activity}` : label) + queued;
  };
}

/** Where a person stands, beside their name in the menu: what they made here, or what they are on. */
function useStanding(detail: TaskDetail): (m: Member) => { shortcut?: string; hint?: string } {
  const tx = useTx();
  const cards = useFactory((s) => s.factory?.cards);
  return (m) => {
    const { card, candidates } = detail;
    if (m.task !== null && m.task !== card.id) {
      const other = cards?.find((c) => c.id === m.task);
      if (!other) return { shortcut: `#${m.task}` };
      return { shortcut: `#${m.task} · ${tx(stateWord(other.state))}`, hint: `#${m.task} ${other.title}` };
    }
    const made = candidates.findLast((c) => c.by === m.name);
    if (made && card.state !== "building")
      return { shortcut: tx`Built candidate ${made.letter}`, hint: tx`Handed off ${clock(made.atMs)}` };
    return m.task === card.id ? { shortcut: tx(stateWord(card.state)) } : {};
  };
}

function PersonButton({
  person,
  same,
  detail,
  named,
}: {
  person: Member;
  same: Member[];
  detail: TaskDetail;
  named: boolean;
}) {
  const tx = useTx();
  const doing = useDoing();
  const following = useFactory((s) => s.following);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const task = detail.card.id;
  const chosen = same.find((m) => m.name === following);
  const shown = chosen ?? person;
  const elsewhere = shown.task !== null && shown.task !== task;
  const connected = useFactory((s) => s.factory?.host.connected ?? false);
  const standing = useStanding(detail);
  const label = personLabel(shown.name, shown);
  const item = (m: Member): MenuItem => ({
    label: personLabel(m.name, m),
    verbatim: true,
    ...standing(m),
    checked: m.name === following,
    run: () => void followPerson(m.name),
  });
  const here = same.filter((m) => m.task === task || (m.task === null && detail.people.some((p) => p.name === m.name)));
  const others = same.filter((m) => !here.includes(m));
  // Also what a mention is completed from, so it stays as the roles are written.
  const word = shown.role === "tester" ? "Tester" : "Builder";
  const items: MenuItem[] = [
    ...(here.length ? [{ kind: "header" as const, label: "On This Task" }, ...here.map(item)] : []),
    ...(others.length ? [{ kind: "header" as const, label: "On Other Tasks" }, ...others.map(item)] : []),
    { kind: "separator" as const },
    {
      label: "Ask One of Them Here…",
      run: () => {
        const place = `task:${task}`;
        stopFollowing();
        const draft = useFactory.getState().drafts[place] ?? "";
        setDraft(place, `${draft}${draft && !/\s$/.test(draft) ? " " : ""}@${word}`);
        // Once the menu gave the keyboard back.
        setTimeout(() => focusMessageBox(true), 50);
      },
    },
    {
      label: tx`Ask the Lead for Another ${word} on #${task}`,
      verbatim: true,
      run: () =>
        void act({
          type: "post",
          task,
          text: `@Lead ${tx`Can this task have another ${word}?`}`,
          replyTo: null,
          proof: [],
          pin: null,
        }),
    },
  ];
  return (
    <span className={clsx(styles.person, chosen && styles.personChosen, elsewhere && styles.personAway)}>
      <button
        type="button"
        aria-pressed={!!chosen}
        aria-label={tx`Follow ${label}`}
        onClick={() => void (chosen ? stopFollowing() : followPerson(shown.name))}
        {...tooltipAttrs(doing(shown, task), undefined, true)}
      >
        <Avatar
          name={shown.name}
          member={shown}
          size="small"
          active={connected && shown.state === "working" && shown.task === task}
        />
        {(named || chosen) && <span>{label}</span>}
      </button>
      {same.length > 1 && (
        <>
          <button
            ref={anchor}
            type="button"
            className={styles.personMore}
            aria-label={tx("Choose who to follow")}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            {...tooltipAttrs("Choose who to follow")}
          >
            <Icon name="chevron-down" size={12} />
          </button>
          <Menu
            open={open}
            onClose={() => setOpen(false)}
            anchor={anchor}
            items={items}
            placement="bottom-start"
            aria-label={tx("Choose who to follow")}
          />
        </>
      )}
    </span>
  );
}

function PeopleBar({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const following = useFactory((s) => s.following);
  const team = useFactory((s) => s.factory?.members ?? NOBODY);
  // The team's copy of a person is the newer one.
  const people = detail.people.map((p) => team.find((m) => m.name === p.name) ?? p);
  const roles = ORDER.flatMap((role) => {
    const here = people.filter((m) => m.role === role);
    if (!here.length) return [];
    if (role === "specialist") return here.map((m) => ({ person: m, same: [m] }));
    const person =
      here.find((m) => m.task === detail.card.id && m.state === "working") ??
      here.find((m) => m.state !== "gone") ??
      here[0]!;
    // Only Builders and Testers come in numbers.
    const more =
      role === "builder" || role === "tester"
        ? team.filter((m) => m.role === role && !here.some((h) => h.name === m.name))
        : [];
    return [{ person, same: [...here, ...more] }];
  });
  const few = roles.length <= 3;
  return (
    <div className={styles.people} role="toolbar" aria-label={tx("People on this task")}>
      <button type="button" className={styles.all} aria-pressed={following === null} onClick={stopFollowing}>
        <Icon name="swarm" size={14} />
        {few ? tx("Everyone") : tx("All")}
      </button>
      <i aria-hidden="true" />
      {roles.map(({ person, same }) => (
        <PersonButton
          key={person.name}
          person={person}
          same={same}
          detail={detail}
          named={few || (person.state === "working" && person.task === detail.card.id)}
        />
      ))}
    </div>
  );
}

function Panel({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { card } = detail;
  const following = useFactory((s) => s.following);
  const host = useFactory((s) => s.factory?.host);
  const decisions = useFactory((s) => s.factory?.decisions ?? NO_DECISIONS);
  const [news, setNews] = useState<News | null>(null);
  const decision = waitingDecision(detail, decisions);
  const person = detail.people.find((m) => m.name === following);
  const name = following && personLabel(following, person);
  const everyone = tx`Everyone on #${card.id}`;
  const waiting = decision && !decisions.includes(decision) ? [decision, ...decisions] : decisions;
  const offline = awayBecause(detail, host) === "host" || (host && !host.connected);
  const panel = useRef<HTMLDivElement>(null);
  const land = usePlace((s) => s.land === BOX);
  useEffect(() => {
    if (land) landOn(panel.current?.querySelector("textarea[data-factory-message]") ?? null);
  }, [land]);
  const send = useCallback(
    async (text: string, { replyTo, proof }: MessageExtras) => {
      // Speaking while following someone is speaking to them, unless someone else is named.
      const said = following && !mentionsOf(text).length ? `@${following} ${text}`.trim() : text;
      return act({ type: "post", task: card.id, text: said, replyTo, proof, pin: null });
    },
    [card.id, following],
  );
  return (
    <div ref={panel} className={styles.panel} data-task-panel={card.id}>
      <FactsRow detail={detail} />
      <PeopleBar detail={detail} />
      <Conversation key={card.id} detail={detail} onNews={setNews} />
      {decision && <DecisionDock decisions={waiting} first={decision.id} />}
      <MessageBox
        place={following ? `follow:${card.id}:${following}` : `task:${card.id}`}
        to={name ? tx`${name} on #${card.id}` : everyone}
        toChoices={[
          { label: everyone, verbatim: true, checked: !following, run: stopFollowing },
          ...detail.people
            .filter((m) => m.state !== "gone")
            .map((m) => ({
              label: personLabel(m.name, m),
              verbatim: true,
              checked: m.name === following,
              run: () => void followPerson(m.name),
            })),
        ]}
        placeholder={
          offline
            ? tx("Write now, send later. Your draft is kept here.")
            : name
              ? tx`Ask ${name}. The work does not stop.`
              : decision
                ? tx("Ask a question first. The decision waits.")
                : card.state === "done"
                  ? tx("Ask about this task, or say what to change.")
                  : tx("Message the task. Type @ to ask one person.")
        }
        members={detail.people}
        disabled={offline ? tx`Sending is off until ${host!.name} answers.` : undefined}
        news={news}
        attaches
        onSend={send}
      />
    </div>
  );
}

export function TaskPanel() {
  const tx = useTx();
  const id = useFactory((s) => s.openTask);
  const detail = useFactory((s) => (id === null ? undefined : s.details.get(id)));
  const read = useRead(id !== null && !detail ? `${id}` : null, () => loadTask(id!));
  if (id === null)
    return (
      <div className={styles.lost}>
        <p>{tx("No task is open")}</p>
        <small>{tx("Click a card on the board to go where its work is.")}</small>
        <Button size="small" onClick={() => void executeAction("factory.board.open")}>
          Open the Board
        </Button>
      </div>
    );
  if (!detail)
    return read.state === "failed" ? (
      <div className={styles.lost} role="alert">
        <p>{tx`Can't open #${id}`}</p>
        <small>{read.why}</small>
        <Button size="small" onClick={() => void openTask(id)}>
          Try Again
        </Button>
      </div>
    ) : (
      <div className={styles.waiting}>
        <Spinner size={18} />
      </div>
    );
  return <Panel detail={detail} />;
}

/** The Team page: who is here, on what, and with which model; one page per person. */
import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { executeAction, useActions } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot, LeadChange, Member, Message } from "@/platform/ipc";
import { Button, Icon, IconButton, MotionGroup, Popup, showContextMenu, type MenuItem } from "@/ui";
import { isFollowable } from "../follow/rows";
import { FollowButton, followItem, type FollowArg } from "../shared/FollowButton";
import { worded, wordedAll } from "../shared/hostWords";
import { ToldDecision } from "../shared/DecisionLine";
import { clock, duration, useNow, when } from "../shared/format";
import { plainNames, taskName, titleBeside } from "../shared/names";
import { repositoriesOf } from "../shared/repository";
import type { InRepository } from "../shared/repositoryTypes";
import { Avatar, FactoryRow, LinkedText, personLabel, TaskRef, Tag } from "../shared/ui";
import { act, loadTask, useFactory } from "../store";
import { writeToLead } from "../place/Conversation";
import { isFixed } from "./model";
import { useTeamView } from "./teamView";
import styles from "./team.module.css";

function AddButton() {
  const factory = useFactory((s) => s.factory);
  const member = useTeamView((s) => s.member);
  const [adding, setAdding] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  if (!factory || member !== null || factory.external === "inspect") return null;
  return (
    <>
      <IconButton
        ref={anchor}
        icon="plus"
        size="small"
        title="Add a Specialist"
        disabled={!factory.host.connected}
        aria-haspopup="dialog"
        aria-expanded={adding}
        onClick={() => setAdding(true)}
      />
      {adding && <AddSpecialist anchor={anchor} onClose={() => setAdding(false)} />}
    </>
  );
}

function AddSpecialist({ anchor, onClose }: { anchor: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const tx = useTx();
  const [name, setName] = useState("");
  const [responsibility, setResponsibility] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = name.trim() !== "" && responsibility.trim() !== "" && !busy;
  return (
    <Popup
      open
      onClose={onClose}
      anchor={anchor}
      placement="bottom-end"
      role="dialog"
      aria-label={tx("Add a Specialist")}
      trapFocus
      className={styles.add}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          setBusy(true);
          const done = await act({
            type: "addSpecialist",
            name: name.trim(),
            responsibility: responsibility.trim(),
            tools: [],
          });
          setBusy(false);
          if (done) onClose();
        }}
      >
        <label>
          <span>{tx("Name")}</span>
          <input
            data-autofocus=""
            type="text"
            value={name}
            placeholder={tx("Accessibility")}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          <span>{tx("Responsible for")}</span>
          <textarea rows={2} value={responsibility} onChange={(e) => setResponsibility(e.target.value)} />
        </label>
        <footer>
          <small>{tx("Works only when called, with the tools every member has.")}</small>
          <Button size="small" variant="primary" type="submit" disabled={!ready}>
            Add
          </Button>
        </footer>
      </form>
    </Popup>
  );
}

export function TeamEditor() {
  const tx = useTx();
  const member = useTeamView((s) => s.member);
  return (
    <div className={styles.page}>
      <FactoryRow
        left={<span className={styles.summary}>{tx("Who does the work, and with which model")}</span>}
        right={<AddButton />}
      />
      <MotionGroup when={member} page={member ?? ""} className={styles.shown}>
        <TeamPanel />
      </MotionGroup>
    </div>
  );
}

function TeamPanel() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const { member } = useTeamView();
  if (!factory)
    return factory === null ? <p className={styles.none}>{tx("This project has no software factory.")}</p> : null;
  if (factory.external === "inspect")
    return <p className={styles.none}>{tx("Another tool runs this project. Nobody of this factory works on it.")}</p>;
  const shown = factory.members.find((m) => m.name === member);
  return shown ? <MemberPage key={shown.name} member={shown} factory={factory} /> : <Everyone factory={factory} />;
}

function Everyone({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { members } = factory;
  const busy = members.filter((m) => m.state === "working" || m.state === "waiting" || m.state === "notAnswering");
  const free = members.filter((m) => m.state === "idle" || m.state === "paused");
  const gone = members.filter((m) => m.state === "gone");
  // Someone the Lead brought in: its reason, and the way back. One that is taken back here stays until the page is
  // left, struck, so the keyboard keeps its place; whoever it brought in is gone by then.
  const [before] = useState(() => ({
    undone: new Set(factory.plan.changes.filter((c) => c.undone).map((c) => c.id)),
    added: members.filter((m) => m.addedByLead).map((m) => m.label),
  }));
  const brought = (c: LeadChange) =>
    c.undone
      ? !before.undone.has(c.id) &&
        [...before.added, ...members.filter((m) => m.addedByLead).map((m) => m.label)].some((l) => c.what.includes(l))
      : c.undoable && members.some((m) => m.addedByLead && m.state !== "gone" && c.what.includes(m.label));
  const joined = factory.plan.changes.filter(brought);
  return (
    <div className={styles.team}>
      <div className={styles.list}>
        <Group id="busy" title={tx("On a task")} count={busy.length} members={busy} factory={factory} />
        <Group
          id="free"
          title={factory.paused ? tx("Paused") : t("factory.free")}
          note={factory.paused ? undefined : tx("using no memory")}
          count={free.length}
          members={free}
          factory={factory}
        />
        <Group id="gone" title={tx("Replaced")} count={gone.length} members={gone} factory={factory} closed />
      </div>
      {joined.map((c) => (
        <div key={c.id} className={styles.joined}>
          <ToldDecision change={c} />
        </div>
      ))}
    </div>
  );
}

function Group({
  id,
  title,
  note,
  count,
  members,
  factory,
  closed = false,
}: {
  id: string;
  title: string;
  note?: string;
  count: number;
  members: readonly Member[];
  factory: FactorySnapshot;
  closed?: boolean;
}) {
  const folded = useTeamView((s) => s.folded[id]) ?? closed;
  if (!count) return null;
  return (
    <section>
      <button
        type="button"
        className={styles.group}
        aria-expanded={!folded}
        onClick={() => useTeamView.setState((s) => ({ folded: { ...s.folded, [id]: !folded } }))}
      >
        <Icon name={folded ? "chevron-right" : "chevron-down"} size={12} />
        <b>{title}</b>
        <span>
          {count}
          {note && `, ${note}`}
        </span>
      </button>
      {!folded && (
        <ul>
          {members.map((m) => (
            <Row key={m.name} member={m} factory={factory} />
          ))}
        </ul>
      )}
    </section>
  );
}

const titleOf = ({ cards, setAside }: FactorySnapshot, task: number | null) => {
  const card = [...cards, ...setAside].find((c) => c.id === task);
  return card && titleBeside(card);
};

/** The repository of its task; nothing in home. */
const elsewhereOf = ({ repository }: Member & InRepository, factory: FactorySnapshot): string | undefined =>
  repositoriesOf(factory).find((r) => !r.home && r.id === repository)?.name;

/** What the member says it does, with the tasks by their names. */
const activityOf = (m: Member) => m.activity && plainNames(worded(m.activity));

const quiet = (m: Member) => m.role !== "specialist" && m.label.toLowerCase().startsWith(m.role);

/** "Sonnet 5.6 · medium"; the role only when the name does not say it. */
function withModel(m: Member, tx: ReturnType<typeof useTx>): string {
  return [quiet(m) ? null : tx("Specialist"), m.model, m.effort].filter(Boolean).join(" · ");
}

/** What the member can be followed on: the Lead on the whole work, anybody else on their task. */
function followOf(m: Member, factory: FactorySnapshot): FollowArg | null {
  if (m.state !== "working" && m.state !== "waiting") return null;
  if (m.role === "lead") return { lead: true };
  const card = factory.cards.find((c) => c.id === m.task);
  return card && isFollowable(factory, card) ? { task: card.id } : null;
}

function memberMenu(m: Member, tx: ReturnType<typeof useTx>, factory: FactorySnapshot): MenuItem[] {
  const offline = !factory.host.connected;
  const fixed = isFixed(factory);
  const to = followOf(m, factory);
  return [
    { label: "Open", run: () => useTeamView.setState({ member: m.name }) },
    ...(to ? [followItem(to)] : []),
    ...(m.task === null
      ? []
      : [
          {
            label: tx`Open ${taskName(m.task)}`,
            verbatim: true,
            disabled: offline,
            run: () => void executeAction("factory.task.open", { task: m.task }),
          } satisfies MenuItem,
        ]),
    {
      label: tx`Ask the Lead About ${personLabel(m.name, m)}`,
      verbatim: true,
      disabled: fixed,
      run: () => writeToLead(null, `${m.label}: `),
    },
    ...(m.role === "lead" || m.state === "gone"
      ? []
      : [
          { kind: "separator" } satisfies MenuItem,
          {
            label: "Replace",
            hint: tx("Someone new takes over the task, with the conversation, the files and the open requests"),
            disabled: fixed,
            run: () => void act({ type: "replaceMember", member: m.name, reason: "Asked for by the person" }),
          } satisfies MenuItem,
        ]),
  ];
}

function Row({ member: m, factory }: { member: Member; factory: FactorySnapshot }) {
  const tx = useTx();
  const open = useTeamView((s) => s.open === m.name);
  const title = titleOf(factory, m.task);
  const to = followOf(m, factory);
  const doing =
    m.state === "notAnswering"
      ? tx("not answering")
      : m.state === "gone"
        ? m.replacedBy
          ? tx`replaced by ${personLabel(m.replacedBy)}`
          : t("factory.left")
        : m.task !== null
          ? null
          : (activityOf(m) ?? (m.state === "paused" ? tx("paused") : tx("free")));
  return (
    <li>
      <div className={clsx(styles.row, open && styles.openRow)}>
        <button
          type="button"
          className={styles.name}
          aria-expanded={open}
          onClick={() => useTeamView.setState({ open: open ? null : m.name })}
          onDoubleClick={() => useTeamView.setState({ member: m.name })}
          onContextMenu={(e) => {
            e.preventDefault();
            showContextMenu(e, memberMenu(m, tx, factory));
          }}
        >
          <Avatar name={m.name} member={m} active={m.state === "working" && factory.host.connected} />
          <b>{personLabel(m.name, m)}</b>
          <span className={styles.what}>
            {withModel(m, tx)}
            {doing && ` · ${doing}`}
            {m.task !== null && ` · ${taskName(m.task)} ${title ?? activityOf(m) ?? ""}`}
          </span>
        </button>
        {to && <FollowButton to={to} called={personLabel(m.name, m)} size="small" />}
        {m.queued > 0 && <Tag tooltip={tx("Requests waiting for this person")}>{String(m.queued)}</Tag>}
        {m.addedByLead && <Tag tone="quiet">{tx("Added by the Lead")}</Tag>}
      </div>
      {open && (
        <div className={styles.detail}>
          <Rules member={m} factory={factory} />
          <div className={styles.actions}>
            <Button size="small" onClick={() => useTeamView.setState({ member: m.name })}>
              Model and History
            </Button>
            {m.task !== null && (
              <Button
                size="small"
                variant="ghost"
                disabled={!factory.host.connected}
                onClick={() => void executeAction("factory.task.open", { task: m.task })}
              >
                {tx`Open ${taskName(m.task)}`}
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function Paths({ paths }: { paths: readonly string[] }) {
  return paths.map((p, i) => (
    <span key={p}>
      {i > 0 && ", "}
      {p.includes("/") ? <code>{p}</code> : p}
    </span>
  ));
}

/** What the person agreed for everyone, and this member's own part of it. */
function Rules({ member: m, factory }: { member: Member; factory: FactorySnapshot }) {
  const tx = useTx();
  const { delegation: d } = factory;
  const writes = m.role === "builder" || m.role === "designer";
  const rows: [string, ReactNode][] = [
    [tx("Responsible for"), worded(m.responsibility)],
    [
      tx("May always"),
      m.tools.length ? (
        m.tools.join(", ")
      ) : writes ? (
        <>
          {tx("Read the project, and edit in its own worktree:")} <Paths paths={d.mayChange} />
        </>
      ) : m.role === "lead" ? (
        tx("Plan, give out work and settle requests inside what you delegated")
      ) : (
        tx("Read the project")
      ),
    ],
  ];
  if (m.role !== "lead" && d.byRequest.length)
    rows.push([tx("Must ask the Lead"), <Paths key="p" paths={d.byRequest} />]);
  rows.push([
    m.role === "lead" ? tx("Must ask you") : tx("Never"),
    <Paths key="n" paths={[...d.protected, ...d.alwaysAsk.map(worded)]} />,
  ]);
  return (
    <dl className={styles.rules}>
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

type Event = { atMs: number; who: string; text: string };

function eventsOf(messages: readonly Message[], changes: readonly LeadChange[]): Event[] {
  const moves = messages
    .filter((m) => m.kind === "notice" || m.kind === "round")
    .map((m) => ({ atMs: m.atMs, who: m.author, text: m.text }));
  const decided = changes
    .filter((c) => !c.undone)
    .map((c) => ({ atMs: c.atMs, who: "Lead", text: wordedAll(`${c.what}.`, c.why) }));
  return [...moves, ...decided].sort((a, b) => a.atMs - b.atMs);
}

function MemberPage({ member: m, factory }: { member: Member; factory: FactorySnapshot }) {
  const tx = useTx();
  const now = useNow();
  const { task } = m;
  const detail = useFactory((s) => (task === null ? undefined : s.details.get(task)));
  const [failed, setFailed] = useState<string | null>(null);
  const limits = useActions((s) => s.actions.has("factory.limits.open"));
  useEffect(() => {
    if (task === null || !factory.host.connected) return;
    loadTask(task).catch((e: unknown) => setFailed(plainNames(worded(e instanceof Error ? e.message : String(e)))));
  }, [task, factory.host.connected]);
  const title = titleOf(factory, task);
  const repository = elsewhereOf(m, factory);
  const label = personLabel(m.name, m);
  const events = detail ? eventsOf(detail.messages, detail.changes) : [];
  // As on the page of everyone: the one that is taken back here stays, struck.
  const [read, setRead] = useState<{ task: number | null; undone: ReadonlySet<string> } | null>(null);
  if (detail && read?.task !== task)
    setRead({ task, undone: new Set(detail.changes.filter((c) => c.undone).map((c) => c.id)) });
  const last = detail?.changes.findLast((c) => (c.undone ? read?.task === task && !read.undone.has(c.id) : c.undoable));
  return (
    <div className={styles.page}>
      <nav className={styles.crumbs} aria-label={tx("Team")}>
        <IconButton
          icon="arrow-left"
          size="small"
          title="Back to the Team"
          onClick={() => useTeamView.setState({ member: null })}
        />
        <span>{tx("Team")} /</span>
        <b>{label}</b>
        <span className={styles.grow} />
        <IconButton
          icon="more"
          size="small"
          title="Actions"
          aria-haspopup="menu"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            showContextMenu({ x: r.left, y: r.bottom + 2 }, memberMenu(m, tx, factory).slice(1));
          }}
        />
      </nav>
      <div className={styles.pageBody}>
        <header className={styles.who}>
          <Avatar name={m.name} member={m} active={m.state === "working"} />
          <div>
            <b>{label}</b>
            <span>
              {task !== null ? (
                <>
                  {t("factory.onTask")} <TaskRef id={task} title={title} />
                  {m.sinceMs !== null && ` ${tx`for ${duration(now - m.sinceMs)}`}`}
                </>
              ) : (
                (activityOf(m) ?? tx("free"))
              )}
            </span>
          </div>
        </header>
        <dl className={clsx(styles.rules, styles.model)}>
          <div>
            <dt>{tx("Model")}</dt>
            <dd>
              <b>{m.model ?? tx("The provider's own choice")}</b>
              {m.usualModel && m.usualModel !== m.model && ` · ${tx`usually ${m.usualModel}`}`}
            </dd>
          </div>
          {m.effort && (
            <div>
              <dt>{tx("Effort")}</dt>
              <dd>{m.effort}</dd>
            </div>
          )}
          {m.modelReason && (
            <div>
              <dt>{tx("Why this one")}</dt>
              <dd>{plainNames(worded(m.modelReason))}</dd>
            </div>
          )}
          {repository && (
            <div>
              <dt>{tx("Repository")}</dt>
              <dd>{repository}</dd>
            </div>
          )}
          {m.branch && (
            <div>
              <dt>{tx("Branch")}</dt>
              <dd>
                <code>{m.branch}</code>
              </dd>
            </div>
          )}
        </dl>
        {task !== null && (
          <section>
            <h2 className={styles.heading}>{tx`What happened on ${taskName(task)}`}</h2>
            {failed && !detail ? (
              <p className={styles.quiet}>{failed}</p>
            ) : detail && events.length === 0 ? (
              <p className={styles.quiet}>{tx("Nothing unusual so far.")}</p>
            ) : (
              <ol className={styles.events}>
                {events.map((e) => (
                  <li key={`${e.atMs} ${e.text}`}>
                    <time title={when(e.atMs)}>{clock(e.atMs)}</time>
                    <Avatar name={e.who} size="small" />
                    <span>
                      <LinkedText names>{e.text}</LinkedText>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
        <section>
          <h2 className={styles.heading}>{tx("What was agreed")}</h2>
          <Rules member={m} factory={factory} />
        </section>
      </div>
      {last && (
        <div className={styles.joined}>
          <ToldDecision change={last} />
        </div>
      )}
      {limits && (
        <button type="button" className={styles.link} onClick={() => void executeAction("factory.limits.open")}>
          {tx("What the Lead May Decide")}
        </button>
      )}
    </div>
  );
}

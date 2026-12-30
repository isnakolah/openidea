/** The trackers and histories the factory reads: when each was read last, and what changed there. */
import { useState, type ReactNode } from "react";
import { executeAction, executeActionOrThrow } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { BriefLine, FactorySnapshot, Message, Source, SourceState } from "@/platform/ipc";
import { Button, EmptyState, Icon, IconButton, Select, T } from "@/ui";
import { factoryClient } from "../client";
import { clock, clockOrDay, when } from "../shared/format";
import { worded, wordedAll } from "../shared/hostWords";
import { nameOf, taskTitle, withNames } from "../shared/names";
import { TaskStatus } from "../shared/TaskStatus";
import { isLeftOut, TRACKERS as NAMES } from "../shared/trackers";
import { act, refreshFactory, useFactory } from "../store";
import { registerSection } from "./FactoryView";
import { Facts, GridTable, Problem } from "./parts";
import { Cell, Entry, keepFocus, OfFactory, RecordHead, useOpened } from "./records";
import { BRING_BACK, LEAVE_OUT } from "./sourceActions";
import styles from "./manage.module.css";
import own from "./records.module.css";

/** The settings page where each tracker is signed in to. */
const SIGN_IN: Record<string, string> = {
  github: "vcs.github",
  jira: "vcs.jira",
  azure: "vcs.azureDevOps",
};

const TRACKERS = [
  { id: "github", title: "GitHub", page: "vcs.github" },
  { id: "jira", title: "Jira", page: "vcs.jira" },
  { id: "azure", title: "Azure DevOps", page: "vcs.azureDevOps" },
];

const ICONS: Record<string, string> = {
  commits: "commit",
  worktrees: "branch",
  docs: "file",
  checks: "check",
  notes: "edit",
  sessions: "toolwindow-agents",
  agent: "toolwindow-agents",
  github: "toolwindow-github-issues",
  jira: "ticket",
  azure: "ticket",
};

/** A folder that was added by hand is `added:<path>`. */
const iconOf = ({ id }: Source) => ICONS[id] ?? (id.startsWith("added:") ? "folder" : "list");

const WORDS: Record<SourceState, string> = {
  waiting: "Waiting",
  reading: "Reading",
  get done() {
    return t("factory.source.read");
  },
  skipped: "Skipped",
  notSignedIn: "Not signed in",
  failed: "Failed",
};

/** Read once, while the factory was set up. */
const ONCE = ["worktrees", "checks", "sessions", "agent"];

const canReadAgain = (source: Source) =>
  !ONCE.includes(source.id) && source.state !== "notSignedIn" && !isLeftOut(source);

/** Stands for every source at once; no source has this id. */
const ALL = "";
/** Stands for none: one is being left out. */
const LEAVING = "leaving";

/** What a reading brought, by the lists before and after it: the host does not say. */
function broughtBy(before: Source | undefined, after: Source): number {
  const known = new Set(before?.changes.map((c) => `${c.atMs}:${c.text}`));
  return after.changes.filter((c) => !known.has(`${c.atMs}:${c.text}`)).length;
}

interface RowProps {
  source: Source;
  factory: FactorySnapshot;
  /** Changes the reading asked for here brought; `undefined` while none was asked for. */
  brought: number | undefined;
  /** It is being read because somebody asked for it here. */
  asked: boolean;
  busy: boolean;
  open: boolean;
  onToggle: () => void;
  onRead: () => Promise<void>;
  onLeaveOut: (out: boolean) => Promise<void>;
}

function Row({ source, factory, brought, asked, busy, open, onToggle, onRead, onLeaveOut }: RowProps) {
  const tx = useTx();
  const { id, state, lastMs, changes } = source;
  const title = tx(source.title);
  const page = SIGN_IN[id];
  const again = canReadAgain(source);
  const name = NAMES[id];
  const out = isLeftOut(source);
  const reading = state === "reading" || asked;
  const read = state === "done" && lastMs !== null;
  const failed = state === "failed";
  const last = failed ? tx("Could not be read") : read ? tx`Read ${when(lastMs)}` : undefined;
  return (
    <Entry
      id={id}
      name={title}
      open={open}
      onToggle={onToggle}
      tip={last}
      cells={
        <>
          <Cell col="source">
            <span className={own.line}>
              <Icon name={iconOf(source)} size={16} />
              <span className={own.words}>{title}</span>
            </span>
          </Cell>
          <Cell col="reads" act tone={failed ? "danger" : "secondary"}>
            <span className={own.what}>{withNames(worded(source.detail))}</span>
            {page && (state === "notSignedIn" || failed) && (
              <Button size="small" className={own.small} onClick={() => void executeAction("file.settings", page)}>
                Sign In…
              </Button>
            )}
          </Cell>
          <Cell col="brought" tone={brought ? undefined : "muted"} live>
            {read && brought !== undefined
              ? brought === 0
                ? tx("Up to date")
                : t("factory.sources.new", { count: brought })
              : changes.length > 0 && t("factory.sources.changes", { count: changes.length })}
          </Cell>
          <Cell col="read" end tone={failed ? "danger" : "muted"} tooltip={last}>
            {reading ? t("factory.reading") : read ? clockOrDay(lastMs) : tx(WORDS[state])}
          </Cell>
          <Cell col="leave" act>
            {name && (
              <IconButton
                icon={out ? "eye" : "hide"}
                size="small"
                title={out ? tx`Read ${name} Again` : tx`Leave Out ${name}`}
                data-tooltip-focus=""
                aria-disabled={busy || reading || undefined}
                onClick={(e) => !busy && !reading && void keepFocus(e.currentTarget, () => onLeaveOut(!out))}
              />
            )}
          </Cell>
          <Cell col="again" act>
            {again && (
              <IconButton
                icon="refresh"
                size="small"
                title={tx`Read ${title} Now`}
                data-tooltip-focus=""
                aria-disabled={busy || reading || undefined}
                onClick={(e) => !busy && !reading && void keepFocus(e.currentTarget, onRead)}
              />
            )}
          </Cell>
        </>
      }
    >
      {changes.length > 0
        ? changes.map((line, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- a source can report the same change twice
            <Difference key={i} line={line} source={source} factory={factory} />
          ))
        : undefined}
    </Entry>
  );
}

/** One thing that changed there, against what stands here and what the Lead made of it. */
function Difference({ line, source, factory }: { line: BriefLine; source: Source; factory: FactorySnapshot }) {
  const tx = useTx();
  const text = withNames(worded(line.text));
  const card = factory.cards.find((c) => c.id === line.task);
  const task = card && nameOf(card);
  // Only an answer that came after the change can be an answer to it.
  const decided = card
    ? factory.plan.changes
        .filter((c) => c.task === card.id && !c.undone && c.atMs >= (line.atMs ?? Infinity))
        .sort((a, b) => a.atMs - b.atMs)[0]
    : undefined;
  const said: Message[] = decided ? factory.leadTalk.filter((m) => m.change === decided.id) : [];
  const record = [
    { at: line.atMs, who: "Factory", text: tx`It changed on ${source.title}.` },
    ...said.map((m) => ({ at: m.atMs, who: m.author, text: withNames(worded(m.text)) })),
    ...(decided ? [{ at: decided.atMs, who: "Lead", text: withNames(worded(decided.what)) }] : []),
  ];
  const rows: [string, ReactNode][] = [];
  if (card?.external?.state) rows.push([tx`On ${source.title}`, `${card.external.label}: ${card.external.state}`]);
  if (card)
    rows.push([
      "Here",
      <>
        {taskTitle(card)} <TaskStatus state={card.state} />
      </>,
    ]);
  if (decided) {
    rows.push(["The Lead", withNames(wordedAll(`${decided.what}.`, decided.why))]);
    rows.push(["Allowed by", tx("Your delegation. You can undo it in the Plan tab.")]);
  }
  return (
    <article className={styles.box} aria-label={text}>
      <b>{text}</b>
      {rows.length > 0 && <Facts rows={rows} />}
      {(decided || !card) && (
        <ol className={styles.record} aria-label={tx("Record")}>
          {record.map((r) => (
            <li key={`${r.at}:${r.who}:${r.text}`}>
              <time>{r.at === null ? "" : clock(r.at)}</time>
              <span>{r.text}</span>
            </li>
          ))}
        </ol>
      )}
      {card && (
        <div className={styles.answers}>
          <Button size="small" onClick={() => void executeAction("factory.task.open", { task: card.id })}>
            {tx`Open ${task}`}
          </Button>
          {card.state === "planned" && (
            <Button
              size="small"
              variant="ghost"
              onClick={(e) =>
                void keepFocus(e.currentTarget, () =>
                  act({ type: "setAside", task: card.id, reason: tx`Dropped after a change on ${source.title}` }),
                )
              }
            >
              {tx`Drop ${task} Instead`}
            </Button>
          )}
          <span className={styles.grow} />
          <span className={styles.muted}>
            {decided ? tx("Nothing is needed from you.") : tx("The Lead has not decided anything about it.")}
          </span>
        </div>
      )}
    </article>
  );
}

export function SourcesView({ factory, page = false }: { factory: FactorySnapshot; page?: boolean }) {
  // Drawn again when the language changes.
  useTx();
  /** What is being read because of a click: one source by its id, or `ALL`. */
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brought, setBrought] = useState<Readonly<Record<string, number>>>({});
  const { opened, toggle } = useOpened<string>();
  const busy = asked !== null;
  const missing = TRACKERS.filter(
    (t) =>
      !factory.sources.some(
        (s) => s.id === t.id && ((s.state !== "notSignedIn" && s.state !== "skipped") || isLeftOut(s)),
      ),
  );
  const read = async (source: string | null) => {
    const before = new Map(factory.sources.map((s) => [s.id, s]));
    setAsked(source ?? ALL);
    try {
      await factoryClient().refreshSources(source);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      await refreshFactory();
      const now = useFactory.getState().factory?.sources ?? [];
      const counts = now
        .filter((s) => s.lastMs !== null && s.lastMs !== before.get(s.id)?.lastMs)
        .map((s) => [s.id, broughtBy(before.get(s.id), s)] as const);
      setBrought((b) => ({ ...b, ...Object.fromEntries(counts) }));
      setAsked(null);
    }
  };
  const leaveOut = async (source: string, out: boolean) => {
    // Bringing it back reads it.
    setAsked(out ? LEAVING : source);
    try {
      await executeActionOrThrow(out ? LEAVE_OUT : BRING_BACK, { source });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await refreshFactory();
    } finally {
      setAsked(null);
    }
  };
  return (
    <div className={own.records} data-records="">
      <RecordHead page={page} title={t("factory.sources")} fact="Where the factory reads what the team should know">
        {missing.length > 0 && (
          <Select
            variant="chip"
            aria-label="Add a source"
            placeholder="Add Source…"
            value={null}
            options={missing.map((t) => ({ value: t.page, label: t.title, verbatim: true }))}
            onChange={(settings) => void executeAction("file.settings", settings)}
          />
        )}
        {factory.sources.some(canReadAgain) && (
          <Button
            size="small"
            icon="refresh"
            aria-disabled={busy || undefined}
            onClick={(e) => !busy && void keepFocus(e.currentTarget, () => read(null))}
          >
            Read All Now
          </Button>
        )}
      </RecordHead>
      {error !== null && <Problem>{error}</Problem>}
      {factory.sources.length === 0 ? (
        <EmptyState title="This factory reads no history or tracker." />
      ) : (
        <GridTable
          label={t("factory.sources")}
          className={own.sources}
          names={["source", "reads", "brought", "read", "leave", "again", "open"]}
          columns="150px minmax(0, 1fr) 100px 80px 24px 24px 20px"
          head={[
            "Source",
            "What it reads",
            "Brought",
            <span key="read" data-end="">
              {t("factory.source.read")}
            </span>,
            "",
            "",
            "",
          ]}
        >
          {factory.sources.map((s) => (
            <Row
              key={s.id}
              source={s}
              factory={factory}
              brought={brought[s.id]}
              asked={asked === s.id || (asked === ALL && canReadAgain(s))}
              busy={busy}
              open={opened.has(s.id)}
              onToggle={() => toggle(s.id)}
              onRead={() => read(s.id)}
              onLeaveOut={(out) => leaveOut(s.id, out)}
            />
          ))}
        </GridTable>
      )}
      <p className={own.foot}>
        <T>
          Read again about every 15 minutes while the project is open. The factory never writes to them unless you allow
          it for a task.
        </T>
      </p>
    </div>
  );
}

export const registerSources = () =>
  registerSection("sources", {
    render: () => <OfFactory>{(factory) => <SourcesView factory={factory} page />}</OfFactory>,
  });

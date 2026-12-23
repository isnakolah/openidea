/** The trackers and histories the factory reads: when each was read last, and what changed there. */
import { useState } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { BriefLine, FactorySnapshot, Message, Source, SourceState } from "@/platform/ipc";
import { Button, Icon, IconButton, Select, Spinner, T } from "@/ui";
import { factoryClient } from "../client";
import { clock, when } from "../shared/format";
import { wordedAll } from "../shared/hostWords";
import { stateWord } from "../shared/ui";
import { act, refreshFactory, useFactory } from "../store";
import { Facts, Problem, Section } from "./parts";
import styles from "./manage.module.css";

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
  sessions: "toolwindow-agents",
  github: "toolwindow-pull-requests",
  jira: "list",
};

const WORDS: Record<SourceState, string> = {
  waiting: "Waiting",
  reading: "Reading",
  get done() {
    return t("factory.source.read");
  },
  skipped: "Skipped",
  notSignedIn: "Not signed in",
  failed: "Could not be read",
};

/** Read once, while the factory was set up. */
const ONCE = ["worktrees", "checks", "sessions", "agent"];

/** What a reading brought, by the lists before and after it: the host does not say. */
export function broughtBy(before: Source | undefined, after: Source): number {
  const known = new Set(before?.changes.map((c) => `${c.atMs}:${c.text}`));
  return after.changes.filter((c) => !known.has(`${c.atMs}:${c.text}`)).length;
}

interface RowProps {
  source: Source;
  /** Changes the reading asked for here brought; `undefined` while none was asked for. */
  brought: number | undefined;
  busy: boolean;
  onRefresh: () => void;
}

function Row({ source, brought, busy, onRefresh }: RowProps) {
  const tx = useTx();
  const page = SIGN_IN[source.id];
  const read = source.state === "done" && source.lastMs !== null;
  return (
    <li>
      <Icon name={ICONS[source.id] ?? "list"} size={16} />
      <span className={styles.stack}>
        <b>{source.title}</b>
        <span className={styles.muted}>{source.detail}</span>
      </span>
      {source.state === "reading" && <Spinner size={12} />}
      <span className={styles.readAt}>
        <span className={source.state === "failed" ? styles.error : styles.muted}>
          {read
            ? tx`Read ${when(source.lastMs!)}`
            : source.state === "reading"
              ? t("factory.reading")
              : tx(WORDS[source.state])}
        </span>
        {read && brought !== undefined && (
          <span className={styles.muted}>
            {brought === 0
              ? tx("Up to date")
              : brought === 1
                ? tx("Caught up on 1 change")
                : tx`Caught up on ${brought} changes`}
          </span>
        )}
      </span>
      {page && (source.state === "notSignedIn" || source.state === "failed") && (
        <Button size="small" onClick={() => void executeAction("file.settings", page)}>
          Sign In…
        </Button>
      )}
      {!ONCE.includes(source.id) && source.state !== "notSignedIn" && (
        <IconButton
          icon="refresh"
          size="small"
          title={tx`Refresh ${source.title}`}
          disabled={busy || source.state === "reading"}
          onClick={onRefresh}
        />
      )}
    </li>
  );
}

/** One thing that changed there, against what stands here and what the Lead made of it. */
export function Difference({ line, source, factory }: { line: BriefLine; source: Source; factory: FactorySnapshot }) {
  const tx = useTx();
  const card = factory.cards.find((c) => c.id === line.task);
  // Only an answer that came after the change can be an answer to it.
  const decided = card
    ? factory.plan.changes
        .filter((c) => c.task === card.id && !c.undone && c.atMs >= (line.atMs ?? Infinity))
        .sort((a, b) => a.atMs - b.atMs)[0]
    : undefined;
  const said: Message[] = decided ? factory.leadTalk.filter((m) => m.change === decided.id) : [];
  const record = [
    { at: line.atMs, who: "Factory", text: tx`It changed on ${source.title}.` },
    ...said.map((m) => ({ at: m.atMs, who: m.author, text: m.text })),
    ...(decided ? [{ at: decided.atMs, who: "Lead", text: decided.what }] : []),
  ];
  const rows: [string, string][] = [];
  if (card?.external?.state) rows.push([tx`On ${source.title}`, `${card.external.label}: ${card.external.state}`]);
  if (card) rows.push(["Here", `#${card.id} ${card.title}: ${tx(stateWord(card.state))}`]);
  if (decided) {
    rows.push(["The Lead", wordedAll(`${decided.what}.`, decided.why)]);
    rows.push(["Allowed by", tx("Your delegation. You can undo it in the Plan tab.")]);
  }
  return (
    <article className={styles.box} aria-label={line.text}>
      <b>{line.text}</b>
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
            {tx`Open #${card.id}`}
          </Button>
          {card.state === "planned" && (
            <Button
              size="small"
              variant="ghost"
              onClick={() =>
                void act({ type: "setAside", task: card.id, reason: tx`Dropped after a change on ${source.title}` })
              }
            >
              {tx`Drop #${card.id} Instead`}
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

export function SourcesView({ factory }: { factory: FactorySnapshot }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brought, setBrought] = useState<Readonly<Record<string, number>>>({});
  const changes = factory.sources.flatMap((source) => source.changes.map((line) => ({ line, source })));
  const missing = TRACKERS.filter(
    (t) => !factory.sources.some((s) => s.id === t.id && s.state !== "notSignedIn" && s.state !== "skipped"),
  );
  const refresh = async (source: string | null) => {
    const before = factory.sources;
    setBusy(true);
    try {
      await factoryClient().refreshSources(source);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      await refreshFactory();
      const now = useFactory.getState().factory?.sources ?? [];
      const read = now.filter((s) => s.lastMs !== null && s.lastMs !== before.find((b) => b.id === s.id)?.lastMs);
      const counts = read.map(
        (s) =>
          [
            s.id,
            broughtBy(
              before.find((b) => b.id === s.id),
              s,
            ),
          ] as const,
      );
      setBrought((b) => ({ ...b, ...Object.fromEntries(counts) }));
      setBusy(false);
    }
  };
  return (
    <div className={styles.stackWide}>
      <Section
        title="Where the factory reads"
        action={
          <>
            {busy && <Spinner size={14} />}
            {missing.length > 0 && (
              <Select
                variant="chip"
                aria-label="Add a source"
                placeholder="Add Source…"
                value={null}
                options={missing.map((t) => ({ value: t.page, label: t.title, verbatim: true }))}
                onChange={(page) => void executeAction("file.settings", page)}
              />
            )}
            <Button size="small" icon="refresh" disabled={busy} onClick={() => void refresh(null)}>
              Refresh Now
            </Button>
          </>
        }
      >
        {factory.sources.length === 0 ? (
          <p className={styles.muted}>
            <T>This factory reads no history or tracker.</T>
          </p>
        ) : (
          <ul className={styles.rows}>
            {factory.sources.map((s) => (
              <Row key={s.id} source={s} brought={brought[s.id]} busy={busy} onRefresh={() => void refresh(s.id)} />
            ))}
          </ul>
        )}
        {error && <Problem>{error}</Problem>}
        <p className={styles.muted}>
          <T>
            Read again about every 15 minutes while the project is open. The factory never writes to them unless you
            allow it for a task.
          </T>
        </p>
      </Section>
      <Section title="Changed there">
        {changes.length === 0 ? (
          <p className={styles.muted}>
            <T>Nothing that touches the plan.</T>
          </p>
        ) : (
          changes.map(({ line, source }, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- a source can report the same change twice
            <Difference key={i} line={line} source={source} factory={factory} />
          ))
        )}
      </Section>
    </div>
  );
}

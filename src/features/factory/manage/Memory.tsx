/** Search over everything the factory remembers, with each hit shown where it happened. */
import { useEffect, useRef, type KeyboardEvent } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { hasPrimaryModifier } from "@/platform/keymap";
import { tx, useTx } from "@/platform/i18n";
import type { FactorySnapshot, MemoryHit, MemoryKind, Message, TaskDetail } from "@/platform/ipc";
import { Button, Dialog, EmptyState, Icon, Kbd, SearchField, Select, Spinner, T } from "@/ui";
import { when } from "../shared/format";
import { worded, wordedAs } from "../shared/hostWords";
import { MessageView } from "../shared/Message";
import { nameOf, taskName, taskTitle, titleBeside, withNames, withoutName } from "../shared/names";
import { TaskStatus } from "../shared/TaskStatus";
import { Tag, voiceOf } from "../shared/ui";
import { loadTask, recreateWorkspace, useFactory } from "../store";
import { marked, openHit, search, startSearch, useSearch, wordsOf, type Period } from "./search";
import { showPopup, useManage } from "./state";
import styles from "./manage.module.css";

const KINDS: Record<MemoryKind, { word: string; icon: string }> = {
  message: { word: "Message", icon: "toolwindow-comments" },
  transcript: { word: "Transcript", icon: "list" },
  diff: { word: "Diff", icon: "diff" },
  run: { word: "Test run", icon: "check" },
  version: { word: "Version", icon: "commit" },
  decision: { word: "Decision", icon: "help" },
  design: { word: "Design", icon: "layout" },
};

function Marked({ text, words }: { text: string; words: readonly string[] }) {
  // oxlint-disable-next-line react/no-array-index-key -- parts of one text repeat
  return marked(text, words).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

function Hit({
  hit,
  on,
  words,
  onShow,
}: {
  hit: MemoryHit;
  on: boolean;
  words: readonly string[];
  onShow: () => void;
}) {
  const tx = useTx();
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (on) row.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  const where = [
    hit.who ? tx(voiceOf(hit.who)) : tx(KINDS[hit.kind].word),
    ...(hit.task === null
      ? []
      : [`${taskName(hit.task)} ${withoutName(taskName(hit.task), hit.taskTitle ?? "")}`.trim()]),
    when(hit.atMs),
  ].join(" · ");
  return (
    <button
      ref={row}
      type="button"
      role="option"
      aria-selected={on}
      tabIndex={-1}
      className={styles.hit}
      onClick={onShow}
      onDoubleClick={() => void openHit(hit)}
    >
      <Icon name={KINDS[hit.kind].icon} size={16} />
      <span>
        <span>
          <Marked text={hit.text} words={words} />
        </span>
        <span className={styles.where}>{where}</span>
        {(hit.why.length > 0 || hit.partial) && (
          <span className={styles.why}>
            {hit.partial && <Tag tone="warning">Partial history</Tag>}
            {hit.why.map((why) => withNames(wordedAs("found", why))).join(" · ")}
          </span>
        )}
      </span>
    </button>
  );
}

const AROUND = 2;

function Preview({ hit, words }: { hit: MemoryHit; words: readonly string[] }) {
  const tx = useTx();
  const detail = useFactory((s) => (hit.task === null ? undefined : s.details.get(hit.task)));
  const talk = useFactory((s) => s.factory?.leadTalk);
  const team = useFactory((s) => s.factory?.members);
  useEffect(() => {
    // Without the task the hit's own words are still shown.
    if (hit.task !== null && !useFactory.getState().details.has(hit.task)) void loadTask(hit.task).catch(() => {});
  }, [hit.task]);
  const messages = (hit.task === null ? talk : detail?.messages) ?? [];
  const at = hit.message === null ? -1 : messages.findIndex((m) => m.id === hit.message);
  const around = at < 0 ? [] : messages.slice(Math.max(0, at - AROUND), at + AROUND + 1);
  const card = detail?.card;
  const exchange = detail ? exchangeOf(detail, messages[at]) : [];
  return (
    <div className={styles.preview} aria-label={tx("The place it was found")} role="region">
      {card && (
        <header>
          <span className={styles.muted}>{nameOf(card)}</span>
          <b>{titleBeside(card)}</b>
          <TaskStatus state={card.state} />
          <span className={styles.grow} />
          {card.version !== null && <span className={styles.muted}>{tx`Version ${card.version}`}</span>}
        </header>
      )}
      <div>
        {around.length > 0 ? (
          around.map((m) => (
            <div key={m.id} className={m.id === hit.message ? styles.found : undefined}>
              <MessageView message={m} members={detail?.people.length ? detail.people : (team ?? [])} />
            </div>
          ))
        ) : (
          <div className={styles.found}>
            <span className={styles.muted}>
              {tx(KINDS[hit.kind].word)} · {when(hit.atMs)}
            </span>
            <p>
              <Marked text={hit.text} words={words} />
            </p>
            {hit.partial && (
              <span className={styles.muted}>
                <T>Rebuilt from the project's history. No transcript exists.</T>
              </span>
            )}
          </div>
        )}
        {exchange.length > 0 && (
          <section>
            <p className={styles.muted}>{tx("From this exchange")}</p>
            <div className={styles.exchange}>
              {exchange.map((x) => (
                <button
                  key={x.title}
                  type="button"
                  onClick={() => {
                    showPopup(null);
                    void executeAction(...x.open);
                  }}
                >
                  <Icon name={x.icon} size={14} />
                  <span>
                    {x.title}
                    <small>{x.detail}</small>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/** What was made or done at that point: the session, the candidate, its checks, the version, linked tasks. */
export function exchangeOf(detail: TaskDetail, message: Message | undefined): Exchange[] {
  const { card, candidates, checks, landing, links } = detail;
  const out: Exchange[] = [];
  const letter = message?.candidate ?? null;
  const at = candidates.findIndex((c) => c.letter === letter);
  const candidate = candidates[at];
  if (message?.trail)
    out.push({
      icon: "list",
      title: tx("Transcript"),
      detail: `${tx(voiceOf(message.author))} · ${message.trail.summary}`,
      open: ["agents.openTaskInEditor", message.trail.session],
    });
  if (candidate) {
    const before = candidates[at - 1]?.letter;
    out.push({
      icon: "diff",
      title: before ? tx`Diff ${before} to ${candidate.letter}` : tx`Changes of candidate ${candidate.letter}`,
      detail: tx`${candidate.files} files, +${candidate.added} −${candidate.removed}`,
      open: ["factory.task.changes", { task: card.id, letter: candidate.letter, against: before }],
    });
    const run = checks.filter((c) => c.candidate === candidate.letter && c.state !== "notRun");
    if (run.length > 0)
      out.push({
        icon: "check",
        title: tx`Run on ${candidate.letter}`,
        detail: tx`${run.filter((c) => c.state === "passed").length} of ${run.length} passed`,
        open: ["factory.task.history", { task: card.id }],
      });
  }
  if (landing)
    out.push({
      icon: "commit",
      title: tx`Version ${landing.version}`,
      detail: tx`${landing.branch} at ${landing.commit.slice(0, 7)}`,
      open: ["factory.manage.versions", { task: card.id }],
    });
  const linked = new Map<number, string>();
  for (const id of message?.links ?? []) if (id !== card.id) linked.set(id, "");
  for (const l of links)
    if (l.task !== null && !l.removed && (!message || l.message === message.id)) linked.set(l.task, l.title);
  for (const [id, title] of linked)
    out.push({
      icon: "link",
      title: taskName(id),
      detail: title || tx("Linked task"),
      open: ["factory.task.open", { task: id }],
    });
  return out;
}

interface Exchange {
  icon: string;
  title: string;
  detail: string;
  open: [action: string, arg: unknown];
}

const PERIODS: { value: Period; label: string }[] = [
  { value: "any", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "Last 30 days" },
];

const chosen = (value: string) => (value ? Number(value) : null);

export function MemoryPopup({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const s = useSearch();
  useEffect(() => startSearch(useManage.getState().query), []);
  const words = wordsOf(s.text);
  const hit = s.hits?.[s.shown];
  const workspace = useFactory((f) => (hit?.task == null ? undefined : f.details.get(hit.task)?.workspace));
  const gone = workspace?.state === "reclaimed";
  const recreate = () => {
    if (hit?.task != null && gone)
      void recreateWorkspace(hit.task).then(
        (done) => (done ? openHit(hit) : undefined),
        () => undefined,
      );
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!s.hits?.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = s.shown + (e.key === "ArrowDown" ? 1 : -1);
      useSearch.setState({ shown: Math.max(0, Math.min(s.hits.length - 1, next)) });
    } else if (e.key === "Enter" && hit) {
      e.preventDefault();
      if (hasPrimaryModifier(e)) recreate();
      else void openHit(hit);
    }
  };
  const tasks = [...factory.cards, ...factory.setAside].sort((a, b) => b.id - a.id);
  return (
    <Dialog
      open
      popup
      position="top"
      width={1080}
      aria-label={tx("Search the history")}
      onClose={() => showPopup(null)}
    >
      <div className={styles.filters}>
        <div onKeyDown={onKeyDown}>
          <SearchField
            autoFocus
            value={s.text}
            onChange={(text) => void search({ text })}
            placeholder={tx("Search messages, runs, decisions and versions")}
            aria-label={tx("Search the history")}
          />
        </div>
        <Select
          variant="chip"
          aria-label="Task"
          searchable
          value={s.task === null ? "" : String(s.task)}
          options={[
            { value: "", label: "Any task" },
            ...tasks.map((c) => ({ value: String(c.id), label: taskTitle(c), verbatim: true })),
          ]}
          onChange={(v) => void search({ task: chosen(v) })}
        />
        <Select
          variant="chip"
          aria-label="Person"
          value={s.person ?? ""}
          options={[
            { value: "", label: "Anyone" },
            { value: "You", label: "You" },
            ...factory.members.filter((m) => m.role === "lead").map((m) => ({ value: m.name, label: "Lead" })),
          ]}
          onChange={(v) => void search({ person: v || null })}
        />
        <Select
          variant="chip"
          aria-label="Time"
          value={s.period}
          options={PERIODS}
          onChange={(period) => void search({ period })}
        />
        <Select
          variant="chip"
          aria-label="Version"
          value={s.version === null ? "" : String(s.version)}
          options={[
            { value: "", label: "Any version" },
            ...factory.versions.map((v) => ({
              value: String(v.number),
              label: tx`Version ${v.number}`,
              detail: v.title,
            })),
          ]}
          onChange={(v) => void search({ version: chosen(v) })}
        />
      </div>
      <div className={clsx(styles.memoryBody, styles.memory)}>
        <div className={styles.hits} role="listbox" aria-label={tx("Results")} tabIndex={0} onKeyDown={onKeyDown}>
          {s.error ? (
            <EmptyState title="The history could not be searched">{worded(s.error)}</EmptyState>
          ) : s.hits === null ? (
            <EmptyState title={s.busy ? "Searching…" : "Search everything the factory remembers"}>
              {s.busy ? (
                <Spinner size={14} />
              ) : (
                <T>Conversations, transcripts, test runs, decisions, versions and designs.</T>
              )}
            </EmptyState>
          ) : s.hits.length === 0 ? (
            <EmptyState title="Nothing found">
              <T>Try one word less, or another filter.</T>
            </EmptyState>
          ) : (
            <>
              <span className={styles.count} role="status">
                {s.hits.length === 1 ? tx("1 result") : tx`${s.hits.length} results, best match first`}
              </span>
              {s.hits.map((h, i) => (
                <Hit
                  key={h.id}
                  hit={h}
                  words={words}
                  on={i === s.shown}
                  onShow={() => useSearch.setState({ shown: i })}
                />
              ))}
            </>
          )}
        </div>
        {hit && <Preview key={hit.id} hit={hit} words={words} />}
      </div>
      {hit && (
        <div className={clsx(styles.answers, styles.memoryFoot)}>
          <span className={clsx(styles.muted, styles.grow)}>
            {gone && <T>Its worktree was cleaned up. Everything above was kept.</T>}
          </span>
          {gone && (
            <Button onClick={recreate}>
              <T>Recreate the Workspace</T> <Kbd binding="Meta+Enter" />
            </Button>
          )}
          <Button variant="primary" onClick={() => void openHit(hit)}>
            {hit.task === null ? <T>Open</T> : <T>Open the Task</T>} <Kbd binding="Enter" />
          </Button>
        </div>
      )}
    </Dialog>
  );
}

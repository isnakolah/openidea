/**
 * Health: what keeps going wrong, the one change that would end each of it, what the factory put
 * right by itself, and what earlier changes did. Everything is counted from the record.
 */
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type {
  FactoryAction,
  FactorySnapshot,
  Health,
  HealthEvidence,
  HealthRepair,
  HealthRule,
  HealthSuggestion,
  SuggestionAnswer,
} from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, EmptyState, Icon, IconButton, Menu, Spinner, tooltipAttrs } from "@/ui";
import { maybeEditorService, notifications } from "@/workbench/contributions";
import { NO_FILTER } from "../board/model";
import { setView } from "../board/view";
import { openWorkView } from "../board/workViews";
import { factoryClient } from "../client";
import { useNow, when } from "../shared/format";
import { LinkedText, TaskRef } from "../shared/ui";
import { act, useFactory } from "../store";
import {
  compared,
  dayStart,
  edgesOf,
  measured,
  RANGE_NAMES,
  RANGES,
  rangeText,
  readOnly,
  tilesOf,
  useHealthRange,
  waited,
  weekday,
  type HealthTone,
  type Range,
} from "./healthNumbers";
import {
  AGREED,
  causeOf,
  changeOf,
  decidedBy,
  frequency,
  LOOKS,
  metricOf,
  noteOf,
  proposalOf,
  removedOf,
  repairWords,
  repeated,
  ruleTitle,
  titleOf,
  YES,
} from "./healthWords";
import { change } from "./state";
import styles from "./Health.module.css";

type Answer = (suggestion: HealthSuggestion, answer: SuggestionAnswer) => void;

/** Rows a list shows before "Show All". */
const SHOWN = 6;
/** Waiting this long is drawn in the full colour. */
const LONG_WAIT = 30 * 60_000;

function Head({
  icon,
  tone,
  title,
  count,
  tip,
  tasks,
}: {
  icon: string;
  tone: HealthTone | "muted";
  title: string;
  count: string;
  tip?: string;
  tasks: readonly number[];
}) {
  return (
    <div className={styles.head} data-tone={tone}>
      <span className={styles.badge} aria-hidden="true">
        <Icon name={icon} size={14} />
      </span>
      <strong>
        <LinkedText names>{title}</LinkedText>
      </strong>
      <span className={styles.pill} {...tooltipAttrs(tip, undefined, true)}>
        {count}
      </span>
      {tasks.length > 0 && (
        <span className={styles.chips}>
          {tasks.map((id) => (
            <TaskRef key={id} id={id} />
          ))}
        </span>
      )}
    </div>
  );
}

function Block({
  id,
  title,
  count,
  note,
  children,
}: {
  id: string;
  title: string;
  count: number;
  note?: string;
  children: ReactNode;
}) {
  const tx = useTx();
  return (
    <section className={styles.block} aria-label={tx(title)}>
      <header>
        <h2 id={id} tabIndex={-1}>
          {tx(title)}
        </h2>
        <span>{count}</span>
        {note && <span>{tx(note)}</span>}
      </header>
      {children}
    </section>
  );
}

function Rows<Row extends { id: string }>({ rows, row }: { rows: readonly Row[]; row: (r: Row) => ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <>
      <ul className={styles.rows}>
        {shown.map((r) => (
          <li key={r.id}>{row(r)}</li>
        ))}
      </ul>
      {rows.length > SHOWN && (
        <Button size="small" variant="ghost" className={styles.all} onClick={() => setAll(!all)}>
          {all ? "Show Less" : "Show All"}
        </Button>
      )}
    </>
  );
}

const evidenceKey = (e: HealthEvidence) => `${e.atMs}:${e.task}:${e.text}`;

/** What the record shows, as it is written there, and under it the exact change a yes makes. */
function Evidence({ suggestion: s }: { suggestion: HealthSuggestion }) {
  const tx = useTx();
  const longest = Math.max(...s.evidence.map((e) => e.ms ?? 0), 1);
  const { say } = waited(longest);
  const [line, place] = changeOf(s);
  return (
    <div className={styles.evidence} role="group" aria-label={tx("From the record")}>
      <header>
        <span>{tx("From the record")}</span>
        <span>{noteOf(s)}</span>
      </header>
      <ul>
        {s.evidence.map((e) =>
          e.ms === null ? (
            <li key={evidenceKey(e)} className={e.failed ? styles.failed : styles.passed}>
              <Icon name={e.failed ? "error" : "check"} size={12} />
              <span {...tooltipAttrs(`${when(e.atMs)}: ${e.text}`, undefined, true)}>{e.text}</span>
              {e.task !== null && <span>#{e.task}</span>}
            </li>
          ) : (
            <li key={evidenceKey(e)} className={styles.wait} data-long={e.ms > LONG_WAIT || undefined}>
              <span>{weekday(e.atMs)}</span>
              <i aria-hidden="true">
                <i style={{ width: `${Math.round((e.ms / longest) * 100)}%` }} />
              </i>
              <span>{say(e.ms)}</span>
            </li>
          ),
        )}
      </ul>
      <p {...tooltipAttrs(tx`What saying yes changes: ${line}`, undefined, true)}>
        <span aria-hidden="true">+</span>
        <ins>{line}</ins>
        <span>{place}</span>
      </p>
    </div>
  );
}

/** The board with only these cards on it. */
async function showTasks(tasks: readonly number[]) {
  const project = useFactory.getState().factory?.projectId;
  if (project) setView(project, { filter: { ...NO_FILTER, tasks }, searching: false });
  await openWorkView("board");
}

function Suggestion({
  suggestion: s,
  fixed,
  onAnswer,
}: {
  suggestion: HealthSuggestion;
  fixed: boolean;
  onAnswer: Answer;
}) {
  const tx = useTx();
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const title = titleOf(s.about);
  return (
    <article className={styles.suggestion} aria-label={title}>
      <div className={styles.told}>
        <Head {...LOOKS[s.about.type]} title={title} count={frequency(s)} tasks={s.tasks} />
        <p>
          <LinkedText names>{causeOf(s)}</LinkedText>
        </p>
        <p className={styles.proposal}>
          <LinkedText names>{proposalOf(s.about)}</LinkedText>
        </p>
        <div className={styles.answers}>
          {!fixed && (
            <>
              <Button size="small" variant="primary" onClick={() => onAnswer(s, "accept")}>
                {YES[s.fix]}
              </Button>
              <Button size="small" onClick={() => onAnswer(s, "putOff")}>
                {s.fix === "access" ? "Keep Asking" : "Not Now"}
              </Button>
            </>
          )}
          <Button size="small" variant="ghost" onClick={() => void showTasks(s.tasks)}>
            Show the Tasks
          </Button>
          {!fixed && (
            <>
              <IconButton
                ref={moreButton}
                icon="more"
                title="More Answers"
                size="small"
                aria-haspopup="menu"
                aria-expanded={more}
                onClick={() => setMore(!more)}
              />
              <Menu
                open={more}
                onClose={() => setMore(false)}
                anchor={moreButton}
                aria-label={tx("More Answers")}
                items={[
                  {
                    label: "Don't Suggest It",
                    hint: "Not again for a month",
                    run: () => onAnswer(s, "refuse"),
                  },
                ]}
              />
            </>
          )}
        </div>
      </div>
      <Evidence suggestion={s} />
    </article>
  );
}

function Repair({ repair: r, onStop }: { repair: HealthRepair; onStop: ((lesson: string) => void) | null }) {
  const { lesson } = r;
  const { title, text, tech, note } = repairWords(r);
  const last = r.atMs.at(-1);
  return (
    <article className={styles.row} aria-label={title}>
      <div className={styles.told}>
        <Head
          icon="check"
          tone="ok"
          title={title}
          count={repeated(r.atMs)}
          tip={last === undefined ? undefined : when(last)}
          tasks={r.tasks}
        />
        {text && (
          <p>
            <LinkedText names>{text}</LinkedText>
          </p>
        )}
        <p className={styles.tech}>
          {tech && <code>{tech}</code>}
          <span>{note}</span>
        </p>
      </div>
      {onStop && lesson !== null && (
        <Button size="small" variant="ghost" onClick={() => onStop(lesson.id)}>
          Stop Doing That
        </Button>
      )}
    </article>
  );
}

function Rule({ rule: r, onRemove }: { rule: HealthRule; onRemove: ((rule: HealthRule) => void) | null }) {
  const tx = useTx();
  const [before, since] = compared(r.before, r.since);
  const title = ruleTitle(r);
  return (
    <article className={clsx(styles.row, styles.rule)} aria-label={title}>
      <div className={styles.told}>
        <Head icon="shield-check" tone="ok" title={title} count={decidedBy(r)} tasks={r.tasks} />
        <p className={styles.metric}>{metricOf(r)}</p>
      </div>
      <dl className={styles.compare}>
        <dt>{tx("Before")}</dt>
        <dd aria-hidden="true">
          <i style={{ width: `${before}%` }} />
        </dd>
        <dd>{measured(r.before)}</dd>
        <dt>{t("factory.health.since")}</dt>
        <dd aria-hidden="true" className={styles.since}>
          <i style={{ width: `${since}%` }} />
        </dd>
        <dd>{measured(r.since)}</dd>
      </dl>
      {onRemove && (
        <Button size="small" variant="ghost" onClick={() => onRemove(r)}>
          Remove
        </Button>
      )}
    </article>
  );
}

function PutOff({ suggestion: s, onBack }: { suggestion: HealthSuggestion; onBack: (() => void) | null }) {
  const title = titleOf(s.about);
  return (
    <article className={clsx(styles.row, styles.rule)} aria-label={title}>
      <div className={styles.told}>
        <Head icon={LOOKS[s.about.type].icon} tone="muted" title={title} count={frequency(s)} tasks={s.tasks} />
        <p>
          <LinkedText names>{proposalOf(s.about)}</LinkedText>
        </p>
      </div>
      {onBack && (
        <Button size="small" variant="ghost" onClick={onBack}>
          Bring Back
        </Button>
      )}
    </article>
  );
}

function Tiles({ health, edges }: { health: Health; edges: readonly number[] }) {
  return (
    <dl className={styles.tiles}>
      {tilesOf(health, edges).map((t) => (
        <div key={t.id} data-tone={t.tone} data-tile={t.id}>
          <dt>
            <Icon name={t.icon} size={12} />
            {t.name}
          </dt>
          <dd className={styles.value}>
            <b>{t.value}</b>
            <span aria-hidden="true">
              {t.bars.map((b) => (
                <i
                  key={b.key}
                  data-state={b.state}
                  style={{ height: b.height }}
                  {...tooltipAttrs(b.tip, undefined, true)}
                />
              ))}
            </span>
          </dd>
          <dd className={styles.note}>{t.note}</dd>
        </div>
      ))}
    </dl>
  );
}

function RangeMenu({ range, edges }: { range: Range; edges: readonly number[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.range}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {rangeText(range, edges)}
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        aria-label={tx("The time the numbers are for")}
        items={RANGES.map((r) => ({
          id: r,
          label: RANGE_NAMES[r],
          checked: r === range,
          run: () => useHealthRange.setState({ range: r }),
        }))}
      />
    </>
  );
}

function KeptIn({ health }: { health: Health }) {
  const tx = useTx();
  const root = useProject((s) => s.project?.root);
  const path = health.keptIn;
  const tip = tx("What holds in this project, for people to read. Agents are told what applies to their task.");
  return (
    <span className={styles.kept} {...tooltipAttrs(tip, undefined, true)}>
      {tx("Kept with the project, in")}
      {health.kept && root ? (
        <button type="button" onClick={() => void maybeEditorService()?.openFile(`${root}/${path}`, { focus: true })}>
          {path}
        </button>
      ) : (
        <code>{path}</code>
      )}
    </span>
  );
}

const SUGGESTIONS = "factory-health-suggestions";
const IN_EFFECT = "factory-health-in-effect";
const REPAIRED = "factory-health-repaired";
const PAGE = "factory-health";

/** Reads Health for `edges`, and again whenever the factory's record changes. */
function useHealth(edges: number[], revision: number) {
  const [read, setRead] = useState<{ health: Health; edges: number[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    factoryClient()
      .health(edges)
      .then(
        (health) => {
          if (gone) return;
          setRead({ health, edges });
          setError(null);
        },
        (e: unknown) => {
          if (!gone) setError(e instanceof Error ? e.message : String(e));
        },
      );
    return () => {
      gone = true;
    };
  }, [edges, revision]);
  return { read, error };
}

function HealthPage({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const range = useHealthRange((s) => s.range);
  const today = dayStart(useNow());
  const edges = useMemo(() => edgesOf(range, today), [range, today]);
  const { read, error } = useHealth(edges, factory.revision);
  const busy = useRef(false);
  /** The heading that takes the focus when the row that had it is gone. */
  const next = useRef<string | null>(null);

  useEffect(() => {
    const lost = document.activeElement === null || document.activeElement === document.body;
    const heading = next.current;
    next.current = null;
    // The last row takes its list with it.
    if (heading && lost) (document.getElementById(heading) ?? document.getElementById(PAGE))?.focus();
  }, [read]);

  /** One answer at a time: a second press while the first is on its way does nothing. */
  const once = useCallback(async (focus: string, run: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    next.current = focus;
    try {
      await run();
    } finally {
      busy.current = false;
    }
  }, []);

  const say = (key: string, title: string, undo: FactoryAction, body?: string) =>
    notifications().notify({
      level: "info",
      title,
      body,
      key: `factory-health-${key}`,
      system: false,
      actions: [{ label: "Undo", undo: true, run: () => void change(undo) }],
    });
  const answer: Answer = (s, given) =>
    void once(SUGGESTIONS, async () => {
      const receipt = await act({ type: "answerSuggestion", suggestion: s.id, answer: given });
      if (!receipt || given === "putOff" || given === "bringBack") return;
      if (given === "accept" && receipt.made) say(s.id, AGREED[s.fix], { type: "undoChange", change: receipt.made });
      else if (given === "refuse")
        say(s.id, "This is not suggested again for a month", {
          type: "answerSuggestion",
          suggestion: s.id,
          answer: "bringBack",
        });
    });
  const remove = (r: HealthRule) =>
    void once(IN_EFFECT, async () => {
      const done = await change(
        r.source === "change"
          ? { type: "undoChange", change: r.id }
          : r.source === "proposal"
            ? { type: "answerProposal", proposal: r.id, approve: false }
            : { type: "forgetLesson", lesson: r.id },
      );
      if (done) say(r.id, "Removed", { type: "putBack", rule: r.id }, removedOf(r));
    });
  const stop = (lesson: string) =>
    void once(REPAIRED, async () => {
      if (await change({ type: "forgetLesson", lesson }))
        say(lesson, "Stopped", { type: "putBack", rule: lesson }, tx("Nobody is told this any more."));
    });

  if (!read) return <EmptyState title={error ?? "Reading the record…"}>{!error && <Spinner size={14} />}</EmptyState>;
  const { health } = read;
  const { suggestions, repairs, rules, putOff } = health;
  const fixed = readOnly(factory);
  return (
    <div className={styles.scroll}>
      <div className={styles.page}>
        <header className={styles.top}>
          <h1 id={PAGE} tabIndex={-1}>
            {tx("Health")}
          </h1>
          <RangeMenu range={range} edges={edges} />
          <KeptIn health={health} />
        </header>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <Tiles health={health} edges={read.edges} />
        <Block
          id={SUGGESTIONS}
          title="The Lead suggests"
          count={suggestions.length}
          note={suggestions.length > 0 ? "Each one changes one thing, and can be taken back" : undefined}
        >
          {suggestions.length > 0 ? (
            <Rows rows={suggestions} row={(s) => <Suggestion suggestion={s} fixed={fixed} onAnswer={answer} />} />
          ) : (
            <p className={styles.none}>
              {tx(
                "Nothing to suggest right now. The Lead writes it here when something keeps happening, and says so in its window.",
              )}
            </p>
          )}
        </Block>
        {repairs.length > 0 && (
          <Block id={REPAIRED} title="Fixed by itself" count={repairs.length}>
            <Rows rows={repairs} row={(r) => <Repair repair={r} onStop={fixed ? null : stop} />} />
          </Block>
        )}
        {rules.length > 0 && (
          <Block id={IN_EFFECT} title="In effect, and what it changed" count={rules.length}>
            <Rows rows={rules} row={(r) => <Rule rule={r} onRemove={fixed ? null : remove} />} />
          </Block>
        )}
        {putOff.length > 0 && (
          <Block id="factory-health-put-off" title="Put off" count={putOff.length}>
            <Rows
              rows={putOff}
              row={(s) => <PutOff suggestion={s} onBack={fixed ? null : () => answer(s, "bringBack")} />}
            />
          </Block>
        )}
        <footer className={styles.more}>
          <Button size="small" variant="ghost" onClick={() => void executeAction("factory.manage.retro")}>
            Show the Retrospective
          </Button>
          <Button size="small" variant="ghost" onClick={() => void executeAction("factory.manage.memory")}>
            {tx("Search the Factory's History…")}
          </Button>
        </footer>
      </div>
    </div>
  );
}

/** The Health view of the Work tab. */
export function HealthView() {
  const factory = useFactory((s) => s.factory);
  return factory ? <HealthPage key={factory.projectId} factory={factory} /> : null;
}

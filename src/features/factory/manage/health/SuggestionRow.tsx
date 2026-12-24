/** The rows of Health: one line of what and one of the exact words, opened in place, and what the Lead suggests. */
import clsx from "clsx";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useTx } from "@/platform/i18n";
import type { HealthEvidence, HealthSuggestion, SuggestionAnswer } from "@/platform/ipc";
import { bindingsFor, normalizeBinding, registerKeyClaim, shortcutLabel, strokeOf } from "@/platform/keymap";
import { Button, Fold, Icon, IconButton, Menu, mo, type MenuItem } from "@/ui";
import { NO_FILTER } from "../../board/model";
import { setView } from "../../board/view";
import { openWorkView } from "../../board/workViews";
import { day, daysAgo, when } from "../../shared/format";
import { LinkedText, TaskRef } from "../../shared/ui";
import { useFactory } from "../../store";
import { waited, weekday, type HealthTone } from "../healthNumbers";
import { causeOf, changeOf, frequency, LOOKS, noteOf, titleOf, wordsOf, YES } from "../healthWords";
import { keyTip, useRowKeys } from "../rowKeys";
import { askAbout } from "./ask";
import { rowName, useHealthPage } from "./state";
import styles from "./row.module.css";

/** The action whose shortcut asks the Lead about the row that has the focus. */
const ASK = "factory.message";
const isAskStroke = (stroke: string) => bindingsFor(ASK).some((binding) => normalizeBinding(binding) === stroke);

/**
 * When a row goes and had the focus, the next one takes it; after the last one the heading of its list, and the
 * page's when the list went too.
 */
function handOn(row: HTMLElement): void {
  const { parentElement: list } = row;
  const section = row.closest("section");
  const next: (HTMLElement | null | undefined)[] = [];
  for (let at = row.nextElementSibling; at; at = at.nextElementSibling)
    if (!at.hasAttribute("data-muted")) next.push(at.querySelector<HTMLElement>("button[aria-expanded]"));
  next.push(section?.querySelector("h2"), section?.parentElement?.querySelector("h1"));
  queueMicrotask(() => {
    const { activeElement } = document;
    if (!list || row.isConnected || (activeElement && activeElement !== document.body)) return;
    next.find((el) => el?.isConnected)?.focus();
  });
}

interface FoldRowProps {
  id: string;
  icon: ReactNode;
  tone: HealthTone | "muted";
  title: ReactNode;
  meta?: ReactNode;
  line: ReactNode;
  action?: ReactNode;
  menu?: () => MenuItem[];
  onAsk?: () => void;
  muted?: boolean;
  children: ReactNode;
  /** What it is called in labels, where the title is more than a text. */
  name?: string;
  /** The line and the action stay when it is open. */
  stays?: boolean;
  /** The id it moves by, where it stands for another row. */
  moves?: string;
  /** The id of the row it becomes when it leaves. */
  becomes?: string | null;
}

export function FoldRow({
  id,
  icon,
  tone,
  title,
  meta,
  line,
  action,
  menu,
  onAsk,
  muted,
  children,
  name = typeof title === "string" ? title : "",
  stays,
  moves = id,
  becomes,
}: FoldRowProps) {
  const tx = useTx();
  const open = useHealthPage((s) => s.open === id);
  const [choosing, setChoosing] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  /** A click does not give a button the focus everywhere. */
  const clicked = useRef(false);
  const body = `factory-health-row-${id}`;
  const folded = !open || stays;

  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const list = el.parentElement;
    return () => {
      if (el.contains(document.activeElement) || clicked.current) handOn(el);
      // It comes back folded. Another page keeps what was open.
      queueMicrotask(() => {
        if (!el.isConnected && list?.isConnected && useHealthPage.getState().open === id)
          useHealthPage.setState({ open: null });
      });
    };
  }, [id]);

  const asks = onAsk !== undefined;
  useEffect(() => {
    if (!asks) return;
    return registerKeyClaim(
      (e, stroke) => e.target instanceof Node && !!row.current?.contains(e.target) && isAskStroke(stroke),
    );
  }, [asks]);

  const onKeyDown = (e: KeyboardEvent) => {
    const stroke = strokeOf(e.nativeEvent);
    if (!onAsk || !stroke || !isAskStroke(stroke) || !row.current?.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopPropagation();
    onAsk();
  };
  const flip = () => useHealthPage.setState({ open: open ? null : id });
  const onHead = (e: MouseEvent) => {
    // What is clicked in its menu comes by here too.
    const at = e.target as Element;
    if (e.currentTarget.contains(at) && !at.closest("button, a")) flip();
  };

  return (
    <li
      ref={row}
      className={clsx(styles.row, muted && styles.muted)}
      data-row={id}
      data-tone={tone}
      data-muted={muted || undefined}
      onKeyDown={onKeyDown}
      onClickCapture={() => (clicked.current = true)}
      {...mo(rowName(moves), "row", { trace: true, size: true, to: becomes ? rowName(becomes) : undefined })}
    >
      {/* The button in it does the same for the keyboard. */}
      <div className={styles.head} data-open={open || undefined} data-stays={stays || undefined} onClick={onHead}>
        <span className={styles.badge} aria-hidden="true">
          {icon}
        </span>
        <div className={styles.text}>
          <div className={styles.top}>
            <button
              type="button"
              className={styles.fold}
              aria-expanded={open}
              aria-controls={open ? body : undefined}
              onClick={flip}
            >
              {title}
            </button>
            {meta}
          </div>
          {folded && <div className={styles.line}>{line}</div>}
        </div>
        {folded && action}
        {(onAsk || menu) && (
          <span className={styles.talk}>
            {onAsk && (
              <IconButton
                icon="toolwindow-comments"
                title="Ask the Lead About It"
                data-tooltip-focus=""
                shortcut={shortcutLabel(ASK)}
                aria-label={name ? tx`Ask the Lead About It: ${name}` : undefined}
                onClick={onAsk}
              />
            )}
            {menu && (
              <>
                <IconButton
                  ref={more}
                  icon="more"
                  title="More"
                  data-tooltip-focus=""
                  aria-label={name ? tx`More: ${name}` : undefined}
                  aria-haspopup="menu"
                  aria-expanded={choosing}
                  onClick={() => setChoosing(!choosing)}
                />
                <Menu
                  open={choosing}
                  onClose={() => setChoosing(false)}
                  anchor={more}
                  aria-label={name || tx("More")}
                  items={choosing ? menu() : []}
                />
              </>
            )}
          </span>
        )}
        <span className={styles.chevron} aria-hidden="true">
          <Icon name="chevron-right" size={12} />
        </span>
      </div>
      <Fold open={open} id={body}>
        {children}
      </Fold>
    </li>
  );
}

/** How often, and the tasks it comes from. */
export function RowMeta({ count, tip, tasks }: { count: string; tip?: string; tasks: readonly number[] }) {
  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the tooltip says when */}
      <span className={styles.count} tabIndex={tip ? 0 : undefined} {...(tip ? keyTip(tip) : {})}>
        {count}
      </span>
      {tasks.length > 0 && (
        <span className={styles.chips}>
          {tasks.map((id) => (
            <TaskRef key={id} id={id} />
          ))}
        </span>
      )}
    </>
  );
}

/** The words a yes puts in place, set apart from the talk around them. */
function Words({ label, children }: { label: string; children: string }) {
  return (
    <div className={styles.words}>
      <div className={styles.quiet}>{label}</div>
      <p className={styles.read}>
        <LinkedText names>{children}</LinkedText>
      </p>
    </div>
  );
}

/** Lines the evidence shows before "Show All". */
const SHOWN = 3;
/** Waiting longer than this is drawn in the full colour. */
const LONG_WAIT = 30 * 60_000;

const evidenceKey = (e: HealthEvidence) => `${e.atMs}:${e.task}:${e.text}`;

/** What the record shows, each line whole; bars where it is about time. */
function Evidence({ suggestion: s }: { suggestion: HealthSuggestion }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const days = s.evidence.filter((e) => e.ms !== null);
  const lines = s.evidence.filter((e) => e.ms === null);
  const keys = useRowKeys(days.map(evidenceKey));
  const longest = Math.max(...days.map((e) => e.ms ?? 0), 1);
  const { say } = waited(longest);
  if (s.evidence.length === 0) return null;
  return (
    <div className={styles.evidence} role="group" aria-label={tx("From the record")}>
      <header className={styles.quiet}>
        <span>{tx`From the record: ${noteOf(s)}`}</span>
        {lines.length > SHOWN && (
          <button type="button" className={styles.more} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? tx("Show Less") : tx`Show All ${lines.length}`}
          </button>
        )}
      </header>
      {lines.length > 0 && (
        <ul>
          {(all ? lines : lines.slice(0, SHOWN)).map((e) => (
            <li key={evidenceKey(e)} className={e.failed ? styles.failed : styles.fine}>
              <span className={styles.mark}>
                <Icon name={e.failed ? "error" : "check"} size={12} />
              </span>
              {e.task !== null && (
                <span className={styles.task}>
                  <TaskRef id={e.task} />
                </span>
              )}
              <span className={styles.said}>
                <LinkedText names>{e.text}</LinkedText>
              </span>
              <span className={styles.when}>{when(e.atMs)}</span>
            </li>
          ))}
        </ul>
      )}
      {days.length > 0 && (
        <ul className={styles.days} data-rows="">
          {days.map((e) => (
            <li
              key={evidenceKey(e)}
              data-long={(e.ms ?? 0) > LONG_WAIT || undefined}
              {...keys(evidenceKey(e))}
              {...keyTip(`${day(e.atMs)}: ${say(e.ms ?? 0)}`)}
            >
              <span>{daysAgo(e.atMs) === 0 ? tx("Today") : weekday(e.atMs)}</span>
              <span className={styles.track} aria-hidden="true">
                <i style={{ width: `${Math.round(((e.ms ?? 0) / longest) * 100)}%` }} />
              </span>
              <span>{say(e.ms ?? 0)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Why, the exact change, and what the record shows. */
function Reasons({ suggestion: s }: { suggestion: HealthSuggestion }) {
  return (
    <>
      <p className={styles.read}>
        <LinkedText names>{causeOf(s)}</LinkedText>
      </p>
      <Words label={changeOf(s)}>{wordsOf(s)}</Words>
      <Evidence suggestion={s} />
    </>
  );
}

/** The board with only these cards on it. */
async function showTasks(tasks: readonly number[]) {
  const project = useFactory.getState().factory?.projectId;
  if (project) setView(project, { filter: { ...NO_FILTER, tasks }, searching: false });
  await openWorkView("board");
}

export type Answer = (suggestion: HealthSuggestion, answer: SuggestionAnswer) => void;

/** The id of a row that was put off: it stands beside the others, and is opened by itself. */
export const laterId = (id: string) => `later:${id}`;

export function SuggestionRow({
  suggestion: s,
  becomes,
  onAnswer,
}: {
  suggestion: HealthSuggestion;
  /** The rule it became, while it leaves. */
  becomes: string | null;
  /** `null` where nothing can be answered. */
  onAnswer: Answer | null;
}) {
  const { icon, tone } = LOOKS[s.about.type];
  const title = titleOf(s.about);
  const no = s.fix === "access" ? "Keep Asking" : "Not Now";
  const ask = () => askAbout(s.id, title);
  const menu = (): MenuItem[] => [
    ...(onAnswer
      ? ([
          { label: "Ask the Lead About It", shortcut: shortcutLabel(ASK), run: ask },
          { kind: "separator" },
          { label: no, run: () => onAnswer(s, "putOff") },
          { label: "Don't Suggest It", hint: "Not again for a month", run: () => onAnswer(s, "refuse") },
        ] satisfies MenuItem[])
      : []),
    { label: "Show the Tasks", disabled: s.tasks.length === 0, run: () => void showTasks(s.tasks) },
  ];
  return (
    <FoldRow
      id={s.id}
      icon={<Icon name={icon} size={14} />}
      tone={tone}
      title={title}
      meta={<RowMeta count={frequency(s)} tasks={s.tasks} />}
      line={<LinkedText names>{wordsOf(s)}</LinkedText>}
      action={
        onAnswer && (
          <Button size="small" onClick={() => onAnswer(s, "accept")}>
            {YES[s.fix]}
          </Button>
        )
      }
      menu={menu}
      onAsk={onAnswer ? ask : undefined}
      becomes={becomes}
    >
      <div className={styles.body}>
        <Reasons suggestion={s} />
        {onAnswer && (
          <div className={styles.answers}>
            <Button size="small" variant="primary" onClick={() => onAnswer(s, "accept")}>
              {YES[s.fix]}
            </Button>
            <Button size="small" onClick={() => onAnswer(s, "putOff")}>
              {no}
            </Button>
          </div>
        )}
      </div>
    </FoldRow>
  );
}

/** A suggestion that was put off, at the end of the list. */
export function PutOffRow({ suggestion: s, onAnswer }: { suggestion: HealthSuggestion; onAnswer: Answer | null }) {
  const tx = useTx();
  return (
    <FoldRow
      id={laterId(s.id)}
      moves={s.id}
      icon={<Icon name={LOOKS[s.about.type].icon} size={14} />}
      tone="muted"
      muted
      title={titleOf(s.about)}
      meta={<RowMeta count={frequency(s)} tasks={s.tasks} />}
      line={
        <>
          {tx("Put off.")} <LinkedText names>{wordsOf(s)}</LinkedText>
        </>
      }
      action={
        onAnswer && (
          <Button size="small" variant="ghost" onClick={() => onAnswer(s, "bringBack")}>
            Bring Back
          </Button>
        )
      }
    >
      <div className={styles.body}>
        <Reasons suggestion={s} />
        {onAnswer && (
          <div className={styles.answers}>
            <Button size="small" onClick={() => onAnswer(s, "bringBack")}>
              Bring Back
            </Button>
          </div>
        )}
      </div>
    </FoldRow>
  );
}

/**
 * The activity of a task or a ticket in one list: what the team said, what people wrote in Jira and on
 * the pull request, what waits for the person, and what happened.
 */
import clsx from "clsx";
import {
  Component,
  Fragment,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { t, useI18n, useTx } from "@/platform/i18n";
import type { Decision, Member, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, tooltipAttrs } from "@/ui";
import { Dots, mo, MotionGroup } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { isFixed } from "../board/model";
import { readComments } from "../commentsReading";
import { CommentRow } from "../shared/CommentCard";
import { CommentThread } from "../shared/CommentThread";
import { useNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { calledIn } from "../shared/mentions";
import { MessageRow } from "../shared/Message";
import { Named, People } from "../shared/MessageText";
import { reveal } from "../shared/reveal";
import { useFactory } from "../store";
import styles from "./Activity.module.css";
import { ActivityFilter, ActivityOrder } from "./ActivityFilter";
import {
  attach,
  destinationsOf,
  markSeen,
  seenAt,
  setActivity,
  UNFILTERED,
  useActivity,
  useActivityOf,
  type ActivityTab,
  type Attached,
  type PageKey,
} from "./activityState";
import { useShownInChat } from "./exchange";
import { historyLines } from "./historyLines";
import { HistoryRow } from "./HistoryRow";
import { useJiraHistory, useJiraHistoryState } from "./jiraHistory";
import { usePlace } from "./open";
import { idOf, keyOf, type PageOf } from "./pageOf";
import { QuestionRow } from "./QuestionRow";
import {
  dayOf,
  foldedOf,
  isUnread,
  isWaiting,
  matches,
  newestOf,
  rowsOf,
  tabOf,
  type ActivityView,
  type StreamRow,
} from "./stream";
import { commentCards } from "./ticketModel";

// ------------------------------------------------------------------------------------- one row

interface RowProps {
  row: StreamRow;
  /** `null` for a ticket the team has no task for. */
  detail: TaskDetail | null;
  /** Somebody answered this message. */
  answered: boolean;
  unread: boolean;
  /** The factory only shows its record here. */
  reading: boolean;
  onAsk?: (what: Attached) => void;
}

const Row = memo(function Row({ row, detail, answered, unread, reading, onAsk }: RowProps) {
  switch (row.type) {
    case "history":
      return <HistoryRow line={row.line} undo={reading ? undefined : row.undo} />;
    case "question":
      return <QuestionRow decision={row.decision} reading={reading} />;
    case "note":
      return <CommentRow view={row.view} onAsk={onAsk} />;
    case "comment":
      return detail && <CommentThread detail={detail} comment={row.comment} />;
    default:
      return detail && <MessageRow message={row.message} detail={detail} answered={answered} unread={unread} />;
  }
});

/** "Today", "Yesterday", "9 December"; the year only when it is another one. */
function dayWord(tx: ReturnType<typeof useTx>, locale: string, midnight: number, today: number): string {
  const ago = Math.round((today - midnight) / 86_400_000);
  if (ago === 0) return tx("Today");
  if (ago === 1) return tx("Yesterday");
  const sameYear = new Date(midnight).getFullYear() === new Date(today).getFullYear();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
    day: "numeric",
    month: "long",
    ...(!sameYear && { year: "numeric" }),
  }).format(midnight);
}

const DOES = /^(writ(?:e|ing)|edit(?:ing)?|read(?:ing)?|run(?:ning)?) (.+)$/is;

/** "Builder is writing OrderService.cs". What an agent does otherwise is said in its own words. */
function doingNow(tx: ReturnType<typeof useTx>, who: string, activity: string): string {
  const [, verb, what] = DOES.exec(activity) ?? [];
  if (!verb || !what) return `${who}: ${activity}`;
  if (/^run/i.test(verb)) return tx`${who} is running ${what}`;
  // Of a path, the name of the file; the tooltip has the rest.
  const file = /^\S+\/([^/\s]+)$/.exec(what)?.[1] ?? what;
  return /^read/i.test(verb) ? tx`${who} is reading ${file}` : tx`${who} is writing ${file}`;
}

/** Who is at work on it now, and a way to watch them. */
function Typing({ members, detail }: { members: readonly Member[]; detail: TaskDetail }) {
  const tx = useTx();
  const task = detail.card.id;
  return members
    .filter((m) => m.name !== detail.silence?.member)
    .filter((m) => m.task === task && m.state === "working" && m.role !== "lead" && m.activity)
    .map((m) => (
      <p key={m.name} className={styles.typing} data-typing={m.name}>
        <RoleFace role={m.role} size={16} />
        <span {...tooltipAttrs(m.activity ?? undefined, undefined, true)}>
          {doingNow(tx, tx(calledIn(m.name, members)), m.activity!)}
        </span>
        <Dots />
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
        setFailed([worded(e instanceof Error ? e.message : String(e))]);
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

// ------------------------------------------------------------------------------------- where the person reads

/** The box that scrolls the page. */
function scrollerOf(el: Element): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

interface Kept {
  scroller: HTMLElement;
  row: string;
  top: number;
}

const rowsIn = (root: Element | null) => [...(root?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];

/**
 * What arrives above the row the person reads does not push it away. While the top of the list is in view
 * nothing is held: there new rows are meant to be seen. WebKit does not do this by itself.
 */
class Held extends Component<{ list: RefObject<HTMLElement | null>; what: string; children: ReactNode }> {
  getSnapshotBeforeUpdate(prev: { what: string }): Kept | null {
    const { list, what } = this.props;
    const root = list.current;
    if (!root || prev.what !== what) return null;
    const scroller = scrollerOf(root);
    if (!scroller?.scrollTop) return null;
    const edge = scroller.getBoundingClientRect().top;
    if (root.getBoundingClientRect().top >= edge) return null;
    const row = rowsIn(root).find((el) => el.getBoundingClientRect().bottom > edge);
    return row ? { scroller, row: row.dataset.key!, top: row.getBoundingClientRect().top } : null;
  }

  componentDidUpdate(_props: unknown, _state: unknown, kept: Kept | null) {
    if (!kept) return;
    const row = rowsIn(this.props.list.current).find((el) => el.dataset.key === kept.row);
    const moved = row ? row.getBoundingClientRect().top - kept.top : 0;
    if (Math.abs(moved) >= 1) kept.scroller.scrollTop += moved;
  }

  render() {
    return this.props.children;
  }
}

/** What was new when the page was opened stays marked until it is opened the next time. */
function useSeen(project: string, task: number | null, rows: readonly StreamRow[]): number | null {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read once for each task
  const before = useMemo(() => (task === null ? null : seenAt(project, task)), [project, task]);
  const newest = newestOf(rows);
  useEffect(() => {
    if (task === null || !newest) return;
    const mark = () => document.visibilityState === "visible" && markSeen(project, task, newest);
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [project, task, newest]);
  return before;
}

/** What comes in this long after the page was brought somewhere may push it away again. */
const SETTLES_MS = 2_000;

/** Brings the page somewhere, and again when it grows right after, until the person moves it. */
function useStay(section: RefObject<HTMLElement | null>): (bring: () => void) => void {
  const aim = useRef<{ bring: () => void; until: number } | null>(null);
  useEffect(() => {
    const page = section.current?.closest("article") ?? section.current;
    if (!page) return;
    const grown = new ResizeObserver(() => {
      if (aim.current && performance.now() < aim.current.until) aim.current.bring();
    });
    grown.observe(page);
    const moved = () => (aim.current = null);
    const by = ["wheel", "pointerdown", "keydown"] as const;
    for (const type of by) document.addEventListener(type, moved, { capture: true, passive: true });
    return () => {
      grown.disconnect();
      for (const type of by) document.removeEventListener(type, moved, { capture: true });
    };
  }, [section]);
  return useCallback((bring) => {
    aim.current = { bring, until: performance.now() + SETTLES_MS };
    bring();
  }, []);
}

/** The last message and the last look that were asked for and shown: a page that opens again does not go back there. */
let brought: { message: string; turn: number } | null = null;
let looked = 0;

/** Goes where somebody asks to go in this activity; the row that was asked for is marked for a moment. */
function useBrought(page: PageKey, section: RefObject<HTMLElement | null>, all: readonly StreamRow[]): string | null {
  const stay = useStay(section);
  const rowOf = useCallback(
    (id: string) => {
      const rows = rowsIn(section.current).filter((el) => el.dataset.row === id);
      // The history may tell of the same thing under the same name.
      return rows.find((el) => el.dataset.type !== "history") ?? rows[0];
    },
    [section],
  );
  const bring = useCallback(
    (id: string) => {
      const el = rowOf(id);
      if (el) reveal(el);
      return el !== undefined;
    },
    [rowOf],
  );

  // A question of it, or only the activity itself.
  const look = useActivity((s) => (s.look?.task === page ? s.look : null));
  const ready = look !== null && (look.question === null || all.some((r) => r.id === look.question));
  useEffect(() => {
    if (!look || !ready || look.turn <= looked) return;
    looked = look.turn;
    const { question } = look;
    if (question === null) return stay(() => section.current?.scrollIntoView({ block: "start" }));
    stay(() => bring(question));
    const row = rowOf(question);
    const at = row?.querySelector<HTMLElement>("[data-answer]:enabled") ?? row?.querySelector<HTMLElement>("article");
    at?.focus({ preventScroll: true });
  }, [look, ready, stay, bring, rowOf, section]);

  // One message of it.
  const show = usePlace((s) => s.show);
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (!show || show === brought || !all.some((r) => r.id === show.message)) return;
    setActivity(page, { tab: "all", ...UNFILTERED, whole: true });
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
  }, [show, page, bring]);
  return found;
}

// ------------------------------------------------------------------------------------- the tabs

const TABS = ["all", "comments", "team", "history"] as const;

interface TabsProps {
  page: PageKey;
  tab: ActivityTab;
  counts: Readonly<Record<ActivityTab, number>>;
  panel: string;
}

function Tabs({ page, tab, counts, panel }: TabsProps) {
  const tx = useTx();
  const label: Record<ActivityTab, string> = {
    all: tx("All"),
    comments: t("factory.comments"),
    team: tx("Team"),
    history: tx("History"),
  };
  // A tab without anything in it is not there.
  const tabs = TABS.filter((id) => id === "all" || counts[id] > 0);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = tabs.indexOf(tab);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const next = tabs[(to + tabs.length) % tabs.length]!;
    setActivity(page, { tab: next });
    e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };
  return (
    <MotionGroup when={[tab, ...tabs]} className={styles.tabs}>
      <div role="tablist" aria-label={tx("Activity")} onKeyDown={onKeyDown}>
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-tab={id}
            aria-selected={id === tab}
            aria-controls={panel}
            tabIndex={id === tab ? 0 : -1}
            onClick={() => setActivity(page, { tab: id })}
          >
            {id === tab && <span {...mo("activity:tab")} className={styles.pill} aria-hidden="true" />}
            <span>{label[id]}</span>
            {id !== "all" && <small>{counts[id]}</small>}
          </button>
        ))}
      </div>
    </MotionGroup>
  );
}

// ------------------------------------------------------------------------------------- the activity

const NO_DECISIONS: readonly Decision[] = [];
const NO_MEMBERS: readonly Member[] = [];

const rowKey = (row: StreamRow) => `${row.type}:${row.id}`;

/** What of a row is worth showing as a change. */
const stateOf = (row: StreamRow) =>
  row.type === "question"
    ? row.decision.state
    : row.type === "comment"
      ? `${row.comment.state}:${row.comment.replies.length}:${row.comment.draft?.id ?? ""}`
      : "";

/** Everything of a page as rows, oldest first, without what its open chat shows. */
function useRows(page: PageOf, members: readonly Member[], inChat: ReadonlySet<string>): readonly StreamRow[] {
  const tx = useTx();
  const decisions = useFactory((s) => s.factory?.decisions ?? NO_DECISIONS);
  const jira = useJiraHistory(keyOf(page));
  const all = useMemo(() => {
    const notes =
      page.kind === "ticket" && page.dossier
        ? commentCards(page.dossier, {
            ticket: page.key,
            task: null,
            openJira: (url) => void openExternalUrl(url),
            copy: (text) => void writeClipboardText(text),
          })
        : [];
    return rowsOf(page, { decisions, lines: historyLines(page, jira), members, notes, tx });
  }, [page, decisions, jira, members, tx]);
  return useMemo(
    () => (inChat.size ? all.filter((r) => r.type !== "message" || !inChat.has(r.id)) : all),
    [all, inChat],
  );
}

const NOTHING: ReadonlySet<string> = new Set();

/** The messages the open chat shows, and those it showed until it closed. */
function useChat(page: PageKey, detail: TaskDetail | null) {
  const inChat = useShownInChat(page, detail);
  const [chat, setChat] = useState({ inChat, left: NOTHING });
  if (chat.inChat === inChat) return chat;
  const gone = [...chat.inChat].filter((id) => !inChat.has(id));
  const next = { inChat, left: gone.length ? new Set(gone) : chat.left };
  setChat(next);
  return next;
}

/**
 * How many of the oldest rows are folded. What stood on the page when it was opened is not folded away
 * later because more has arrived.
 */
function useFolded(rows: readonly StreamRow[], view: string): number {
  const most = foldedOf(rows);
  const [opened, setOpened] = useState({ view, first: rows[most]?.id });
  if (opened.view !== view) {
    setOpened({ view, first: rows[most]?.id });
    return most;
  }
  const at = rows.findIndex((r) => r.id === opened.first);
  return at < 0 ? most : Math.min(at, most);
}

/** Each page starts anew: what is folded, new and already there is its own. */
export function Activity({ page }: { page: PageOf }) {
  return <Stream key={idOf(page)} page={page} />;
}

function Stream({ page }: { page: PageOf }) {
  const tx = useTx();
  const locale = useI18n((s) => s.locale);
  // Days pass while the page is open.
  const today = new Date(useNow()).setHours(0, 0, 0, 0);
  const factory = useFactory((s) => s.factory);
  const key = idOf(page);
  const detail = page.kind === "ticket" ? null : page.detail;
  const members = factory?.members.length ? factory.members : (detail?.people ?? NO_MEMBERS);
  const reading = factory != null && isFixed(factory);
  const { who, kinds, oldestFirst, whole, tab: asked } = useActivityOf(key);
  // What only shows its record has no chat.
  const { inChat, left } = useChat(key, reading ? null : detail);
  const all = useRows(page, members, inChat);
  const seen = useSeen(factory?.projectId ?? "", detail?.card.id ?? null, all);

  const counts = useMemo(() => {
    const n = { all: all.length, comments: 0, team: 0, history: 0 };
    for (const row of all) n[tabOf(row)]++;
    return n;
  }, [all]);
  // The tab somebody was in may have nothing in it now.
  const tab = counts[asked] ? asked : "all";
  const view = useMemo<ActivityView>(() => ({ tab, who, kinds }), [tab, who, kinds]);
  const inTab = useMemo(() => all.filter((r) => matches(r, { tab, ...UNFILTERED })), [all, tab]);
  const rows = useMemo(() => inTab.filter((r) => matches(r, view)), [inTab, view]);
  const chosen = [tab, ...who, "/", ...(tab === "history" ? kinds : [])].join("|");
  const hidden = useFolded(rows, chosen);
  const missing = useJiraHistoryState(keyOf(page)) === "missing" && tab === "history";
  const shown = whole ? rows : rows.slice(hidden);
  const listed = oldestFirst ? shown : shown.toReversed();

  const answered = useMemo(
    () =>
      new Set(
        detail?.messages.flatMap((m) => [
          ...(m.replyTo ? [m.replyTo] : []),
          ...(m.deliveries.some((d) => d.state === "answered") ? [m.id] : []),
        ]),
      ),
    [detail],
  );
  const onAsk = useCallback((what: Attached) => attach(key, what), [key]);

  const section = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const found = useBrought(key, section, all);
  const panel = useId();

  const working = (tab === "all" || tab === "team") && detail && <Typing members={members} detail={detail} />;
  const earlier = hidden > 0 && (
    <button
      type="button"
      className={styles.earlier}
      aria-expanded={whole}
      onClick={() => setActivity(key, { whole: !whole })}
    >
      <Icon name="chevron-down" size={12} />
      {whole ? tx`Hide ${hidden} earlier` : tx`Show ${hidden} earlier`}
    </button>
  );
  // What Jira tells late about earlier days was there before; only what happens now arrives.
  const [since] = useState(() => newestOf(all));
  /** A message of the team is read in; one the chat showed goes up from there. */
  const motionOf = (row: StreamRow) => {
    const own = row.who === tx("You");
    const name = `row:${rowKey(row)}`;
    if (row.type === "message" && left.has(row.id)) return mo(name, "row", { from: `say:${row.id}` });
    if (row.atMs <= since) return mo(name);
    return mo(name, row.type === "message" && !own ? "say" : "row", { out: "row", trace: !own });
  };

  return (
    <People.Provider value={members}>
      <section ref={section} className={styles.activity} data-activity="" aria-label={tx("Activity")}>
        <header className={styles.head}>
          <h2>{tx("Activity")}</h2>
          <Tabs page={key} tab={tab} counts={counts} panel={panel} />
          <span className={styles.grow} />
          <ActivityFilter page={key} view={view} inTab={inTab} />
          <ActivityOrder page={key} />
        </header>
        <Named.Provider value>
          <div id={panel} role="tabpanel" aria-label={tx("Activity")}>
            <MotionGroup
              when={[whole, hidden, missing, ...listed.map((r) => `${rowKey(r)}:${stateOf(r)}`)]}
              page={`${chosen}|${oldestFirst}`}
            >
              {missing && (
                <p {...mo("activity:missing", "fade")} className={styles.missing} role="status">
                  {tx("Jira can't be read right now. Its part of the history is missing.")}
                </p>
              )}
              {!oldestFirst && working}
              {oldestFirst && earlier}
              <Held list={list} what={`${chosen}|${oldestFirst}|${whole}`}>
                <ol ref={list} className={styles.stream}>
                  {listed.map((row, i) => {
                    const day = dayOf(row);
                    const before = listed[i - 1];
                    const turned = !before || dayOf(before) !== day;
                    const separated = turned && (i > 0 || day !== today);
                    const word = separated ? dayWord(tx, locale, day, today) : undefined;
                    const unread = isUnread(row, seen);
                    return (
                      <Fragment key={rowKey(row)}>
                        {separated && (
                          <li role="separator" className={styles.day} aria-label={word}>
                            <span>{word}</span>
                          </li>
                        )}
                        <li
                          {...motionOf(row)}
                          className={clsx(
                            row.type !== "history" && i > 0 && !separated && styles.apart,
                            found === row.id && styles.found,
                          )}
                          data-row={row.id}
                          data-key={rowKey(row)}
                          data-type={row.type}
                          data-wait={isWaiting(row) || undefined}
                        >
                          {unread && row.type === "comment" && (
                            <span className={styles.mark} role="img" aria-label={tx("New since you last looked")} />
                          )}
                          <Row
                            row={row}
                            detail={detail}
                            answered={answered.has(row.id)}
                            unread={unread}
                            reading={reading}
                            onAsk={reading ? undefined : onAsk}
                          />
                        </li>
                      </Fragment>
                    );
                  })}
                </ol>
              </Held>
              {!rows.length && !missing && <p className={styles.empty}>{tx("Nothing of this kind yet.")}</p>}
              {!oldestFirst && earlier}
              {oldestFirst && working}
            </MotionGroup>
          </div>
        </Named.Provider>
        {detail && !reading && destinationsOf(detail).length > 1 && (
          <Reading task={detail.card.id} first={!detail.comments?.length} />
        )}
      </section>
    </People.Provider>
  );
}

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
import { writeClipboardText } from "@/platform/clipboard";
import { t, useI18n, useTx } from "@/platform/i18n";
import type { Decision, JiraDossier, LeadChange, Member, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { calm, Dots, mo, MotionGroup } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { isFixed } from "../board/model";
import { readComments } from "../commentsReading";
import { isFollowable } from "../follow/rows";
import { CommentRow } from "../shared/CommentCard";
import { CommentThread } from "../shared/CommentThread";
import { FollowButton } from "../shared/FollowButton";
import { clock, now, useNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { calledIn } from "../shared/mentions";
import { MessageRow } from "../shared/Message";
import { Named } from "../shared/MessageText";
import { People } from "../shared/people";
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
import { DecisionRow } from "./DecisionRow";
import { useShownInChat } from "./exchange";
import { historyLines } from "./historyLines";
import { HistoryRow } from "./HistoryRow";
import { holdPlace, isHolding, letGo, scrollerOf } from "./holdPlace";
import { useKnownDossier } from "./jira";
import { useJiraHistory, useJiraHistoryState } from "./jiraHistory";
import { usePlace } from "./open";
import { shownTalk } from "./overviewLines";
import { idOf, keyOf, type PageOf } from "./pageOf";
import { QuestionRow } from "./QuestionRow";
import {
  dayOf,
  foldedOf,
  inRuns,
  isUnread,
  isWaiting,
  matches,
  namesOf,
  newestOf,
  rowsOf,
  tabOf,
  type ActivityView,
  type StreamItem,
  type StreamRow,
} from "./stream";
import { answerThread, ThreadRow } from "./ThreadRow";
import { commentCards, peopleOf, threadCard } from "./ticketModel";
import { readWorkAgain, threadsOf, useWorkHistory, useWorkLines, useWorkMissing } from "./workHistory";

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
  onPosted?: () => void;
  /** The page's ticket, for the names and the files of its comments. */
  dossier: JiraDossier | null;
}

const Row = memo(function Row({ row, detail, answered, unread, reading, onAsk, onPosted, dossier }: RowProps) {
  switch (row.type) {
    case "history":
      return row.decided && detail ? (
        <DecisionRow decided={row.decided} line={row.line} detail={detail} reading={reading} />
      ) : (
        <HistoryRow line={row.line} task={detail?.card.id} />
      );
    case "question":
      return <QuestionRow decision={row.decision} reading={reading} />;
    case "note":
      return row.thread ? (
        <ThreadRow of={row.thread} onPosted={onPosted} />
      ) : (
        <CommentRow view={row.view} onAsk={onAsk} />
      );
    case "comment":
      return (
        detail && (
          <CommentThread
            detail={detail}
            comment={row.comment}
            people={dossier ? peopleOf(dossier) : undefined}
            files={dossier?.attachments}
          />
        )
      );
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

/** Who is at work on it now, and a way to follow them. */
function Typing({ members, detail }: { members: readonly Member[]; detail: TaskDetail }) {
  const tx = useTx();
  const task = detail.card.id;
  const canFollow = isFollowable({ members }, detail.card);
  return members
    .filter((m) => m.name !== detail.silence?.member)
    .filter((m) => m.task === task && m.state === "working" && m.role !== "lead" && m.activity)
    .map((m) => ({ ...m, called: tx(calledIn(m.name, members)) }))
    .map((m) => (
      <p key={m.name} className={styles.typing} data-typing={m.name}>
        <RoleFace role={m.role} size={16} />
        <span {...tooltipAttrs(m.activity ?? undefined, undefined, true)}>{doingNow(tx, m.called, m.activity!)}</span>
        <Dots />
        {canFollow && <FollowButton to={{ task }} called={m.called} iconSize={14} />}
      </p>
    ));
}

/** How many events happened between what people wrote, by whom and until when; it opens to each of them. */
function Changes({ rows, open, onToggle }: { rows: readonly StreamRow[]; open: boolean; onToggle: () => void }) {
  const tx = useTx();
  const who = [...new Set(rows.flatMap(namesOf))];
  const newest = rows.reduce((ms, r) => Math.max(ms, r.atMs), 0);
  return (
    <div className={styles.history}>
      <span className={styles.sign} aria-hidden="true">
        <Icon name="chevron-right" size={12} className={clsx(styles.turns, open && styles.down)} />
      </span>
      <button type="button" className={styles.what} aria-expanded={open} onClick={onToggle}>
        {tx`${rows.length} changes`}
      </button>
      <span className={styles.by}>{who.join(t("factory.comma"))}</span>
      <time>{clock(newest)}</time>
    </div>
  );
}

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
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
          ...(jira ? [tx`Jira can't be read now: ${worded(jira)}`] : []),
          ...(pullRequest ? [tx`The pull request can't be read now: ${worded(pullRequest)}`] : []),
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
      <IconButton
        icon="refresh"
        iconSize={14}
        className={styles.again}
        title="Try Again"
        disabled={busy}
        onClick={again}
      />
    </div>
  );
}

// ------------------------------------------------------------------------------------- where the person reads

/** What stood where before the list changed: a row the person reads, or what they pressed to change it. */
type Kept =
  | { of: "row"; scroller: HTMLElement; row: string; top: number }
  | { of: "head" | "more"; el: HTMLElement; top: number; stuck: boolean };

/** Less of a row than this under the header is the end of what was read before: `scroll-margin` leaves as much. */
const SLIVER = 12;

/** Where a row stands on the screen, also while its picture is still on the way there. */
function topOf(row: Element): number {
  const { transform } = getComputedStyle(row);
  const late = transform && transform !== "none" ? new DOMMatrix(transform).m42 : 0;
  return row.getBoundingClientRect().top - late;
}

const rowsIn = (root: Element | null) => [...(root?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];

/** One entry of the list, and the rows that are in it: itself, or those it counts. */
interface Entry {
  key: string;
  rows: readonly string[];
}

/** What the person reads while they turn the list over. */
interface Read {
  /** The rows of the entry itself. */
  rows: readonly string[];
  /** All rows of the list it was read in, the nearest first: from it on, then those before it. */
  near: readonly string[];
  top: number;
}

interface HeldProps {
  list: RefObject<HTMLElement | null>;
  /** The entries of the list, in its order. */
  entries: readonly Entry[];
  /** What the list shows: its tab, its filter and its order. */
  what: string;
  /** The beginning is unfolded. */
  whole: boolean;
  children: ReactNode;
}

/**
 * What arrives above the row the person reads does not push it away. While the top of the list is in view
 * nothing is held: there new rows are meant to be seen. WebKit does not do this by itself. What is above the row may
 * also open or fold for a while after the change, or change without the list: the row is held through that too.
 *
 * Another tab, filter or order changes the list under its header, and the header stays where it is. So does the row
 * under it, wherever the other list has it, through as many changes as the person makes without scrolling. A list
 * without it shows where the person left it in its middle, or else what is nearest to that row.
 */
class Held extends Component<HeldProps> {
  /** Where the person was in each list they left in its middle. */
  private left = new Map<string, { row: string; top: number; head: number }>();
  private reading: Read | null = null;
  /** Where the last change put something; there still, nobody has scrolled since. */
  private put: { el: Element; top: number } | null = null;
  private scroller: HTMLElement | null = null;
  /** The row under the header, and how far the page was scrolled then; nothing while the top of the list is in view. */
  private under: { row: HTMLElement; top: number; at: number } | null = null;
  private stop: (() => void) | null = null;

  componentDidMount() {
    const root = this.props.list.current;
    const scroller = root && scrollerOf(root);
    if (!scroller) return;
    this.scroller = scroller;
    const watch = new ResizeObserver(this.keep);
    for (const child of scroller.children) watch.observe(child);
    scroller.addEventListener("scroll", this.keep, { passive: true });
    this.stop = () => {
      watch.disconnect();
      scroller.removeEventListener("scroll", this.keep);
    };
    this.look();
  }

  componentWillUnmount() {
    this.stop?.();
  }

  /** Takes in which row is under the header now. */
  private look() {
    const { scroller } = this;
    const root = this.props.list.current;
    this.under = null;
    if (!root || !scroller?.scrollTop) return;
    const head = root.closest("[data-activity]")?.querySelector("header");
    // Under the header, which stays at the top.
    const edge = scroller.getBoundingClientRect().top + (head?.getBoundingClientRect().height ?? 0);
    if (root.getBoundingClientRect().top >= edge) return;
    const row = rowsIn(root).find((el) => el.getBoundingClientRect().bottom > edge + SLIVER);
    if (row) this.under = { row, top: topOf(row), at: scroller.scrollTop };
  }

  /** Puts the row back where it was, unless somebody scrolled. */
  private readonly keep = () => {
    const { scroller, under } = this;
    if (!scroller) return;
    const at = scroller.scrollTop;
    // The browser scrolls a page back that got too short: nobody did that.
    const cut = under !== null && at < under.at && at + scroller.clientHeight >= scroller.scrollHeight - 1;
    if (!under?.row.isConnected || isHolding(scroller) || (at !== under.at && !cut)) return this.look();
    const moved = topOf(under.row) - under.top;
    if (Math.abs(moved) >= 1) scroller.scrollTop += moved;
    under.at = scroller.scrollTop;
    // The page ends before it: it is read where it is now.
    if (Math.abs(topOf(under.row) - under.top) >= 1) this.look();
  };

  /** `read` with what is around it in the list as it was. */
  private readingOf(read: HTMLElement, entries: readonly Entry[]): Read {
    const key = read.dataset.key!;
    const all = entries.flatMap((e) => e.rows);
    const rows = entries.find((e) => e.key === key)?.rows ?? [key];
    const at = Math.max(all.indexOf(rows[0]!), 0);
    return { rows, near: [...all.slice(at), ...all.slice(0, at).toReversed()], top: read.getBoundingClientRect().top };
  }

  /** What stays where in the list there is now, under a header that stands at `head`; `null`: its beginning does. */
  private staying(head: DOMRect): { el: HTMLElement; top: number } | null {
    const { reading } = this;
    if (!reading) return null;
    const { what, entries, list } = this.props;
    const shown = new Map(rowsIn(list.current).map((el) => [el.dataset.key!, el]));
    /** The row, or the line that counts it. */
    const has = (row: string) =>
      shown.get(row) ?? shown.get(entries.find((e) => e.rows.includes(row))?.key ?? "") ?? undefined;
    const first = (rows: readonly string[]) =>
      rows.reduce<HTMLElement | undefined>((el, row) => el ?? has(row), undefined);
    const same = first(reading.rows);
    if (same && reading.rows.includes(same.dataset.key!)) return { el: same, top: reading.top };
    const left = this.left.get(what);
    const there = left && Math.abs(left.head - head.top) < 1 ? shown.get(left.row) : undefined;
    if (!same && there) return { el: there, top: left!.top };
    // Another one is not as high: it begins under the header.
    const el = same ?? first(reading.near);
    return el ? { el, top: Math.max(reading.top, head.bottom) } : null;
  }

  getSnapshotBeforeUpdate(prev: HeldProps): Kept | null {
    const { list, what, whole } = this.props;
    const { scroller } = this;
    const root = list.current;
    if (!root || !scroller) return null;
    // What changed above it since the last frame has moved it already.
    this.keep();
    const section = root.closest<HTMLElement>("[data-activity]");
    const head = section?.querySelector<HTMLElement>("header");
    if (prev.what !== what) {
      if (!section || !head) return null;
      const { top, bottom } = head.getBoundingClientRect();
      const stuck = section.getBoundingClientRect().top < top;
      const read = stuck ? rowsIn(root).find((el) => el.getBoundingClientRect().bottom > bottom) : undefined;
      if (read) this.left.set(prev.what, { row: read.dataset.key!, top: read.getBoundingClientRect().top, head: top });
      else this.left.delete(prev.what);
      const { put } = this;
      const still = stuck && put?.el.isConnected && Math.abs(put.el.getBoundingClientRect().top - put.top) <= 1;
      if (!still) this.reading = read ? this.readingOf(read, prev.entries) : null;
      return { of: "head", el: head, top, stuck };
    }
    if (prev.whole && !whole) {
      const el = section?.querySelector<HTMLElement>("[data-goes-on]");
      return el ? { of: "more", el, top: el.getBoundingClientRect().top, stuck: false } : null;
    }
    if (prev.whole !== whole || !scroller.scrollTop) return null;
    const { under } = this;
    return under && { of: "row", scroller, row: under.row.dataset.key!, top: under.top };
  }

  componentDidUpdate(_props: unknown, _state: unknown, kept: Kept | null) {
    if (kept) this.putBack(kept);
    this.look();
  }

  private putBack(kept: Kept) {
    if (kept.of !== "row") {
      const section = kept.el.closest("[data-activity]")!;
      const { height } = kept.el.getBoundingClientRect();
      const stays = kept.stuck ? this.staying(new DOMRect(0, kept.top, 0, height)) : null;
      // A header that stands over the middle of the list stands over the beginning of the new one.
      let el: Element = kept.stuck ? section : kept.el;
      let { top } = kept;
      if (stays) {
        ({ el } = stays);
        // Further down than this the header would leave its place.
        const lowest = kept.top + el.getBoundingClientRect().top - section.getBoundingClientRect().top;
        top = Math.min(stays.top, lowest);
      }
      this.put = kept.stuck ? { el, top } : null;
      return holdPlace(el, top);
    }
    const row = rowsIn(this.props.list.current).find((el) => el.dataset.key === kept.row);
    const moved = row ? topOf(row) - kept.top : 0;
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

/** How far down the page the header of the activity may be to be read under it. */
const IN_VIEW = 0.6;

/** Brings the activity into view. One that is there stays: only its list is another. */
function comeTo(section: HTMLElement): void {
  const scroller = scrollerOf(section);
  if (!scroller) return section.scrollIntoView({ block: "start" });
  const at = section.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  if (at >= 0 && at < scroller.clientHeight * IN_VIEW) return;
  letGo(section);
  scroller.scrollTo({ top: scroller.scrollTop + at, behavior: calm() ? "instant" : "smooth" });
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
    if (question === null) return stay(() => section.current && comeTo(section.current));
    stay(() => bring(question));
    const row = rowOf(question);
    const at = row?.querySelector<HTMLElement>("[data-answer]:enabled") ?? row?.querySelector<HTMLElement>("article");
    at?.focus({ preventScroll: true });
  }, [look, ready, stay, bring, rowOf, section]);

  // One message of it.
  const show = usePlace((s) => s.show);
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (!show || show === brought) return;
    if (!all.some((r) => r.id === show.message)) {
      // What was said about the overview last stands under it, and only there.
      const above = [...(section.current?.closest("article")?.querySelectorAll<HTMLElement>("[data-said]") ?? [])];
      const said = above.find((el) => el.dataset.said === show.message);
      if (said) reveal(said);
      return;
    }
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
const NO_CHANGES: readonly LeadChange[] = [];

const rowKey = (row: StreamRow) => `${row.type}:${row.id}`;

/** What of a row is worth showing as a change. */
const stateOf = (row: StreamRow) =>
  row.type === "question"
    ? row.decision.state
    : row.type === "comment"
      ? `${row.comment.state}:${row.comment.replies.length}:${row.comment.draft?.id ?? ""}`
      : row.type === "history" && row.decided?.change?.undone
        ? "undone"
        : "";

/** The messages that stand under the overview; those before them are here. */
function useSaidAbove(detail: TaskDetail | null): ReadonlySet<string> {
  // A review has no overview.
  const said = detail && !detail.review ? shownTalk(detail) : [];
  const ids = said.map((s) => s.id).join(" ");
  return useMemo(() => (ids ? new Set(ids.split(" ")) : NOTHING), [ids]);
}

/** Everything of a page as rows, oldest first, without what is said `elsewhere` on it. */
function useRows(page: PageOf, members: readonly Member[], elsewhere: ReadonlySet<string>): readonly StreamRow[] {
  const tx = useTx();
  const decisions = useFactory((s) => s.factory?.decisions ?? NO_DECISIONS);
  const plan = useFactory((s) => s.factory?.plan.changes ?? NO_CHANGES);
  const jira = useJiraHistory(keyOf(page));
  const work = useWorkLines(page);
  const history = useWorkHistory(keyOf(page));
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
    const open = (url: string) => void openExternalUrl(url);
    const threads = threadsOf(page, history).map(({ pr, host, thread }) => ({
      answer: (text: string) => answerThread(host, pr, thread, text),
      view: threadCard(thread, pr, history?.me ?? null, open),
    }));
    return rowsOf(page, { decisions, lines: historyLines(page, jira, work), members, plan, notes, threads, tx });
  }, [page, decisions, plan, jira, work, history, members, tx]);
  return useMemo(
    () =>
      elsewhere.size
        ? all.filter((r) => !(r.type === "message" || (r.type === "history" && r.decided)) || !elsewhere.has(r.id))
        : all,
    [all, elsewhere],
  );
}

/** The row that stands for it: its day, and what it is called. */
const headOf = (item: StreamItem): StreamRow => (item.type === "row" ? item.row : item.rows[0]!);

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
  // Nor is what stands under the overview said here once more.
  const above = useSaidAbove(detail);
  const elsewhere = useMemo(() => (above.size ? new Set([...inChat, ...above]) : inChat), [inChat, above]);
  const all = useRows(page, members, elsewhere);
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
  // What people wrote has the page; what happened between it before the page was opened is counted.
  const [openedMs] = useState(now);
  const items = useMemo(
    () => (tab === "all" ? inRuns(rows, openedMs) : rows.map((row): StreamItem => ({ type: "row", row }))),
    [tab, rows, openedMs],
  );
  const heads = useMemo(() => items.map(headOf), [items]);
  const hidden = useFolded(heads, chosen);
  const noJira = useJiraHistoryState(keyOf(page)) === "missing";
  const noWork = useWorkMissing(keyOf(page));
  const jiraMissing =
    noJira && tab === "history" ? tx("Jira can't be read right now. Its part of the history is missing.") : null;
  // Comments of people are missing then, too.
  const workMissing =
    noWork && tab !== "team"
      ? tx("The pull requests can't be read right now. Some of their history and comments are missing.")
      : null;
  const missing = jiraMissing !== null || workMissing !== null;
  const listed = useMemo(() => {
    const shown = whole ? items : items.slice(hidden);
    if (oldestFirst) return shown;
    return shown
      .toReversed()
      .map((item): StreamItem => (item.type === "row" ? item : { ...item, rows: item.rows.toReversed() }));
  }, [whole, items, hidden, oldestFirst]);
  const entries = useMemo(
    () =>
      listed.map((item): Entry =>
        item.type === "row"
          ? { key: rowKey(item.row), rows: [rowKey(item.row)] }
          : { key: `changes:${item.id}`, rows: item.rows.map(rowKey) },
      ),
    [listed],
  );
  const [opened, setOpened] = useState(NOTHING);
  // What somebody asks for may be one of those that are counted.
  const wanted = usePlace((s) => s.show);
  const [met, setMet] = useState<typeof wanted>(null);
  const holds =
    wanted && wanted !== met
      ? items.find((i) => i.type === "changes" && i.rows.some((r) => r.id === wanted.message))
      : undefined;
  if (holds?.type === "changes") {
    setMet(wanted);
    setOpened(new Set([...opened, holds.id]));
  }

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
  const ticket = keyOf(page);
  const dossier = useKnownDossier(ticket);
  const onPosted = useCallback(() => void (ticket && readWorkAgain(ticket)), [ticket]);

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
      data-goes-on=""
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

  const drawn = (row: StreamRow) => {
    const unread = isUnread(row, seen);
    return (
      <li
        key={rowKey(row)}
        {...motionOf(row)}
        className={clsx(row.type !== "history" && styles.said, found === row.id && styles.found)}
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
          onPosted={reading ? undefined : onPosted}
          dossier={dossier}
        />
      </li>
    );
  };

  return (
    <People.Provider value={members}>
      <section ref={section} className={styles.activity} data-activity="" aria-label={tx("Activity")}>
        <header className={styles.head}>
          <h2>{tx("Activity")}</h2>
          <Tabs page={key} tab={tab} counts={counts} panel={panel} />
          <div className={styles.tools}>
            <ActivityFilter page={key} view={view} inTab={inTab} />
            <ActivityOrder page={key} />
          </div>
        </header>
        <Named.Provider value>
          <div id={panel} role="tabpanel" aria-label={tx("Activity")}>
            <MotionGroup
              when={[
                whole,
                hidden,
                missing,
                opened,
                ...listed.map((i) => (i.type === "row" ? `${rowKey(i.row)}:${stateOf(i.row)}` : i.id)),
              ]}
              page={`${chosen}|${oldestFirst}`}
            >
              {missing && (
                <p {...mo("activity:missing", "fade")} className={styles.missing} role="status">
                  {[jiraMissing, workMissing].filter(Boolean).join(" ")}
                  {workMissing && (
                    <IconButton
                      icon="refresh"
                      iconSize={14}
                      className={styles.again}
                      title="Try Again"
                      onClick={onPosted}
                    />
                  )}
                </p>
              )}
              {!oldestFirst && working}
              {oldestFirst && earlier}
              <Held list={list} entries={entries} what={`${chosen}|${oldestFirst}`} whole={whole}>
                <ol ref={list} className={styles.stream}>
                  {listed.map((item, i) => {
                    const day = dayOf(headOf(item));
                    const before = listed[i - 1];
                    const turned = !before || dayOf(headOf(before)) !== day;
                    const separated = turned && (i > 0 || day !== today);
                    const word = separated ? dayWord(tx, locale, day, today) : undefined;
                    return (
                      <Fragment key={item.type === "row" ? rowKey(item.row) : `changes:${item.id}`}>
                        {separated && (
                          <li role="separator" className={styles.day} aria-label={word}>
                            <span>{word}</span>
                          </li>
                        )}
                        {item.type === "row" ? (
                          drawn(item.row)
                        ) : (
                          <>
                            <li
                              {...mo(`row:changes:${item.id}`)}
                              data-row={`changes:${item.id}`}
                              data-key={`changes:${item.id}`}
                              data-type="changes"
                            >
                              <Changes
                                rows={item.rows}
                                open={opened.has(item.id)}
                                onToggle={() => setOpened(toggled(opened, item.id))}
                              />
                            </li>
                            {opened.has(item.id) && item.rows.map(drawn)}
                          </>
                        )}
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

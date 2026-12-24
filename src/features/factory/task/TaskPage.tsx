/** The one page of a task and its ticket: its header over its overview, a view, its live work, its links or a proof. */
import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { Button, isPopupOpen, Spinner } from "@/ui";
import { mo, MotionGroup } from "@/ui/motion";
import { usePaneShown } from "@/ui/paneShown";
import {
  notifyTabTitlesChanged,
  pickAgent,
  pickedAgent,
  useAgentPlace,
  type EditorInput,
} from "@/workbench/contributions";
import { taskRow } from "../place/rows";
import { useSaySeen } from "../place/seen";
import { liveOf } from "../place/views";
import { useTaskName } from "../shared/names";
import { needsOf } from "../shared/needs";
import { loadTask, useFactory } from "../store";
import { Details } from "./Details";
import { readAgain, useDossier } from "./jira";
import { landOn, leaveTask, usePlace } from "./open";
import { Overview } from "./Overview";
import { cardOf, keyOf, pageOf, type PageOf } from "./pageOf";
import { tabKey, ticketInput, type TaskTab } from "./places";
import { useRead } from "./proof";
import { troubleOf, type Trouble } from "./standing";
import { TaskHeader } from "./TaskHeader";
import { openTaskSubView, useTaskSubViews } from "./taskViews";
import { ticketTitle } from "./ticket";
import { JiraStrip, TroubleStrip } from "./Trouble";
import styles from "./task.module.css";

const LinksPage = lazy(() => import("./LinksPage").then((m) => ({ default: m.LinksPage })));
const ReviewPage = lazy(() => import("./ReviewPage").then((m) => ({ default: m.ReviewPage })));
const ProofPage = lazy(() => import("./ProofPage").then((m) => ({ default: m.ProofPage })));

const Waiting = () => (
  <div className={styles.waiting}>
    <Spinner size={18} />
  </div>
);

/** What is done on the task at this moment; the session changes with the step, the view stays. */
function LivePage({ task }: { task: number }) {
  const tx = useTx();
  const Live = useAgentPlace((s) => s.live?.Live);
  const session = useFactory((s) => {
    const card = s.factory?.cards.find((c) => c.id === task);
    return s.factory && card ? liveOf(s.factory, card)?.session : undefined;
  });
  if (!session || !Live)
    return (
      <div className={styles.lost}>
        <p>{tx("Nothing is being done on this right now")}</p>
        <Button size="small" onClick={() => void openTaskSubView(task, null)}>
          Show How It Stands
        </Button>
      </div>
    );
  return (
    <div className={styles.live} data-task-scroll="" tabIndex={-1}>
      {createElement(Live, { session })}
    </div>
  );
}

/** Where Escape means something else: writing, code, and what is open over the page. */
const KEEPS_ESCAPE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, [role="dialog"], [role="menu"], [data-popup]';

/** The part that scrolls, for a page that does not bring its own. */
const Scroll = ({ children }: { children: ReactNode }) => (
  <div className={styles.page} data-task-scroll="" tabIndex={-1}>
    {children}
  </div>
);

const pageIn = (frame: HTMLElement | null) => frame?.querySelector<HTMLElement>("[data-task-scroll]") ?? frame;

/** Beside the page, so that it takes the keyboard once the page has loaded, when the task was opened here. */
function Landing({ name, frame }: { name: string; frame: RefObject<HTMLElement | null> }) {
  const land = usePlace((s) => s.land === name);
  useEffect(() => {
    if (land) landOn(pageIn(frame.current));
  }, [land, frame]);
  return null;
}

/** What opens over the page and gives the keyboard back when it closes. */
const OVER = '[role="dialog"], [role="menu"], [role="listbox"], [data-popup]';

/**
 * A button is often gone once it did its work, or off while the work runs, and the keyboard with it.
 * It then stays with the page, and with the button when that is on again.
 */
function useKeyboardKept(frame: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    let last: HTMLElement | null = null;
    let wasOff = false;
    const onIn = (e: FocusEvent) => {
      last = e.target as HTMLElement;
      wasOff = false;
    };
    const onOut = ({ relatedTarget: to }: FocusEvent) => {
      if (to instanceof Element && !el.contains(to) && !to.closest(OVER)) last = null;
    };
    const changed = new MutationObserver(() => {
      const at = document.activeElement;
      if (!last || (at && at !== document.body)) return;
      if (!last.isConnected) {
        last = null;
        pageIn(el)?.focus({ preventScroll: true });
      } else if (last.matches(":disabled")) wasOff = true;
      else if (wasOff) last.focus({ preventScroll: true });
    });
    el.addEventListener("focusin", onIn);
    el.addEventListener("focusout", onOut);
    changed.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => {
      changed.disconnect();
      el.removeEventListener("focusin", onIn);
      el.removeEventListener("focusout", onOut);
    };
  }, [frame]);
}

/** Around everything the tab shows. */
function Frame({
  name,
  task,
  ticket,
  view,
  onStepOut,
  children,
}: {
  /** The key of its tab. */
  name: string;
  task: number | null;
  /** The key of a ticket that is no task of the team. */
  ticket?: string;
  view: TaskTab["view"];
  /** Closes what lies over the page; false when there is nothing. */
  onStepOut?: () => boolean;
  children: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  useKeyboardKept(frame);
  useEffect(() => {
    // The editor focuses the tab's wrapper; the page inside is what scrolls.
    const wrapper = frame.current?.closest<HTMLElement>("[data-editor-focus]");
    const onFocus = (e: FocusEvent) => {
      if (e.target === wrapper) pageIn(frame.current)?.focus({ preventScroll: true });
    };
    wrapper?.addEventListener("focus", onFocus);
    return () => wrapper?.removeEventListener("focus", onFocus);
  }, []);
  // Escape goes one step out: from the details over it, from a view to the overview, from there to the board.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || isPopupOpen()) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    // A popup of the page is drawn elsewhere in the document, and its keys still come by here.
    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target) || e.target.closest(KEEPS_ESCAPE)) return;
    e.preventDefault();
    e.stopPropagation();
    if (onStepOut?.()) return;
    if (task && view !== "place") return void openTaskSubView(task, null);
    leaveTask();
  };
  return (
    <div
      ref={frame}
      className={styles.frame}
      data-factory-task={task ?? ""}
      data-ticket={ticket}
      data-view={view}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <Suspense fallback={<Waiting />}>
        {children}
        <Landing name={name} frame={frame} />
      </Suspense>
    </div>
  );
}

/** From this width on the details stand beside the page; the header has the same number in its style. */
const NARROW = 640;

function useNarrow(ref: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const look = (width: number) => {
      // A tab that is hidden has no width, and says nothing about the page.
      if (width > 0) setNarrow(width <= NARROW);
    };
    look(el.getBoundingClientRect().width);
    const watch = new ResizeObserver(([entry]) => look(entry?.contentRect.width ?? 0));
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return narrow;
}

/** A page of the task that stands in place of its overview. */
function viewOf(tab: TaskTab, detail: TaskDetail, view: ReactNode): ReactNode {
  if (view) return <Scroll>{view}</Scroll>;
  if (tab.view === "live") return <LivePage task={tab.task} />;
  if (tab.view === "links")
    return (
      <Scroll>
        <LinksPage detail={detail} />
      </Scroll>
    );
  if (tab.view === "proof" && tab.proof)
    return (
      <Scroll>
        <ProofPage proof={tab.proof} task={tab.task} />
      </Scroll>
    );
  return null;
}

/** What keeps the page, if anything. A ticket the person let go is not held by that. */
function troubleIn(page: PageOf, detail: TaskDetail | null, factory: FactorySnapshot | null): Trouble | null {
  if (!factory) return null;
  if (!detail) return factory.host.connected ? null : { kind: "offline", host: factory.host.name };
  const trouble = troubleOf(detail, factory);
  return trouble?.kind === "held" && cardOf(page) === null ? null : trouble;
}

/**
 * The page of a task or of a ticket alone. It is one component for both, so that handing a ticket over
 * changes what the page says and not the page.
 */
export function OnePage({
  page: given,
  detail,
  tab,
}: {
  page: PageOf;
  /** What is known of its card. */
  detail: TaskDetail | null;
  /** `null` for a ticket that has no card. */
  tab: TaskTab | null;
}) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory ?? null);
  const key = keyOf(given);
  const read = useDossier(key);
  const { dossier, failed } = read;
  const page = useMemo<PageOf>(() => (given.kind === "ticket" ? { ...given, dossier } : given), [given, dossier]);
  const card = cardOf(page);
  const alone = page.kind === "ticket";
  const title = (alone ? dossier?.issue.summary : null) ?? detail?.card.title ?? card?.title ?? key ?? "";

  const task = tab?.task ?? null;
  const sub = useTaskSubViews().find((v) => v.id === tab?.view);
  const other = tab && detail && !alone ? viewOf(tab, detail, sub?.render({ detail })) : null;
  const view = other && tab ? tab.view : "place";

  const seen = alone && title !== key ? ticketTitle(page.key, title) : null;
  useSaySeen(`ticket:${key ?? ""}`, seen);
  // The tab is named after the ticket, which may only be known now.
  useEffect(notifyTabTitlesChanged, [title]);

  const needs = useMemo(
    () => (factory && detail && !alone ? needsOf(factory, detail.card.id, detail, tx) : []),
    [factory, detail, alone, tx],
  );
  const asks = detail?.card.state === "needsYou" || needs.some((n) => n.blocking);
  const trouble = troubleIn(page, detail, factory);

  const readButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const triedAgain = useRef(false);
  useEffect(() => {
    if (failed || !triedAgain.current) return;
    triedAgain.current = false;
    // Try Again went away with its strip, and the keyboard with it.
    const at = document.activeElement;
    if (at && at !== document.body && !at.contains(body.current)) return;
    pageIn(body.current)?.focus({ preventScroll: true });
    readButton.current?.focus();
  }, [failed]);

  const narrow = useNarrow(body);
  const [asked, setAsked] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const over = asked && narrow && view === "place";
  const close = () => {
    setAsked(false);
    button.current?.focus();
  };

  return (
    <Frame
      name={tab ? tabKey(tab) : ticketInput(key ?? "").key}
      task={task}
      ticket={alone ? page.key : undefined}
      view={view}
      onStepOut={() => {
        if (over) close();
        return over;
      }}
    >
      <TaskHeader
        page={page}
        read={read}
        title={title}
        factory={factory}
        view={view}
        trouble={trouble}
        asks={asks}
        details={
          factory && view === "place" ? { open: over, button, toggle: () => (over ? close() : setAsked(true)) } : null
        }
        readButton={readButton}
      />
      <div ref={body} className={styles.under}>
        <MotionGroup className={styles.beside} when={[card?.revision, view, over]} page={view}>
          {other ?? (
            <>
              <Overview
                page={page}
                trouble={
                  <>
                    {trouble && <TroubleStrip detail={detail} what={trouble} />}
                    {/* Where the factory can't be reached, Jira is read through it. */}
                    {trouble?.kind !== "offline" && (
                      <JiraStrip
                        read={read}
                        onAgain={() => {
                          triedAgain.current = true;
                          if (key) readAgain(key);
                        }}
                      />
                    )}
                  </>
                }
              />
              {!narrow && <Details page={page} over={false} onClose={close} />}
              {over && (
                <>
                  <div className={styles.away} onClick={close} />
                  <div className={styles.over} {...mo("details", "panel")}>
                    <Details page={page} over onClose={close} />
                  </div>
                </>
              )}
            </>
          )}
        </MotionGroup>
      </div>
    </Frame>
  );
}

function OfTask({ tab }: { tab: TaskTab }) {
  const tx = useTx();
  const name = useTaskName(tab.task);
  const detail = useFactory((s) => s.details.get(tab.task));
  const factory = useFactory((s) => s.factory);
  // A restored tab reads its task again; one opened from the board has it.
  const read = useRead(detail ? null : `${tab.task}`, () => loadTask(tab.task));
  const page = useMemo(() => (detail && factory ? pageOf(detail, factory, null) : null), [detail, factory]);
  if (!detail && read.state === "failed")
    return (
      <div className={styles.lost} role="alert">
        <p>{tx`Can't open ${name}`}</p>
        <small>{read.why}</small>
        <Button onClick={() => void loadTask(tab.task).catch(() => undefined)}>{tx("Try Again")}</Button>
      </div>
    );
  if (!detail || !page) return <Waiting />;
  // Somebody else's pull request to review: its page draws its own header and scrolls by itself.
  if (page.kind === "review" && detail.review)
    return (
      <Frame name={tabKey(tab)} task={tab.task} view={tab.view}>
        <ReviewPage detail={detail} />
      </Frame>
    );
  return <OnePage page={page} detail={detail} tab={tab} />;
}

/** The conversation and the keys go with the task whose tab is in front. */
function useInFront(task: number) {
  const shown = usePaneShown();
  const known = useFactory((s) => !!s.factory);
  useEffect(() => {
    if (!task || !shown || !known) return;
    if (pickedAgent() !== taskRow(task)) pickAgent(taskRow(task), { quiet: true });
  }, [task, shown, known]);
}

export function TaskPage({ input }: { input: EditorInput }) {
  const tab = input.data as TaskTab;
  useInFront(tab.task);
  if (!tab.task && tab.proof)
    return (
      <Frame name={tabKey(tab)} task={0} view={tab.view}>
        <Scroll>
          <ProofPage proof={tab.proof} task={0} />
        </Scroll>
      </Frame>
    );
  return <OfTask tab={tab} />;
}

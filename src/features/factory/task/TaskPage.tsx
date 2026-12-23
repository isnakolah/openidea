/** A task's tab: its header over its overview, one of its views, its live work, its links or a proof. */
import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { Button, isPopupOpen, Spinner } from "@/ui";
import { usePaneShown } from "@/ui/paneShown";
import { pickAgent, pickedAgent, useAgentPlace, type EditorInput } from "@/workbench/contributions";
import { taskRow } from "../place/rows";
import { liveOf } from "../place/views";
import { needsOf } from "../shared/needs";
import { loadTask, useFactory } from "../store";
import { landOn, leaveTask, usePlace } from "./open";
import { Overview } from "./Overview";
import { tabKey, type TaskTab } from "./places";
import { useRead } from "./proof";
import { troubleOf } from "./standing";
import { TaskHeader } from "./TaskHeader";
import { openTaskSubView, useTaskSubViews } from "./taskViews";
import styles from "./task.module.css";

const LinksPage = lazy(() => import("./LinksPage").then((m) => ({ default: m.LinksPage })));
const ReviewPage = lazy(() => import("./ReviewPage").then((m) => ({ default: m.ReviewPage })));
const TicketPage = lazy(() => import("./TicketPage").then((m) => ({ default: m.TicketPage })));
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
function Landing({ tab, frame }: { tab: TaskTab; frame: RefObject<HTMLElement | null> }) {
  const key = tabKey(tab);
  const land = usePlace((s) => s.land === key);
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
function Frame({ tab, children }: { tab: TaskTab; children: ReactNode }) {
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
  // Escape goes one step out: from a view to the overview, from there to the board.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || isPopupOpen()) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    // A popup of the page is drawn elsewhere in the document, and its keys still come by here.
    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target) || e.target.closest(KEEPS_ESCAPE)) return;
    e.preventDefault();
    e.stopPropagation();
    if (tab.task && tab.view !== "place") return void openTaskSubView(tab.task, null);
    leaveTask();
  };
  return (
    <div
      ref={frame}
      className={styles.frame}
      data-factory-task={tab.task}
      data-view={tab.view}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <Suspense fallback={<Waiting />}>
        {children}
        <Landing tab={tab} frame={frame} />
      </Suspense>
    </div>
  );
}

/** What stands under the header. */
function Body({
  tab,
  detail,
  factory,
  ...rest
}: { tab: TaskTab; detail: TaskDetail; factory: FactorySnapshot } & Pick<
  Parameters<typeof Overview>[0],
  "needs" | "asks" | "trouble"
>): ReactNode {
  const view = useTaskSubViews().find((v) => v.id === tab.view);
  if (view) return <Scroll>{view.render({ detail })}</Scroll>;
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
  return <Overview detail={detail} factory={factory} {...rest} />;
}

function OfTask({ tab }: { tab: TaskTab }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(tab.task));
  const factory = useFactory((s) => s.factory);
  // A restored tab reads its task again; one opened from the board has it.
  const read = useRead(detail ? null : `${tab.task}`, () => loadTask(tab.task));
  const needs = useMemo(
    () => (factory && detail ? needsOf(factory, tab.task, detail, tx) : []),
    [factory, detail, tab.task, tx],
  );
  if (!detail && read.state === "failed")
    return (
      <div className={styles.lost} role="alert">
        <p>{tx`Can't open #${tab.task}`}</p>
        <small>{read.why}</small>
        <Button onClick={() => void loadTask(tab.task).catch(() => undefined)}>{tx("Try Again")}</Button>
      </div>
    );
  if (!detail || !factory) return <Waiting />;
  // A Jira ticket the board only shows has the ticket's own page.
  if (detail.card.mirror)
    return (
      <Frame tab={tab}>
        <Scroll>
          <TicketPage detail={detail} />
        </Scroll>
      </Frame>
    );
  // Somebody else's pull request to review: its page draws its own header and scrolls by itself.
  if (detail.review)
    return (
      <Frame tab={tab}>
        <ReviewPage detail={detail} />
      </Frame>
    );
  const trouble = troubleOf(detail, factory);
  const asks = detail.card.state === "needsYou" || needs.some((n) => n.blocking);
  return (
    <Frame tab={tab}>
      <TaskHeader detail={detail} factory={factory} view={tab.view} trouble={trouble} asks={asks} />
      <Body tab={tab} detail={detail} factory={factory} needs={needs} asks={asks} trouble={trouble} />
    </Frame>
  );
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
      <Frame tab={tab}>
        <Scroll>
          <ProofPage proof={tab.proof} task={0} />
        </Scroll>
      </Frame>
    );
  return <OfTask tab={tab} />;
}

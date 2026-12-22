/** What the agents' tab shows of a task: its page, its live work, its changes, its history or a proof. */
import { createElement, lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Button, Spinner } from "@/ui";
import { showAgentView, useAgentPlace, type EditorInput } from "@/workbench/contributions";
import { taskRow } from "../place/rows";
import { liveOf } from "../place/views";
import { loadTask, useFactory } from "../store";
import { landOn, usePlace } from "./open";
import { Overview } from "./Overview";
import { tabKey, type TaskTab } from "./places";
import { useRead } from "./proof";
import styles from "./task.module.css";

const ChangesPage = lazy(() => import("./ChangesPage").then((m) => ({ default: m.ChangesPage })));
const HistoryPage = lazy(() => import("./HistoryPage").then((m) => ({ default: m.HistoryPage })));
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
        <Button size="small" onClick={() => showAgentView(taskRow(task), "overview")}>
          Show How It Stands
        </Button>
      </div>
    );
  return createElement(Live, { session });
}

function Shown({ tab, detail }: { tab: TaskTab; detail: TaskDetail }): ReactNode {
  const factory = useFactory((s) => s.factory);
  switch (tab.view) {
    case "history":
      return <HistoryPage detail={detail} />;
    case "links":
      return <LinksPage detail={detail} />;
    case "changes":
      return <ChangesPage detail={detail} letter={tab.letter} against={tab.against ?? null} grant={tab.grant} />;
    default:
      // A Jira ticket the board only shows has the ticket's own page.
      if (detail.card.mirror) return <TicketPage detail={detail} />;
      if (detail.review) return <ReviewPage detail={detail} />;
      return factory ? <Overview detail={detail} factory={factory} /> : <Waiting />;
  }
}

/** The tab's scrolling page; it takes the keyboard when the task was opened here. */
function Page({ tab, children }: { tab: TaskTab; children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null);
  const key = tabKey(tab);
  const land = usePlace((s) => s.land === key);
  useEffect(() => {
    if (land) landOn(page.current);
  }, [land]);
  useEffect(() => {
    // The editor focuses the tab's wrapper; the page inside is what scrolls.
    const el = page.current;
    const wrapper = el?.closest<HTMLElement>("[data-editor-focus]");
    const onFocus = (e: FocusEvent) => {
      if (e.target === wrapper) el!.focus({ preventScroll: true });
    };
    wrapper?.addEventListener("focus", onFocus);
    return () => wrapper?.removeEventListener("focus", onFocus);
  }, []);
  return (
    <div ref={page} className={styles.page} data-factory-task={tab.task} data-view={tab.view} tabIndex={-1}>
      <Suspense fallback={<Waiting />}>{children}</Suspense>
    </div>
  );
}

export function TaskPage({ input }: { input: EditorInput }) {
  const tab = input.data as TaskTab;
  if (tab.view === "live") return <LivePage task={tab.task} />;
  if (tab.view === "proof" && tab.proof)
    return (
      <Page tab={tab}>
        <ProofPage proof={tab.proof} task={tab.task} />
      </Page>
    );
  return <OfTask tab={tab} />;
}

function OfTask({ tab }: { tab: TaskTab }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(tab.task));
  // A restored tab reads its task again; one opened from the board has it.
  const read = useRead(detail ? null : `${tab.task}`, () => loadTask(tab.task));
  if (!detail)
    return read.state === "failed" ? (
      <div className={styles.lost} role="alert">
        <p>{tx`Can't open #${tab.task}`}</p>
        <small>{read.why}</small>
        <Button onClick={() => void loadTask(tab.task).catch(() => undefined)}>{tx("Try Again")}</Button>
      </div>
    ) : (
      <Waiting />
    );
  return (
    <Page tab={tab}>
      <Shown tab={tab} detail={detail} />
    </Page>
  );
}

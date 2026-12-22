/** The tab of a task: its brief, its candidate, its decision, its result, or why its place can't be shown. */
import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Button, Spinner } from "@/ui";
import type { EditorInput } from "@/workbench/contributions";
import { Note } from "../shared/ui";
import { loadTask, useFactory } from "../store";
import { BriefPage } from "./BriefPage";
import { CandidatePage, ReturnedPage } from "./CandidatePage";
import { BackToWork } from "./parts";
import { DecisionPage } from "./DecisionPage";
import { AwayPage, DonePage } from "./DonePage";
import { landOn, usePlace } from "./open";
import { pageOf, tabKey, type TaskTab } from "./places";
import { useRead } from "./proof";
import styles from "./task.module.css";

const ChangesPage = lazy(() => import("./ChangesPage").then((m) => ({ default: m.ChangesPage })));
const HistoryPage = lazy(() => import("./HistoryPage").then((m) => ({ default: m.HistoryPage })));
const LinksPage = lazy(() => import("./LinksPage").then((m) => ({ default: m.LinksPage })));
const ProofPage = lazy(() => import("./ProofPage").then((m) => ({ default: m.ProofPage })));

const Waiting = () => (
  <div className={styles.waiting}>
    <Spinner size={18} />
  </div>
);

function Shown({ tab, detail }: { tab: TaskTab; detail: TaskDetail }): ReactNode {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const { id } = detail.card;
  switch (tab.view) {
    case "history":
      return <HistoryPage detail={detail} />;
    case "links":
      return <LinksPage detail={detail} />;
    case "changes":
      return <ChangesPage detail={detail} letter={tab.letter} against={tab.against ?? null} grant={tab.grant} />;
    case "candidate":
      return <CandidatePage detail={detail} />;
    default:
      break;
  }
  const branch = factory?.delegation.branch ?? "main";
  switch (pageOf(detail, factory?.host)) {
    case "brief":
      return (
        <>
          <Note tone="info" action={<BackToWork />}>
            {detail.card.state === "planned"
              ? tx`#${id} has not started, so it has no worktree yet. You are still on ${branch}.`
              : detail.card.state === "review"
                ? tx`#${id} waits in its pull request. It lands when the pull request is merged.`
                : tx`#${id} is being built. This is what was agreed.`}
          </Note>
          <BriefPage detail={detail} />
        </>
      );
    case "candidate":
      return <CandidatePage detail={detail} />;
    case "returned":
      return <ReturnedPage detail={detail} />;
    case "decision":
      return <DecisionPage detail={detail} />;
    case "done":
      return (
        <>
          <Note tone="info" action={<BackToWork />}>
            {tx`#${id} is done. This is the version that was accepted. You are still on ${branch}.`}
          </Note>
          <DonePage detail={detail} />
        </>
      );
    case "away":
      return <AwayPage detail={detail} />;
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
  if (tab.view === "proof" && tab.proof)
    return (
      <Page tab={tab}>
        <ProofPage proof={tab.proof} />
      </Page>
    );
  return <OfTask tab={tab} />;
}

function OfTask({ tab }: { tab: TaskTab }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(tab.task));
  // A restored tab reads its task again; one opened from the board has it.
  const read = useRead(detail ? null : `${tab.task}`, () => loadTask(tab.task));
  useEffect(() => {
    if (tab.view !== "place") return;
    // The panel follows the tab: its conversation is this task's.
    useFactory.setState((s) => (s.openTask === tab.task ? s : { openTask: tab.task, following: null }));
  }, [tab.task, tab.view]);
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

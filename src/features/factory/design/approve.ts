/** Several designs approved at once: each page becomes a task, in the order of the list. */
import { tx } from "@/platform/i18n";
import type { DesignBook, DesignPage } from "@/platform/ipc";
import { projectIdentity, useProject } from "@/platform/project";
import { notifications } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { removeTask, upsertTask } from "@/workbench/tasks";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { refreshFactory } from "../store";
import { groupsOn } from "./model";
import { anotherCopy, isApproved, whyNot } from "./standing";
import { loadBook, useDesign } from "./state";

/** As many reasons as a notification has room for. */
const MOST_REASONS = 6;

/** Up to this many are approved without progress in the status bar. */
export const MOST_WITHOUT_PROGRESS = 5;
export const APPROVE_TASK_ID = "factory.design.approve";

/** With several at once nobody is asked about another copy's task: such a page is left for the person to look at. */
const whyLeft = (book: DesignBook, page: DesignPage) =>
  whyNot(book, page) ?? (page.task !== null && page.task.number === null ? anotherCopy() : undefined);

/** The pages of a group that wait for an approval, whether or not they can have it yet. */
export const waiting = (pages: readonly DesignPage[]) => pages.filter((p) => !isApproved(p));

export const canApproveAny = (book: DesignBook, pages: readonly DesignPage[]) =>
  pages.some((p) => whyLeft(book, p) === undefined);

let busy = false;

/** Asks once when it is more than one, then tells how many were approved, and why the others were not. */
export async function approveAll(ids: readonly string[], fromList: boolean): Promise<void> {
  const { book } = useDesign.getState();
  if (!book || busy) return;
  const wanted = new Set(ids);
  const pages = groupsOn(book, "next").flatMap((g) => g.pages.filter((p) => wanted.has(p.id)));
  const reasons = new Map<string, string>();
  for (const page of pages) {
    const why = whyLeft(book, page);
    if (why !== undefined) reasons.set(page.id, why);
  }
  const ready = pages.filter((p) => !reasons.has(p.id));
  const project = () => projectIdentity(useProject.getState().project);
  const here = project();
  busy = true;
  try {
    const agreed =
      ready.length < 2 ||
      (await confirm({
        title: tx("Approve"),
        message: tx`Approve ${ready.length} designs? Each becomes a task on the Work board.`,
        ok: "Approve",
      }));
    if (fromList) useDesign.setState((s) => ({ toList: s.toList + 1 }));
    if (!agreed) return;
    useDesign.setState({ approving: true });
    let done = 0;
    let tried = 0;
    let cancelled = false;
    for (const page of ready) {
      if (cancelled) break;
      // Never into another project that was opened meanwhile.
      if (project() !== here) return;
      tried += 1;
      if (ready.length > MOST_WITHOUT_PROGRESS)
        upsertTask({
          id: APPROVE_TASK_ID,
          title: tx`Approving designs: ${tried} of ${ready.length}`,
          message: null,
          fraction: (tried - 1) / ready.length,
          done: false,
          // The call under way ends; the rest is not sent.
          cancel: () => (cancelled = true),
        });
      try {
        // One after the other: the board has them in the order of the list.
        // oxlint-disable-next-line no-await-in-loop
        await factoryClient().act({ type: "designMakeTask", page: page.id, size: null, again: false });
        done += 1;
      } catch (e) {
        reasons.set(page.id, worded(e instanceof Error ? e.message : String(e)));
      }
    }
    removeTask(APPROVE_TASK_ID);
    if (done) {
      await refreshFactory();
      await loadBook();
    }
    if (project() === here) tell(done, ready.length - tried, pages, reasons);
  } finally {
    removeTask(APPROVE_TASK_ID);
    useDesign.setState({ approving: false });
    busy = false;
  }
}

function tell(done: number, unsent: number, pages: readonly DesignPage[], reasons: ReadonlyMap<string, string>) {
  const left = pages.flatMap((p) => (reasons.has(p.id) ? [`${p.title}: ${reasons.get(p.id)}`] : []));
  const more = left.length - MOST_REASONS;
  const lines = [
    ...(unsent
      ? [
          unsent === 1
            ? tx("1 was not sent, because you cancelled.")
            : tx`${unsent} were not sent, because you cancelled.`,
        ]
      : []),
    ...(left.length
      ? [left.length === 1 ? tx("1 was not:") : tx`${left.length} were not:`, ...left.slice(0, MOST_REASONS)]
      : []),
    ...(more > 0 ? [tx`and ${more} more`] : []),
  ];
  notifications().notify({
    level: "info",
    key: "factory.design.approved",
    title:
      done === 0
        ? tx("No design was approved")
        : done === 1
          ? tx("1 design was approved")
          : tx`${done} designs were approved`,
    body: lines.length ? lines.join("\n") : undefined,
    verbatim: true,
    userInitiated: true,
    system: false,
  });
}

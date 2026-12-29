/** Over every page of a task or a ticket: the way back, where it stands, its name, its views and its files. */
import clsx from "clsx";
import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { useProject } from "@/platform/project";
import { Button, Icon, IconButton, Menu, tooltipAttrs, type MenuItem } from "@/ui";
import { isOpenHere } from "@/workbench/switchCheckout";
import { isFixed } from "../board/model";
import { isFollowable } from "../follow/rows";
import { FollowButton } from "../shared/FollowButton";
import { clock, day, useNow, when } from "../shared/format";
import { nameOf, withoutName } from "../shared/names";
import { StoryMark } from "../shared/StoryMark";
import { StatusChip } from "../shared/TaskStatus";
import { readAgain, type TicketRead } from "./jira";
import { copyMenu, taskMenu, ticketMenu } from "./menu";
import { usePlace } from "./open";
import { jiraUrlOf, keyOf, type PageOf } from "./pageOf";
import { currentCandidate, type TaskView } from "./places";
import { isStuck, stageOf, worksOf, type Trouble } from "./standing";
import { openTaskSubView, subViewTitle, useTaskSubViews } from "./taskViews";
import { agoIn } from "./ticketModel";
import { TicketKey } from "./TicketKey";
import { useFold } from "./useFold";
import { useReadWork, useWork } from "./workSoFar";
import styles from "./TaskHeader.module.css";

/** "14:40", with its day once that is over. */
export const readAt = (ms: number, now: number) => (day(ms) === day(now) ? clock(ms) : when(ms));

/**
 * What goes from a header that is too narrow for it, the first to go first (`useFold`). All of it is in the More menu
 * or in the details; the key, the name, Details and More stay.
 */
const FOLDS = { tree: 1, files: 2, read: 3, follow: 4, views: 5, inJira: 100 };

/** The arrows go along the views, as in any row of tabs; those a narrow page hides are not in it. */
function alongViews(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  if (!step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")].filter(
    (b) => b.checkVisibility?.() !== false,
  );
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  all[(at + step + all.length) % all.length]!.focus();
}

/** The views that have something to show, and the one that is open. */
function useShownViews(detail: TaskDetail, factory: FactorySnapshot, view: TaskView) {
  const views = useTaskSubViews();
  // The number beside "Changes" follows it.
  useWork(detail);
  const tried = !!currentCandidate(detail) && worksOf(detail).some((w) => w.state !== "notRun");
  return views.flatMap((v) => {
    // Nobody checks a quick task.
    if (v.id === "checks" && detail.card.quick) return [];
    const count = v.count?.(detail, factory) ?? null;
    return v.id === view || (count !== null && (v.id !== "checks" || tried)) ? [{ ...v, count }] : [];
  });
}

interface OfTask {
  detail: TaskDetail;
  factory: FactorySnapshot;
  view: TaskView;
}

function Views({ detail, factory, view }: OfTask) {
  const tx = useTx();
  useReadWork(detail);
  const shown = useShownViews(detail, factory, view);
  if (!shown.length) return null;
  return (
    <nav className={styles.views} aria-label={tx("Views of the task")} onKeyDown={alongViews}>
      {shown.map((v, i) => {
        const on = v.id === view;
        const title = subViewTitle(v.id);
        return (
          <button
            key={v.id}
            type="button"
            aria-pressed={on}
            // The last one first; the open one says where the person is.
            data-folds={FOLDS.views + (on ? shown.length : shown.length - 1 - i)}
            onClick={() => void openTaskSubView(detail.card.id, on ? null : v.id)}
            {...tooltipAttrs(on ? tx("Back to the task") : tx`Open ${title}`, undefined, true)}
          >
            {title}
            {v.count !== null && <small className={clsx(v.failed?.(detail) && styles.failed)}>{v.count}</small>}
          </button>
        );
      })}
    </nav>
  );
}

function Worktree({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const from = usePlace((s) => s.from);
  // Read again when the window moves to another checkout.
  useProject((s) => s.project?.root);
  const { workspace, card } = detail;
  if (workspace.state !== "ready" || !workspace.path || card.state === "planned" || card.state === "done") return null;
  const { path } = workspace;
  const name = path.split(/[\\/]/).findLast(Boolean)!;
  const branch = card.pullRequest?.source ?? workspace.branch;
  const tip = branch
    ? tx`This tab works in the task's worktree, ${path}, on ${branch}. Files, changes, runs and the terminal you open here are the task's.`
    : tx`This tab works in the task's worktree, ${path}. Files, changes, runs and the terminal you open here are the task's.`;
  return (
    <>
      <button
        type="button"
        className={styles.tree}
        data-folds={FOLDS.tree}
        aria-haspopup="menu"
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect();
          copyMenu(card.id, { clientX: left, clientY: bottom });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          copyMenu(card.id, e);
        }}
        {...tooltipAttrs(tip, undefined, true)}
      >
        <Icon name="branch" size={14} />
        <span>{name}</span>
      </button>
      {from && isOpenHere(path) && (
        <Button
          data-folds={FOLDS.files}
          size="small"
          variant="ghost"
          onClick={() => void executeAction("factory.task.back", { files: true })}
        >
          Back to Your Files
        </Button>
      )}
    </>
  );
}

function WhenRead({
  ref,
  ticket,
  read: { dossier, failed, reading },
}: {
  ref: RefObject<HTMLButtonElement | null>;
  ticket: string;
  read: TicketRead;
}) {
  const tx = useTx();
  const now = useNow();
  if (!dossier) return null;
  const { readMs } = dossier;
  const text = failed
    ? tx`as read at ${readAt(readMs, now)}`
    : agoIn(readMs, now, {
        fresh: () => tx("read just now"),
        ago: (age) => tx`read ${age} ago`,
        on: (date) => tx`read ${date}`,
      });
  return (
    <button
      ref={ref}
      type="button"
      className={styles.read}
      data-folds={FOLDS.read}
      aria-busy={reading || undefined}
      onClick={() => readAgain(ticket)}
      {...tooltipAttrs("Read Again from Jira")}
    >
      {reading ? tx("reading…") : text}
    </button>
  );
}

/** The three-dot menu. Its items are made when it opens. */
function More({ title, items }: { title: string; items: () => MenuItem[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <IconButton
        ref={button}
        icon="more-horizontal"
        size="large"
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        placement="bottom-end"
        items={open ? items() : []}
        aria-label={tx(title)}
      />
    </>
  );
}

function MoreOfTask({ detail, factory, view, jiraUrl }: OfTask & { jiraUrl: string | null }) {
  // A narrow page has no room for the views: they are here in every width.
  const views = useShownViews(detail, factory, view).map((v): MenuItem => ({
    id: `view:${v.id}`,
    label: subViewTitle(v.id),
    verbatim: true,
    checked: v.id === view,
    hint: v.count ?? undefined,
    run: () => void openTaskSubView(detail.card.id, v.id === view ? null : v.id),
  }));
  return (
    <More
      title="More About This Task"
      items={() => [
        ...views,
        ...(views.length ? [{ kind: "separator" } as const] : []),
        ...taskMenu(detail, factory, jiraUrl),
      ]}
    />
  );
}

export function TaskHeader({
  page,
  read,
  title,
  factory,
  view,
  trouble,
  asks,
  details,
  readButton,
}: {
  page: PageOf;
  /** Its ticket in Jira. */
  read: TicketRead;
  title: string;
  factory: FactorySnapshot | null;
  view: TaskView;
  trouble: Trouble | null;
  asks: boolean;
  /** The details of a narrow page; `null` where there are none. */
  details: { open: boolean; button: RefObject<HTMLButtonElement | null>; toggle: () => void } | null;
  readButton: RefObject<HTMLButtonElement | null>;
}) {
  const tx = useTx();
  const key = keyOf(page);
  const url = jiraUrlOf(page, read.dossier);
  const detail = page.kind === "ticket" ? null : page.detail;
  const mirror = page.kind === "ticket" ? page.card?.mirror : null;
  const status = read.dossier?.issue.status ?? (mirror ? { name: mirror.status, category: mirror.category } : null);
  // A Jira issue goes by its key, also where only the task's record knows it.
  const name = detail && (detail.card.review ? nameOf(detail.card) : (key ?? nameOf(detail.card)));
  // The key or the pull request stands beside it.
  const said = withoutName(name ?? key ?? "", title) || title;
  const header = useRef<HTMLElement>(null);
  useFold(header);
  return (
    <header ref={header} className={styles.header}>
      <IconButton
        icon="chevron-left"
        size="large"
        // The page of a ticket without a card belongs to no task there is a way back from.
        action={page.kind === "ticket" && !page.card ? "factory.board.open" : "factory.task.back"}
        title={view === "place" || !name ? undefined : tx`Back to ${name}`}
      />
      {detail ? (
        <StatusChip
          state={stageOf(detail)}
          needsYou={asks}
          stuck={isStuck(trouble)}
          failed={worksOf(detail).some((w) => w.state === "failed")}
        />
      ) : (
        <StatusChip jira={status} />
      )}
      {detail?.card.kind === "story" && <StoryMark />}
      {key && (detail || title !== key) ? (
        <TicketKey ticket={key} url={url} text={name ?? key} icon />
      ) : (
        name && <span className={styles.id}>{name}</span>
      )}
      <h1 {...tooltipAttrs(said, undefined, true)}>{said}</h1>
      <span className={styles.grow} />
      {detail && factory && <Views detail={detail} factory={factory} view={view} />}
      {detail && <Worktree detail={detail} />}
      {!detail && <WhenRead ref={readButton} ticket={key!} read={read} />}
      {!detail && url && (
        <Button
          data-folds={FOLDS.inJira}
          size="small"
          variant="ghost"
          icon="external-link"
          onClick={() => void openExternalUrl(url)}
        >
          Open in Jira
        </Button>
      )}
      {details && (
        <IconButton
          ref={details.button}
          className={styles.details}
          icon="preview-details"
          size="large"
          title="Details: status, where the work is, Jira, history"
          aria-label={tx("Details")}
          // oxlint-disable-next-line react/refs -- open and toggle are state and a callback; only button is a ref
          pressed={details.open}
          aria-expanded={details.open}
          onClick={details.toggle}
        />
      )}
      {detail && factory && isFollowable(factory, detail.card) && (
        <FollowButton to={{ task: detail.card.id }} called={said} size="large" data-folds={FOLDS.follow} />
      )}
      {page.kind === "ticket" ? (
        <More
          title="More About This Ticket"
          items={() => ticketMenu(page, { title, url, fixed: !factory || isFixed(factory) })}
        />
      ) : (
        factory && <MoreOfTask detail={page.detail} factory={factory} view={view} jiraUrl={url} />
      )}
    </header>
  );
}

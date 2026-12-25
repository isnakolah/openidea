/** The factory in the status bar: a mark and two words; the rest is in the tooltip and one click away. */
import clsx from "clsx";
import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx, type tx as txNow } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { BarButton, Icon, StatusMark, tooltipAttrs } from "@/ui";
import { maybeEditorService, useProjectViewLead } from "@/workbench/contributions";
import { clock } from "../shared/format";
import { openNeed } from "../shared/NeedsBadge";
import { useFactory } from "../store";
import { TASK_KIND } from "../task/places";
import { atWork, leadAway, needYou, needYouText, waitingDecisions, workNow, type Column } from "./model";
import { BOARD } from "./tabs";
import styles from "./status.module.css";

const activeKind = () => maybeEditorService()?.activeInput?.()?.kind ?? null;
const onActiveTab = (listener: () => void) => maybeEditorService()?.onActiveInputChange?.(listener) ?? (() => {});

/** Where what is shown lives, when that is no file: "shop-server › orders", or the task's own worktree. */
export function FactoryCrumbs() {
  const tx = useTx();
  const kind = useSyncExternalStore(onActiveTab, activeKind);
  const project = useProject((s) => s.project);
  const position = useProject((s) => s.settings?.appearance?.navigationBar);
  // Before the start only the connection knows the machine.
  const connected = useRemote((s) => s.session?.host ?? s.lost);
  const machine = useFactory((s) => (s.factory?.host.kind === "server" ? s.factory.host.name : null)) ?? connected;
  const workspace = useFactory((s) => (s.openTask === null ? undefined : s.details.get(s.openTask)?.workspace));
  // The navigation bar follows the project tree while the person is in it, and says the place then.
  const inTree = useProjectViewLead((s) => s.lead !== null);
  if (!project || inTree || (kind !== BOARD && kind !== TASK_KIND)) return null;
  if (position === "top" || position === "hidden") return null;
  const path = kind === TASK_KIND && workspace?.state === "ready" ? workspace.path : null;
  const folders = path ? path.split(/[\\/]/).filter(Boolean).slice(-2) : [project.name];
  const crumbs = machine ? [machine, ...folders] : folders;
  return (
    <span
      className={styles.crumbs}
      role="group"
      aria-label={tx("Breadcrumbs")}
      {...tooltipAttrs(path ?? project.root, undefined, true)}
    >
      {crumbs.map((name, i) => (
        // A machine can be called as the project on it.
        <span key={crumbs.slice(0, i + 1).join("/")}>
          {i > 0 && <Icon name="chevron-right" size={12} />}
          <b>{name}</b>
        </span>
      ))}
    </span>
  );
}

/** What the person should look at; nothing at all while there is nothing. */
export function FactoryAttention() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const unread = useFactory((s) => s.unread);
  const say = (
    title: string,
    detail: string | null,
    tooltip: string,
    action: string | ((anchor: HTMLElement) => void),
    mark: ReactNode,
    tone = styles.warn,
  ) => (
    <BarButton
      className={clsx(styles.attention, tone)}
      tooltip={tooltip}
      aria-haspopup={typeof action === "string" ? undefined : "dialog"}
      onClick={(e: MouseEvent<HTMLButtonElement>) =>
        typeof action === "string" ? void executeAction(action) : action(e.currentTarget)
      }
    >
      {mark}
      <b>{title}</b>
      {detail !== null && <span>{detail}</span>}
    </BarButton>
  );
  if (factory === undefined && unread !== null)
    return say(tx("Factory"), tx("could not be read"), unread, "factory.board.open", <Icon name="warning" size={14} />);
  if (!factory) return null;
  const { host } = factory;
  const needs = needYou(factory).count;
  if (!host.connected)
    return say(
      tx`Lost ${host.name}`,
      tx`as of ${clock(host.asOfMs)}`,
      tx("The factory keeps working there. Open Work to reconnect."),
      "factory.board.open",
      <Icon name="error" size={14} />,
      styles.lost,
    );
  if (leadAway(factory))
    return say(
      tx("Lead not answering"),
      tx("work in progress continues"),
      tx("Nothing new starts until the Lead is back. Click for what you can do."),
      "factory.lead.open",
      <Icon name="hourglass" size={14} />,
    );
  if (needs === 0) return null;
  // A result to look at waits without a question; the Lead's window has it.
  const [oldest] = waitingDecisions(factory);
  return say(
    needYouText(tx, needs),
    null,
    oldest
      ? tx("Show the question. The rest of the team keeps going.")
      : tx("Show it. The rest of the team keeps going."),
    oldest ? (anchor) => openNeed(oldest, anchor) : "factory.lead.open",
    <StatusMark kind="needsYou" />,
  );
}

const IN_COLUMN: Record<Column, (tx: typeof txNow, count: number) => string> = {
  planned: (tx, n) => tx`${n} planned`,
  building: (tx, n) => tx`${n} building`,
  testing: (tx, n) => tx`${n} testing`,
  review: (tx, n) => tx`${n} in review`,
  done: (tx, n) => tx`${n} done`,
};

/** Who is on what, in a number. */
export function FactoryActivity() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  if (!factory) return null;
  // Another tool runs the project: nobody of this factory is at work.
  if (factory.external === "inspect") return null;
  const { total, columns, asking } = workNow(factory);
  const busy = atWork(factory);
  const known = factory.host.connected;
  const text = factory.paused
    ? tx("Factory paused")
    : busy === 0
      ? tx("Team idle")
      : total === 1
        ? tx("1 task")
        : total
          ? tx`${total} tasks`
          : tx("Working");
  const parts = columns.map(([state, n]) => IN_COLUMN[state](tx, n)).join(" · ");
  const now = total ? tx`At work now: ${parts}` : tx("Nobody is on a task now");
  const waits = asking === 0 ? "" : needYouText(tx, asking);
  return (
    <BarButton
      tooltip={
        factory.paused
          ? tx("Nothing new starts, and every step so far is saved. Click to see who does what.")
          : [now, waits].filter(Boolean).join("\n")
      }
      onClick={() => void executeAction("factory.follow.everyone")}
    >
      <span className={styles.activity}>
        <Icon name={factory.paused ? "pause" : "toolwindow-agents"} size={14} />
        {known || busy === 0 ? text : `${text} · ${clock(factory.host.asOfMs)}`}
      </span>
    </BarButton>
  );
}

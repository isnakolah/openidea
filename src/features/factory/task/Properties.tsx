/** Beside a task: where it is, who has it, where its work lives and what it took. */
import clsx from "clsx";
import type { MouseEvent, ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot, JiraIssue, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, tooltipAttrs } from "@/ui";
import { holderOf, isRunning } from "../place/rows";
import { liveOf } from "../place/views";
import { clock, day, duration, money, now, when } from "../shared/format";
import { NeedsYou } from "../shared/NeedsYou";
import type { Need } from "../shared/needs";
import { pullRequestLine } from "../shared/pullRequest";
import { RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { stateWord, TaskRef } from "../shared/ui";
import { flowsFailed, flowsLine } from "./flows";
import { useNextStatus } from "./jira";
import { copyMenu } from "./menu";
import { showTab } from "./open";
import { short, tokensOf, turnsOf } from "./usage";
import { currentCandidate } from "./places";
import { ROLE_WORDS, stageOf, worksOf } from "./standing";
import { openTaskSubView, useTaskSubViews, type TaskSubView } from "./taskViews";
import { sizeOf, useWork } from "./workSoFar";
import styles from "./Properties.module.css";

function Row({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>
        {icon}
        {children}
      </dd>
    </div>
  );
}

function Link({
  run,
  tip,
  mono,
  whole,
  small,
  plain,
  bad,
  children,
}: {
  run: () => void;
  tip?: string;
  mono?: boolean;
  /** Never cut: what stands beside it gives way. */
  whole?: boolean;
  small?: boolean;
  /** Reads as the text it is; what it opens is an extra. */
  plain?: boolean;
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={clsx(
        styles.link,
        mono && styles.mono,
        whole && styles.whole,
        small && styles.small,
        plain && styles.plain,
        bad && styles.bad,
      )}
      onClick={run}
      {...tooltipAttrs(tip, undefined, true)}
    >
      {children}
    </button>
  );
}

/** A branch or a folder: its menu copies it, by either button of the mouse and by the keyboard. */
function Place({ text, tip, task }: { text: string; tip: string; task: number }) {
  const open = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    copyMenu(task, { clientX: left, clientY: bottom });
  };
  return (
    <button
      type="button"
      className={clsx(styles.place, styles.mono)}
      aria-haspopup="menu"
      onClick={open}
      onContextMenu={open}
      {...tooltipAttrs(tip, undefined, true)}
    >
      {text}
    </button>
  );
}

/** "Today, 14:05", "Yesterday 22:05", "20 Dec, 10:41". */
function begun(ms: number, tx: ReturnType<typeof useTx>): string {
  if (day(ms) === day(now())) return tx`Today, ${clock(ms)}`;
  const text = when(ms);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The host says how the checks went in words that end with it. */
function BuildIcon({ checks }: { checks: string }) {
  if (checks.endsWith("passed")) return <Icon name="check" size={14} className={styles.passed} />;
  if (checks.endsWith("failed")) return <Icon name="close" size={14} className={styles.bad} />;
  return <Icon name="run" size={14} className={styles.muted} />;
}

function NowWith({ detail, factory, asks }: { detail: TaskDetail; factory: FactorySnapshot; asks: boolean }) {
  const tx = useTx();
  const { card } = detail;
  const nobody = (text: string) => (
    <>
      <Icon name="api-person" size={14} className={styles.faint} />
      <span className={styles.muted}>{text}</span>
    </>
  );
  if (asks)
    return (
      <>
        <RoleFace role="person" size={16} />
        <span className={styles.warn}>{tx("You, to answer")}</span>
      </>
    );
  if (card.state === "done") return nobody(tx("Nobody, it is done"));
  const holder =
    card.state === "review"
      ? factory.members.find((m) => m.role === "reviewer" && m.task === card.id)
      : isRunning(card)
        ? holderOf(factory, card)
        : undefined;
  if (holder?.task !== card.id) return nobody(card.state === "review" ? tx("Its reviewers") : tx("Nobody yet"));
  const word = tx(ROLE_WORDS[holder.role]);
  return (
    <>
      <RoleFace role={holder.role} size={16} />
      {liveOf(factory, card) ? (
        <Link plain tip={tx("Watch It Live")} run={() => void showTab({ task: card.id, view: "live" }, true)}>
          {word}
        </Link>
      ) : (
        <span>{word}</span>
      )}
    </>
  );
}

export function Properties({
  detail,
  factory,
  issue,
  needs,
  asks,
}: {
  detail: TaskDetail;
  factory: FactorySnapshot;
  issue: JiraIssue | null;
  needs: readonly Need[];
  asks: boolean;
}) {
  const tx = useTx();
  const views = useTaskSubViews();
  const { card, ticket, workspace } = detail;
  const { id } = card;
  const pr = card.pullRequest ?? null;
  const next = useNextStatus(issue, pr);
  const stage = stageOf(detail);
  const failed = worksOf(detail).filter((w) => w.state === "failed").length;
  const passed = worksOf(detail).filter((w) => w.state === "passed").length;
  const total = detail.checks.length;
  const made = currentCandidate(detail);
  const work = useWork(detail);
  const changed = made ?? (work && sizeOf(work));
  const tried = !!made && passed + failed > 0;
  const flows = flowsLine(detail);
  const view = (which: TaskSubView, text: string, bad = false) =>
    views.some((v) => v.id === which) ? (
      <Link bad={bad} run={() => void openTaskSubView(id, which)}>
        {text}
      </Link>
    ) : (
      <span className={bad ? styles.bad : undefined}>{text}</span>
    );
  const ready = workspace.state === "ready" && !!workspace.path;
  const folder = ready ? workspace.path!.split(/[\\/]/).findLast(Boolean)! : null;
  const named = pr?.source ?? workspace.branch;
  // The team's own branch is called what its folder is called, which names it already.
  const branch = named?.split("/").at(-1) === folder ? null : named;
  const started = detail.rounds[0]?.askedMs ?? null;
  const spent = card.costUsd ?? factory.usage.byTask.find((t) => t.task === id)?.usd ?? null;
  const tokens = detail.usage ? tokensOf(turnsOf(detail.usage.sessions)).all : 0;
  const key = ticket?.key ?? card.ticket ?? null;
  const before = card.after.filter((n) => factory.cards.find((c) => c.id === n)?.state !== "done");
  const linked = detail.links.filter((l) => !l.removed).length;
  const threads =
    !pr || pr.threads === 0 ? null : pr.threads === 1 ? tx("open, 1 comment") : tx`open, ${pr.threads} comments`;
  return (
    <aside className={styles.properties} aria-label={tx("Properties")}>
      <NeedsYou needs={needs} />
      <dl>
        <Row label={tx("Status")} icon={<StatusGlyph state={stage} failed={failed > 0} />}>
          <span>{tx(stateWord(stage))}</span>
        </Row>
        <Row label={tx("Now with")}>
          <NowWith detail={detail} factory={factory} asks={asks} />
        </Row>
        {key && (
          <Row label={"Jira"} icon={<Icon name="ticket" size={14} className={styles.info} />}>
            <Link
              mono
              whole
              tip={tx("Opens the ticket")}
              run={() => void executeAction("factory.ticket.open", { key })}
            >
              {key}
            </Link>
            {issue?.status && <small>{issue.status.name}</small>}
          </Row>
        )}
        {next && (
          <Row label="">
            <Link
              small
              tip={
                pr?.state === "merged"
                  ? tx("The pull request is merged. Only you move a ticket in Jira")
                  : tx("The pull request is open. Only you move a ticket in Jira")
              }
              run={() => void executeAction("factory.task.moveTicket", { task: id, to: next })}
            >
              <Icon name="arrow-right" size={12} />
              {tx`Move to ${next}`}
            </Link>
          </Row>
        )}
        {pr && (
          <Row
            label={tx("Pull request")}
            icon={<Icon name="toolwindow-pull-requests" size={14} className={styles.pullRequest} />}
          >
            {pr.url ? (
              <Link mono whole tip={pullRequestLine(pr, tx)} run={() => void openExternalUrl(pr.url!)}>
                {pr.id}
              </Link>
            ) : (
              <span className={clsx(styles.mono, styles.whole)}>{pr.id}</span>
            )}
            <small>
              {pr.state === "merged"
                ? tx("merged")
                : pr.state === "abandoned"
                  ? tx("abandoned")
                  : (threads ?? t("factory.pullRequest.open"))}
            </small>
          </Row>
        )}
        {pr?.checks && (
          <Row label={tx("Build")} icon={<BuildIcon checks={pr.checks} />}>
            <span className={styles.quiet}>{pr.checks}</span>
          </Row>
        )}
        {branch && (
          <Row label={tx("Branch")} icon={<Icon name="branch" size={14} className={styles.muted} />}>
            <Place task={id} text={branch} tip={branch} />
          </Row>
        )}
        {folder && (
          <Row label={tx("Worktree")} icon={<Icon name="folder" size={14} />}>
            <Place
              task={id}
              text={folder}
              tip={named ? tx`The task works in its own worktree, ${workspace.path!}, on ${named}.` : workspace.path!}
            />
          </Row>
        )}
      </dl>
      {(changed || flows) && (
        <dl>
          {changed && (
            <Row label={tx("Changes")}>
              {view(
                "changes",
                changed.files === 1
                  ? tx`1 file, +${changed.added} −${changed.removed}`
                  : tx`${changed.files} files, +${changed.added} −${changed.removed}`,
              )}
            </Row>
          )}
          {tried && (
            <Row label={tx("Checks")}>
              {view(
                "checks",
                failed ? tx`${passed} of ${total} pass, ${failed} failed` : tx`${passed} of ${total} pass`,
                failed > 0,
              )}
            </Row>
          )}
          {flows && <Row label={tx("Flows")}>{view("flows", flows, flowsFailed(detail))}</Row>}
        </dl>
      )}
      <dl>
        <Row label={tx("Started")} icon={<Icon name="clock" size={14} className={styles.muted} />}>
          <span
            className={styles.quiet}
            {...(detail.timeMs !== null && tooltipAttrs(tx`It took ${duration(detail.timeMs)}`, undefined, true))}
          >
            {started === null ? tx("Not yet") : begun(started, tx)}
          </span>
        </Row>
        <Row label={tx("Spent")} icon={<i className={styles.spent} aria-hidden="true" />}>
          <span className={styles.quiet}>
            {tokens > 0 ? tx`${money(spent ?? 0)}, ${short(tokens)} tokens` : money(spent ?? 0)}
          </span>
        </Row>
      </dl>
      {(before.length > 0 || linked > 0) && (
        <dl>
          {before.length > 0 && (
            <Row label={tx("Needs first")}>
              <span className={styles.refs}>
                {before.map((n) => (
                  <TaskRef key={n} id={n} />
                ))}
              </span>
            </Row>
          )}
          {linked > 0 && (
            <Row label={tx("Linked work")}>
              <Link run={() => void executeAction("factory.task.links", { task: id })}>
                {linked === 1 ? tx("1 task") : tx`${linked} tasks`}
              </Link>
            </Row>
          )}
        </dl>
      )}
    </aside>
  );
}

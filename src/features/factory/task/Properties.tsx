/** Beside a task: where it is, who has it, where its work lives and what it took. */
import clsx from "clsx";
import type { MouseEvent, ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, JiraIssue, TaskDetail } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, tooltipAttrs } from "@/ui";
import { holderOf, isRunning } from "../place/rows";
import { liveOf } from "../place/views";
import { duration, money, when } from "../shared/format";
import { NeedsYou } from "../shared/NeedsYou";
import type { Need } from "../shared/needs";
import { pullRequestLine } from "../shared/pullRequest";
import { RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { stateWord, TaskRef } from "../shared/ui";
import { useNextStatus } from "./jira";
import { copyMenu, tryIt } from "./menu";
import { showTab } from "./open";
import { short, tokensOf, turnsOf } from "./usage";
import { currentCandidate } from "./places";
import { ROLE_WORDS, stageOf, worksOf } from "./standing";
import { openTaskSubView, useTaskSubViews, type TaskSubView } from "./taskViews";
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
  bad,
  children,
}: {
  run: () => void;
  tip?: string;
  mono?: boolean;
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={clsx(styles.link, mono && styles.mono, bad && styles.bad)}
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
  if (card.state === "review") return nobody(tx("Its reviewers"));
  const holder = isRunning(card) ? holderOf(factory, card) : undefined;
  if (holder?.task !== card.id) return nobody(tx("Nobody yet"));
  const word = tx(ROLE_WORDS[holder.role]);
  return (
    <>
      <RoleFace role={holder.role} size={16} />
      {liveOf(factory, card) ? (
        <Link tip={tx("Watch It Live")} run={() => void showTab({ task: card.id, view: "live" }, true)}>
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
  const { card, ticket, workspace, landing } = detail;
  const { id } = card;
  const pr = card.pullRequest ?? null;
  const next = useNextStatus(issue, pr);
  const stage = stageOf(detail);
  const failed = worksOf(detail).filter((w) => w.state === "failed").length;
  const passed = worksOf(detail).filter((w) => w.state === "passed").length;
  const tried = passed + failed > 0;
  const total = detail.checks.length;
  const made = currentCandidate(detail);
  const flows = views.find((v) => v.id === "flows");
  const flowCount = flows?.count?.(detail, factory) ?? null;
  const view = (which: TaskSubView, text: string, bad = false) =>
    views.some((v) => v.id === which) ? (
      <Link bad={bad} run={() => void openTaskSubView(id, which)}>
        {text}
      </Link>
    ) : (
      <span className={bad ? styles.bad : undefined}>{text}</span>
    );
  const ready = workspace.state === "ready" && !!workspace.path;
  const branch = pr?.source ?? workspace.branch;
  const started = detail.rounds[0]?.askedMs ?? null;
  const spent = card.costUsd ?? factory.usage.byTask.find((t) => t.task === id)?.usd ?? null;
  const tokens = detail.usage ? tokensOf(turnsOf(detail.usage.sessions)).all : 0;
  const key = ticket?.key ?? card.ticket ?? null;
  const ticketUrl = issue?.url ?? ticket?.url ?? null;
  const version = landing?.version ?? card.version;
  const before = card.after.filter((n) => factory.cards.find((c) => c.id === n)?.state !== "done");
  const after = factory.cards.filter((c) => c.after.includes(id) && c.state !== "done").map((c) => c.id);
  const linked = detail.links.filter((l) => !l.removed).length;
  const it = tryIt(detail);
  const refs = (ids: readonly number[]) => (
    <span className={styles.refs}>
      {ids.map((n) => (
        <TaskRef key={n} id={n} />
      ))}
    </span>
  );
  const threads =
    !pr || pr.threads === 0 ? null : pr.threads === 1 ? tx("open, 1 comment") : tx`open, ${pr.threads} comments`;
  return (
    <aside className={styles.properties} aria-label={tx("Properties")}>
      <NeedsYou needs={needs} />
      <dl>
        <Row label={tx("Status")} icon={<StatusGlyph state={stage} />}>
          <span>{tx(stateWord(stage))}</span>
        </Row>
        <Row label={tx("Now with")}>
          <NowWith detail={detail} factory={factory} asks={asks} />
        </Row>
        {key && (
          <Row label={"Jira"} icon={<Icon name="issue-open" size={14} className={styles.info} />}>
            {ticketUrl ? (
              <Link mono tip={tx("Opens the ticket")} run={() => void openExternalUrl(ticketUrl)}>
                {key}
              </Link>
            ) : (
              <span className={styles.mono}>{key}</span>
            )}
            {issue?.status && <small>{issue.status.name}</small>}
          </Row>
        )}
        {next && (
          <Row label="">
            <Link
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
            icon={
              <Icon
                name={pr.state === "merged" ? "github-pr-merged" : "github-pr-open"}
                size={14}
                className={styles.muted}
              />
            }
          >
            {pr.url ? (
              <Link mono tip={pullRequestLine(pr, tx)} run={() => void openExternalUrl(pr.url!)}>
                {pr.id}
              </Link>
            ) : (
              <span className={styles.mono}>{pr.id}</span>
            )}
            <small>
              {pr.state === "merged"
                ? tx("merged")
                : pr.state === "abandoned"
                  ? tx("abandoned")
                  : (threads ?? tx("open"))}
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
        {ready && (
          <Row label={tx("Worktree")} icon={<Icon name="folder" size={14} />}>
            <Place task={id} text={workspace.path!.split(/[\\/]/).findLast(Boolean)!} tip={workspace.path!} />
          </Row>
        )}
        {it && (
          <Row label={tx("Try it")} icon={<Icon name="run" size={14} className={styles.muted} />}>
            <Link run={it.run}>{tx(it.label)}</Link>
          </Row>
        )}
      </dl>
      {(made || tried || flowCount) && (
        <dl>
          {made && (
            <Row label={tx("Changes")}>
              {view(
                "changes",
                made.files === 1
                  ? tx`1 file, +${made.added} −${made.removed}`
                  : tx`${made.files} files, +${made.added} −${made.removed}`,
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
          {flowCount && <Row label={tx("Flows")}>{view("flows", flowCount, flows?.failed?.(detail))}</Row>}
        </dl>
      )}
      <dl>
        <Row label={tx("Started")} icon={<Icon name="clock" size={14} className={styles.muted} />}>
          <span className={styles.quiet}>{started === null ? tx("Not yet") : when(started)}</span>
        </Row>
        {detail.timeMs !== null && <Row label={tx("Took")}>{duration(detail.timeMs)}</Row>}
        <Row label={tx("Spent")}>
          <span className={styles.quiet}>
            {tokens > 0 ? tx`${money(spent ?? 0)}, ${short(tokens)} tokens` : money(spent ?? 0)}
          </span>
        </Row>
      </dl>
      {(version !== null || before.length > 0 || after.length > 0 || linked > 0) && (
        <dl>
          {version !== null && <Row label={tx("Version")}>{version}</Row>}
          {before.length > 0 && <Row label={tx("Needs first")}>{refs(before)}</Row>}
          {after.length > 0 && (
            <Row label={card.state === "done" ? tx("Makes room for") : tx("Waiting for it")}>{refs(after)}</Row>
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

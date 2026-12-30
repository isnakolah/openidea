/** Beside a page: who has the task, where its work is, what Jira says of it, its links and its history. */
import clsx from "clsx";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx, type tx as Tx } from "@/platform/i18n";
import type {
  FactorySnapshot,
  JiraDossier,
  JiraIssue,
  JiraStatus,
  JiraUser,
  MirrorPullRequest,
  OwnWork,
  TaskCard,
  TaskDetail,
  TaskStory,
  TicketWork,
  WorkHost,
  WorkPullRequest,
} from "@/platform/ipc";
import { jiraStage } from "@/platform/jiraStatus";
import { openExternalUrl } from "@/platform/openUrl";
import {
  CountText,
  Icon,
  IconButton,
  Menu,
  MotionGroup,
  Popup,
  mo,
  STATUS_ICONS,
  tooltipAttrs,
  type IconName,
  type StatusKind,
} from "@/ui";
import { useDeliveryRows } from "../azure/band/deliveryRows";
import { isFixed, landsHere, landsIn } from "../board/model";
import { isKept, quickAsk } from "../board/quickRun";
import { isFollowable } from "../follow/rows";
import { holderOf, isRunning } from "../place/rows";
import { follow } from "../shared/FollowButton";
import { begun, clock, clockOrDay, daysAgo, duration, money, useNow, when, whenShort } from "../shared/format";
import { nameOf, taskTitle, titleBeside, withoutName } from "../shared/names";
import { NeedsYou } from "../shared/NeedsYou";
import { needsOf, type Need } from "../shared/needs";
import { approvalsMissing, buildOf, buildWords, pullRequestLine, pullRequestState } from "../shared/pullRequest";
import { PersonFace, RoleFace } from "../shared/RoleFace";
import { isStory, StoryMark } from "../shared/StoryMark";
import { JiraStatus as JiraStatusMark, TaskStatus } from "../shared/TaskStatus";
import { isUnplaced, repositoriesOf, repositoryId } from "../shared/repository";
import { taskOfTicket, ticketOf } from "../shared/ticketSummary";
import { nameOfWork, openWork, takeOff, takeOffLabel, workOn } from "../shared/ticketWork";
import { TaskRef, voiceOf } from "../shared/ui";
import { useFactory } from "../store";
import { placesOf, showTab as showActivity, writeToJira } from "./activityState";
import { sheetLine } from "./commit/sheet";
import { flowsFailed, flowsLine, flowsOf } from "./flows";
import { FoundWork, type FoundItem, type FoundKind } from "./FoundWork";
import { historyLines, type HistoryLine } from "./historyLines";
import { HistoryWords } from "./HistoryWords";
import { holdOnClick } from "./holdPlace";
import { knownTicket, useDossier, useNextStatus } from "./jira";
import { rememberMe, useJiraHistory, useJiraHistoryState } from "./jiraHistory";
import { copyMenu } from "./menu";
import { MiddleCut } from "./MiddleCut";
import { openTask } from "./open";
import { cardOf, idOf, jiraUrlOf, keyOf, type PageOf } from "./pageOf";
import { chooseFor } from "./firstWork/choose";
import { canMove } from "./firstWork/model";
import { isPart, parentOf, partsOf } from "./parts/model";
import { currentCandidate } from "./places";
import { ROLE_WORDS, stageOf, worksOf } from "./standing";
import { historyOf } from "./stream";
import { openTaskSubView, useTaskSubViews, type TaskSubView, type TaskSubViewAt } from "./taskViews";
import { moveTicketTo, openEndpoint, openProjectFile, openTicket, ticketTitle } from "./ticket";
import { ago, jiraTime, relationOf } from "./ticketModel";
import { short, tokensOf, turnsOf } from "./usage";
import { changeOf, useWork } from "./workSoFar";
import { readWorkAgain, useWorkHistory, useWorkLines } from "./workHistory";
import styles from "./Details.module.css";

/** So many lines of the history stand here; the activity has them all. */
const LAST = 5;
/** A product's name; not text to translate. */
const CONFLUENCE = "Confluence";

/** Done, went wrong, somebody or something is waited for, the person is, or nothing yet. */
type Mark = "ok" | "bad" | "now" | "you" | "none";

/** An icon's name; not text to translate. */
const DONE: IconName = "check";

const MARKS: Record<Mark, IconName> = {
  ok: DONE,
  bad: "close",
  now: "hourglass",
  you: "bell",
  none: "step-pending",
};

function Heading({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className={styles.heading}>
      <h2>{children}</h2>
      {right}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Link({
  run,
  tip,
  label,
  className,
  children,
}: {
  run: () => void;
  tip?: string | undefined;
  /** What it does, where its words alone do not say it. */
  label?: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={clsx(styles.link, className)}
      aria-label={label}
      onClick={run}
      {...tooltipAttrs(tip, undefined, true)}
    >
      {children}
    </button>
  );
}

const Muted = ({ icon }: { icon: IconName }) => <Icon name={icon} size={14} className={styles.muted} />;

// ------------------------------------------------------------------------------------ status

function NowWith({ detail, factory, asks }: { detail: TaskDetail; factory: FactorySnapshot; asks: boolean }) {
  const tx = useTx();
  const { card } = detail;
  const nobody = (text: string) => (
    <>
      <Icon name="api-person" size={14} className={styles.faint} />
      <span className={styles.muted}>
        <CountText value={text} />
      </span>
    </>
  );
  if (asks)
    return (
      <>
        <RoleFace role="person" size={16} />
        <span className={styles.warn}>
          <CountText value={tx("You, to answer")} />
        </span>
      </>
    );
  if (card.state === "done") return nobody(tx("Nobody, it is done"));
  if (partsOf(card)) return nobody(tx("In its sub-tasks"));
  // Between the Builder and the Tester the Committer has it.
  const sorts = factory.members.find((m) => m.role === "committer" && m.task === card.id && m.state === "working");
  const holder =
    sorts ??
    (card.state === "review"
      ? factory.members.find((m) => m.role === "reviewer" && m.task === card.id)
      : isRunning(card)
        ? holderOf(factory, card)
        : undefined);
  if (holder?.task !== card.id) return nobody(card.state === "review" ? tx("Its reviewers") : tx("Nobody yet"));
  const word = <CountText value={tx(ROLE_WORDS[holder.role])} />;
  return (
    <>
      <RoleFace role={holder.role} size={16} />
      {isFollowable(factory, card) ? (
        <Link className={styles.plain} tip={tx("Follow")} run={() => follow({ task: card.id })}>
          {word}
        </Link>
      ) : (
        <span>{word}</span>
      )}
    </>
  );
}

/** How many things wait for the person, when the page itself can show only one of them. */
function Waiting({ needs }: { needs: readonly Need[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const label = t("factory.details.waiting", { count: needs.length });
  // The list goes first, so what it opens stands at the count.
  const listed = needs.map((need) => ({
    ...need,
    run: () => {
      setOpen(false);
      if (button) need.run(button);
    },
  }));
  return (
    <>
      <button
        ref={setButton}
        type="button"
        className={styles.waiting}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(label, undefined, true)}
      >
        <Icon name="bell" size={12} />
        <CountText value={needs.length} />
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        placement="bottom-end"
        role="dialog"
        aria-label={tx("Needs you")}
        trapFocus
        className={styles.needs}
      >
        <NeedsYou needs={listed} />
      </Popup>
    </>
  );
}

function Standing({
  detail,
  factory,
  needs,
}: {
  detail: TaskDetail;
  factory: FactorySnapshot;
  needs: readonly Need[];
}) {
  const tx = useTx();
  const stage = stageOf(detail);
  const failed = worksOf(detail).some((w) => w.state === "failed");
  const parent = isPart(detail.card) ? parentOf(detail.card, factory) : null;
  return (
    <dl className={styles.group}>
      {parent && (
        <Row label={tx("Sub-task of")}>
          <Link
            className={styles.above}
            tip={taskTitle(parent)}
            run={() => void executeAction("factory.task.open", { task: parent.id })}
          >
            <Icon name="sub-task" size={14} />
            <span className={styles.key}>{nameOf(parent)}</span>
            <span className={styles.title}>{titleBeside(parent)}</span>
          </Link>
        </Row>
      )}
      <Row label={tx("Status")}>
        <TaskStatus state={stage} failed={failed} rolls className={styles.status} />
        {needs.length > 1 && <Waiting needs={needs} />}
      </Row>
      <Row label={tx("Now with")}>
        <NowWith
          detail={detail}
          factory={factory}
          asks={detail.card.state === "needsYou" || needs.some((n) => n.kind === "question" && n.blocking)}
        />
      </Row>
    </dl>
  );
}

// ------------------------------------------------------------------------------------ the work

interface WorkRow {
  text: string;
  run?: (() => void) | undefined;
  tip?: string | undefined;
  id: string;
  label: string;
  mark: Mark;
  /** A name of Git's, as it is written. */
  code?: boolean;
  /** Its menu changes it, so it looks like what can be pressed. */
  choice?: boolean;
  /** What stands beside it. */
  more?: string;
  menu?: ((button: HTMLElement) => void) | undefined;
}

function Work({ row }: { row: WorkRow }) {
  const { id, label, mark, text, run, tip, code, choice, more, menu } = row;
  const look = clsx(code && styles.code, mark === "bad" && styles.bad, mark === "none" && !choice && styles.muted);
  const words = code ? <MiddleCut text={text} /> : <CountText value={text} />;
  return (
    <li className={styles.work} data-work={id} data-mark={mark} {...mo(`details:work:${id}`, "row")}>
      <span
        className={clsx(styles.mark, styles[mark])}
        aria-hidden="true"
        {...mo(`details:mark:${id}`, undefined, { value: mark })}
      >
        <Icon name={MARKS[mark]} size={14} />
      </span>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>
        <span className={styles.line}>
          {menu ? (
            <button
              type="button"
              className={clsx(styles.link, !choice && styles.plain, look)}
              aria-haspopup="menu"
              aria-label={choice ? `${label}: ${text}` : undefined}
              onClick={(e) => menu(e.currentTarget)}
              onContextMenu={(e) => {
                e.preventDefault();
                menu(e.currentTarget);
              }}
              {...tooltipAttrs(tip, undefined, true)}
            >
              {words}
            </button>
          ) : run ? (
            <Link run={run} tip={tip} className={look}>
              {words}
            </Link>
          ) : (
            <span className={look} {...tooltipAttrs(tip, undefined, true)}>
              {words}
            </span>
          )}
          {more && <span className={styles.beside}>{more}</span>}
        </span>
      </span>
    </li>
  );
}

const url = (address: string | null | undefined) =>
  address ? { run: () => void openExternalUrl(address) } : undefined;

/** How many tests failed, of how many, when the whole suite last stopped a quick task: only its question has it. */
function suiteFailed({ card, decisions }: TaskDetail): [failed: number, total: number] | null {
  const asked = decisions.find((d) => d.state === "waiting" && quickAsk(d, card) === "suite");
  const said = asked && /^(\d+) of (\d+) tests? fails? /.exec(asked.question);
  return said ? [Number(said[1]), Number(said[2])] : null;
}

/**
 * The rows of a task's work, every one of them at every stage, so that nothing jumps when it gets there. One that is
 * merged here never has a pull request, and no row for it.
 */
function useWorkRows(detail: TaskDetail, needs: readonly Need[], factory: FactorySnapshot): WorkRow[] {
  const tx = useTx();
  const views = useTaskSubViews();
  const soFar = useWork(detail);
  const delivered = useDeliveryRows(detail.card);
  const { card, workspace, landing, sheet } = detail;
  const { id } = card;
  const pr = card.pullRequest ?? null;
  const done = card.state === "done";
  const merges = landsHere(card, factory);
  const opens = (view: TaskSubView, at?: TaskSubViewAt) =>
    views.some((v) => v.id === view) ? { run: () => void openTaskSubView(id, view, at) } : undefined;
  const nothing = (text: string): Pick<WorkRow, "mark" | "text"> => ({ mark: "none", text: done ? tx("None") : text });

  const branch = pr?.source ?? workspace.branch;
  const made = currentCandidate(detail);
  const changed = changeOf(detail, soFar);

  const commits = (): Omit<WorkRow, "id" | "label"> => {
    const line = sheetLine(sheet);
    if (line && sheet) {
      const waits = sheet.state === "asks" || sheet.state === "heldBack";
      const busy = sheet.state === "sorting" || sheet.adding.length > 0;
      return {
        mark: waits ? "you" : busy ? "now" : sheet.commits.length ? "ok" : "none",
        text: line.text,
        tip: line.text,
        ...opens("changes", line.open === null ? undefined : { path: line.open }),
      };
    }
    // A try from before commits were sorted is one commit.
    if (made?.commit)
      return {
        mark: "ok",
        text: made.commit.slice(0, 7),
        code: true,
        run: () => void executeAction("vcs.showCommit", made.commit),
      };
    return nothing(tx("None yet"));
  };

  const checks = (): Omit<WorkRow, "id" | "label"> => {
    const works = worksOf(detail);
    const total = works.length;
    const failed = works.filter((w) => w.state === "failed").length;
    const passed = works.filter((w) => w.state === "passed").length;
    if (total === 0) return nothing(tx("None yet"));
    if (passed + failed > 0)
      return {
        mark: failed ? "bad" : passed === total ? "ok" : card.state === "testing" ? "now" : "none",
        text: failed ? tx`${passed} of ${total} pass, ${failed} failed` : tx`${passed} of ${total} pass`,
        ...opens("checks"),
      };
    if (card.state === "testing") return { mark: "now", text: tx`0 of ${total} run`, ...opens("checks") };
    return { ...nothing(tx("Not run yet")), ...opens("checks") };
  };

  const flows = (): Omit<WorkRow, "id" | "label"> => {
    const line = flowsLine(detail);
    const ran = flowsOf(detail)
      .flatMap((f) => f.steps)
      .filter((s) => s.state !== "notRun");
    if (line === null) return nothing(tx("Not run yet"));
    if (ran.length === 0) return { ...nothing(tx("Not run yet")), ...opens("flows") };
    const all = flowsOf(detail).every((f) => f.steps.every((s) => s.state === "passed"));
    return { mark: flowsFailed(detail) ? "bad" : all ? "ok" : "now", text: line, ...opens("flows") };
  };

  const pullRequest = (): Omit<WorkRow, "id" | "label"> => {
    if (!pr) return nothing(tx("Not open yet"));
    const ready = approvalsMissing(pr) === 0 && pr.threads === 0;
    return {
      mark:
        pr.state === "merged"
          ? "ok"
          : pr.state === "abandoned"
            ? "none"
            : pr.rejections > 0
              ? "bad"
              : ready
                ? "ok"
                : "now",
      text: String(pr.id),
      tip: [pullRequestLine(pr, tx), pr.title].filter(Boolean).join("\n"),
      // In one line only how it was voted; its comments are in the tooltip and in the activity.
      more: pullRequestState({ ...pr, threads: 0, approvals: pr.state === "merged" ? 0 : pr.approvals }, tx),
      ...url(pr.url),
    };
  };

  const failsText = (failed: number, total: number) =>
    failed === 1 ? tx`1 of ${total} fails` : tx`${failed} of ${total} fail`;

  const build = (): Omit<WorkRow, "id" | "label"> => {
    if (merges) {
      if (isKept(card)) {
        const suite = card.quick?.suite;
        const said = !suite
          ? tx("Running")
          : suite.total === null
            ? tx`Running: ${suite.done} so far`
            : tx`Running: ${suite.done} of ${suite.total}`;
        return { mark: "now", text: said };
      }
      // The build and the tests run in a copy of the merge, before the branch moves. Only the tests are on record.
      const stopped = suiteFailed(detail);
      if (stopped) return { mark: "bad", text: failsText(...stopped) };
      if (!landing || !done) return nothing(tx("Runs before it lands"));
      const { suitePassed: passed, suiteTotal: total } = landing;
      if (total === null || passed === null) return nothing("");
      return passed === total
        ? { mark: "ok", text: tx`${passed} pass` }
        : { mark: "none", text: failsText(total - passed, total) };
    }
    const text = pr && buildWords(pr, tx);
    if (!pr) return nothing(tx("Runs with the pull request"));
    if (!text) return nothing(tx("Not run yet"));
    const state = buildOf(pr);
    return { mark: state === "passed" ? "ok" : state === "failed" ? "bad" : "now", text, ...url(pr.buildUrl) };
  };

  const merged = (): Omit<WorkRow, "id" | "label"> => {
    if (landing && merges) return { mark: "ok", text: tx`Version ${landing.version}` };
    if (landing) return { mark: "ok", text: tx`Into ${landing.branch}, version ${landing.version}` };
    if (pr?.state === "merged") return { mark: "ok", text: tx`Into ${pr.target}` };
    if (done) return nothing("");
    if (card.startsOver)
      return { mark: "now", text: tx`Starts over from ${factory.delegation.branch} when the turn ends` };
    if (needs.some((n) => n.kind === "question" && n.blocking))
      return { mark: "you", text: tx("Waits for your answer") };
    if (pr?.state !== "open") return nothing(tx("Not yet"));
    const missing = approvalsMissing(pr);
    if (missing) return { mark: "now", text: t("factory.details.waitsForApprovals", { count: missing }) };
    if (buildOf(pr) === "running") return { mark: "now", text: tx("Waits for the build") };
    return nothing(tx("Not yet"));
  };

  /** None while home is alone. */
  const repository = (): WorkRow[] => {
    const all = repositoriesOf(factory);
    if (!all.length) return [];
    const at = repositoryId(card);
    const none = isUnplaced(card);
    const text = none ? tx("Not chosen yet") : (all.find((r) => r.id === at)?.name ?? at);
    const row = { id: "repository", label: tx("Repository"), text };
    if (!canMove(detail) || isFixed(factory)) return [{ ...row, mark: canMove(detail) ? "none" : "ok" }];
    return [
      {
        ...row,
        mark: none ? "you" : "none",
        choice: true,
        tip: tx("Choose the Repository"),
        menu: (button) => chooseFor(card, factory, button),
      },
    ];
  };

  const place = workspace.state === "ready" && branch ? workspace.path : null;
  return [
    ...repository(),
    {
      id: "branch",
      label: tx("Branch"),
      ...(branch
        ? {
            mark: "ok" as const,
            text: branch,
            code: true,
            ...(merges && done && landing
              ? { tip: tx`Merged into ${landing.branch}. The branch is deleted once nothing uses it.` }
              : {
                  tip: place ? tx`The task works in its own worktree, ${place}, on ${branch}.` : branch,
                  menu: (button: HTMLElement) => {
                    const { left, bottom } = button.getBoundingClientRect();
                    copyMenu(id, { clientX: left, clientY: bottom });
                  },
                }),
          }
        : nothing(tx("Not created yet"))),
    },
    {
      id: "changes",
      label: tx("Changes"),
      ...(changed && changed.files > 0
        ? {
            mark: made && sheet?.state !== "sorting" ? ("ok" as const) : ("now" as const),
            text:
              changed.files === 1
                ? tx`1 file, +${changed.added} −${changed.removed}`
                : tx`${changed.files} files, +${changed.added} −${changed.removed}`,
            ...opens("changes"),
          }
        : nothing(tx("None yet"))),
    },
    { id: "commits", label: tx("Commits"), ...commits() },
    // Nobody checks a quick task.
    ...(card.quick
      ? []
      : [
          { id: "checks", label: tx("Checks"), ...checks() },
          { id: "flows", label: tx("Flows"), ...flows() },
        ]),
    ...(merges ? [] : [{ id: "pullRequest", label: tx("Pull request"), ...pullRequest() }]),
    { id: "build", label: merges ? tx("Whole suite") : tx("Build"), ...build() },
    {
      id: "merged",
      label: merges ? tx`In ${landing?.branch ?? landsIn(card, factory)}` : tx("Merged"),
      ...merged(),
    },
    ...delivered,
  ];
}

/** A task with sub-tasks has no branch, checks or pull request of its own. */
/** `designs`: they are the parts of a story, not work in several repositories. */
function PartsWork({ total, designs }: { total: number; designs: boolean }) {
  const tx = useTx();
  return (
    <section aria-label={tx("Where the work is")}>
      <Heading>{tx("Where the work is")}</Heading>
      <p className={styles.said}>
        {total === 1
          ? tx("In its sub-task.")
          : designs
            ? tx`In its ${total} sub-tasks.`
            : tx`In its ${total} sub-tasks, one repository each.`}
      </p>
    </section>
  );
}

function TaskWork({
  detail,
  needs,
  factory,
}: {
  detail: TaskDetail;
  needs: readonly Need[];
  factory: FactorySnapshot;
}) {
  const tx = useTx();
  const rows = useWorkRows(detail, needs, factory);
  return (
    <section aria-label={tx("Where the work is")}>
      <Heading>{tx("Where the work is")}</Heading>
      <ul className={styles.list}>
        {rows.map((row) => (
          <Work key={row.id} row={row} />
        ))}
      </ul>
    </section>
  );
}

const REQUEST: Partial<Record<NonNullable<TicketWork["state"]>, [word: string, mark: StatusKind]>> = {
  open: ["Open", "review"],
  draft: ["Draft", "progress"],
  merged: ["Merged", "done"],
  abandoned: ["Abandoned", "neutral"],
};

type PullFacts = Pick<MirrorPullRequest, "source" | "target" | "approvals"> & { host?: WorkHost; atMs?: number };

/** What was linked to a ticket, as an item of its kind. `pr`: what is known of it as a pull request. */
function foundItem(w: TicketWork, tx: typeof Tx, pr?: PullFacts): FoundItem {
  const why = tx(w.why);
  const request = w.kind === "pullRequest" && w.state ? REQUEST[w.state] : undefined;
  // GitHub has no other word for one that was given up.
  const closed = w.state === "abandoned" && pr?.host === "gitHub";
  const count = t("factory.ticketWork.commits", { count: w.count });
  return {
    id: w.id,
    name: w.kind === "commits" ? count : nameOfWork(w),
    ...(w.kind === "conversation" && { alone: tx("1 conversation") }),
    ...(w.kind === "pullRequest" && { alone: tx`Pull request ${w.target}` }),
    state: request
      ? { word: closed ? tx("Closed") : tx(request[0]), mark: request[1] }
      : w.state === "working"
        ? { word: tx("Working"), mark: "progress" }
        : undefined,
    tip: [
      nameOfWork(w),
      w.who && w.outside
        ? tx`${w.who} outside the IDE, ${when(w.atMs)}`
        : [w.who, w.atMs > 0 && when(w.atMs)].filter(Boolean).join(", "),
      pr && `${pr.source} → ${pr.target}`,
      !!pr?.approvals && t("factory.details.approvals", { count: pr.approvals }),
      why && tx`Linked because ${why}`,
    ]
      .filter(Boolean)
      .join("\n"),
    beside: w.kind === "conversation" && w.atMs > 0 ? clockOrDay(w.atMs) : undefined,
    atMs: w.atMs,
    count: w.count,
    ...((w.kind !== "pullRequest" || w.url) && { run: () => openWork(w) }),
  };
}

/** A pull request the board knows of that nobody linked: it stays as long as it names the ticket. */
const mirrored = (pr: MirrorPullRequest & PullFacts): TicketWork => ({
  kind: "pullRequest",
  id: `mirror:${pr.id}`,
  target: String(pr.id),
  title: pr.title,
  who: null,
  provider: null,
  outside: false,
  branch: pr.source,
  worktree: null,
  url: pr.url,
  state: pr.status === "completed" ? "merged" : pr.status === "abandoned" ? "abandoned" : pr.draft ? "draft" : "open",
  count: 1,
  atMs: pr.atMs ?? 0,
  why: "",
  change: null,
});

/** The same for one that only its history knows: an old one, or one on GitHub. */
const remembered = ({ pr, host, votes }: WorkPullRequest): MirrorPullRequest & PullFacts => ({
  host,
  atMs: jiraTime(pr.closedAt ?? pr.createdAt) ?? 0,
  id: pr.id,
  title: pr.title,
  url: pr.webUrl,
  status: pr.status,
  draft: pr.isDraft,
  source: pr.sourceBranch,
  target: pr.targetBranch,
  // The last word of each.
  approvals: [...new Map(votes.map((v) => [v.who, v.vote])).values()].filter((vote) => vote > 0).length,
});

/** What was found for a ticket nobody on the team works on. */
function TicketFound({ ticket, card, factory }: { ticket: string; card: TaskCard | null; factory: FactorySnapshot }) {
  const tx = useTx();
  const section = useRef<HTMLElement>(null);
  const goTo = useRef<number | null>(null);
  const linked = taskOfTicket(factory, ticket);
  const known = workOn(factory, ticket);
  const history = useWorkHistory(ticket);
  /** Taken off here, and in what was read before that. */
  const [off, setOff] = useState<readonly string[]>([]);
  const onBoard = card?.mirror?.pullRequests ?? [];
  const pulls: (MirrorPullRequest & PullFacts)[] = [
    ...onBoard,
    ...(history?.pullRequests ?? [])
      .filter((p) => !onBoard.some((b) => b.id === p.pr.id) && !off.includes(String(p.pr.id)))
      .map(remembered),
  ];
  const requests = pulls.filter(
    (pr) => !known.some((w) => w.kind === "pullRequest" && (w.target === String(pr.id) || w.url === pr.url)),
  );
  const work = [...known, ...requests.map(mirrored)];
  const mine = card?.mirror?.kind === "assigned";

  // Its history leaves out what was taken off, and has it again after Undo.
  const linkedPulls = known.flatMap((w) => (w.kind === "pullRequest" ? [w.target] : [])).join(" ");
  const readFor = useRef(linkedPulls);
  useEffect(() => {
    if (readFor.current === linkedPulls) return;
    readFor.current = linkedPulls;
    readWorkAgain(ticket);
  }, [linkedPulls, ticket]);

  // The × that was pressed went away with its row, and the keyboard with it.
  const ids = known.map((w) => w.id).join("\n");
  useLayoutEffect(() => {
    const at = goTo.current;
    const root = section.current;
    if (at === null || !root) return;
    goTo.current = null;
    const { activeElement, body } = root.ownerDocument;
    if (activeElement && activeElement !== body) return;
    // In the list it was pressed in, while there is one.
    const list = root.ownerDocument.querySelector("[data-work-list]") ?? root;
    const left = list.querySelectorAll<HTMLElement>("[data-off]");
    (left[Math.min(at, left.length - 1)] ?? root).focus({ preventScroll: true });
  }, [ids]);

  const remove = async (w: TicketWork) => {
    const pressed = document.activeElement?.closest("[data-off]");
    const list = pressed?.closest("[data-work-list]") ?? section.current;
    goTo.current = Math.max(0, pressed && list ? [...list.querySelectorAll("[data-off]")].indexOf(pressed) : 0);
    if (!card) return;
    if (!(await takeOff(w, ticket, card.id))) goTo.current = null;
    else if (w.kind === "pullRequest") setOff((all) => [...all, w.target]);
  };

  const canTake = card && !isFixed(factory);
  const item = (w: TicketWork): FoundItem => ({
    ...foundItem(w, tx, w.kind === "pullRequest" ? pulls.find((pr) => String(pr.id) === w.target) : undefined),
    ...(canTake && w.change && { off: { label: takeOffLabel(w, ticket), run: () => void remove(w) } }),
  });
  const ofKind = (kind: FoundKind) => work.filter((w) => w.kind === kind).map(item);
  return (
    <section ref={section} tabIndex={-1} aria-label={tx("Where the work is")}>
      <Heading>{tx("Where the work is")}</Heading>
      {linked && linked.id !== card?.id ? (
        <p className={styles.said}>
          {tx("The team works on it.")}
          <IconButton
            icon="arrow-right"
            iconSize={14}
            className={styles.go}
            title="Open Task"
            onClick={() => void openTask(linked.id)}
          />
        </p>
      ) : (
        <p className={styles.said}>
          {work.length > 0
            ? mine
              ? tx("Found by itself. After Hand to Team, the team starts from it.")
              : tx("Found by itself. The team does not work on it.")
            : mine
              ? tx("Nothing yet. After Hand to Team, its branch, checks and pull request show here.")
              : tx("The team does not work on it.")}
        </p>
      )}
      <FoundWork
        found={{
          conversation: ofKind("conversation"),
          branch: ofKind("branch"),
          commits: ofKind("commits"),
          pullRequest: ofKind("pullRequest"),
        }}
      />
    </section>
  );
}

/** Work of the person's own: a branch, a conversation or a pull request without a ticket. */
function OwnFound({ own }: { own: OwnWork }) {
  const tx = useTx();
  const { branch, commit, commits, uncommitted, session, agent, pullRequest, label, author } = own;
  const atMs = own.lastMs ?? 0;
  const lost = uncommitted > 0 ? t("factory.details.uncommitted", { count: uncommitted }) : null;
  const found: Partial<Record<FoundKind, FoundItem[]>> = {
    ...(session && {
      conversation: [
        {
          id: "conversation",
          name: tx("1 conversation"),
          tip: [own.kind === "conversation" && label, agent].filter(Boolean).join("\n"),
          atMs,
          run: () => void executeAction("agents.openTask", session),
        },
      ],
    }),
    ...(branch && {
      branch: [
        { id: "branch", name: branch, tip: branch, atMs, run: () => void executeAction("vcs.showLog", { branch }) },
      ],
    }),
    ...((commits > 0 || lost) && {
      commits: [
        {
          id: "commits",
          name: [commits > 0 && t("factory.ticketWork.commits", { count: commits }), lost]
            .filter(Boolean)
            .join(t("factory.comma")),
          tip: lost ?? "",
          atMs,
          ...(commits > 0 && commit && { run: () => void executeAction("vcs.showCommit", commit) }),
        },
      ],
    }),
    ...(pullRequest !== null && {
      pullRequest: [
        {
          id: "pullRequest",
          name: tx`Pull request ${pullRequest}`,
          state: { word: tx("Open"), mark: "review" as const },
          tip: [label, author].filter(Boolean).join("\n"),
          atMs,
          ...url(own.url),
        },
      ],
    }),
  };
  return (
    <section aria-label={tx("Where the work is")}>
      <Heading>{tx("Where the work is")}</Heading>
      <p className={styles.said}>{tx("Found by itself. After Hand to Team, the team starts from it.")}</p>
      <FoundWork found={found} />
    </section>
  );
}

// ------------------------------------------------------------------------------------ in Jira

function typeMark(type: string): [IconName, string | undefined] {
  if (/bug|defect|incident/i.test(type)) return ["toolwindow-debug", styles.bad];
  if (/story|epic|feature/i.test(type)) return ["ticket-story", styles.ok];
  return ["check", styles.now];
}

function priorityMark(priority: string): [IconName, string | undefined] {
  if (/high|major|critical|blocker|urgent/i.test(priority)) return ["arrow-up", styles.warn];
  if (/low|minor|trivial/i.test(priority)) return ["arrow-down", styles.now];
  return ["minus", styles.muted];
}

function JiraStatusRow({
  ticket,
  status,
  moves,
}: {
  ticket: string;
  status: JiraStatus;
  /** Where Jira's own workflow lets it go from here. */
  moves: JiraIssue["transitions"];
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (moves.length === 0)
    return (
      <Row label={tx("Status")}>
        <JiraStatusMark status={status} rolls className={styles.status} />
      </Row>
    );
  const move = async (to: string) => {
    if (moving) return;
    setMoving(true);
    await moveTicketTo(ticket, to);
    setMoving(false);
  };
  return (
    <Row label={tx("Status")}>
      <button
        ref={button}
        type="button"
        className={styles.move}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Status: ${status.name}`}
        // Not disabled while it moves: the keyboard comes back to it from the menu.
        aria-busy={moving || undefined}
        onClick={() => setOpen(true)}
        {...tooltipAttrs("Move It in Jira")}
      >
        <JiraStatusMark status={status} tip={null} rolls className={styles.status} />
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        aria-label={tx("Move It in Jira")}
        items={moves.map((m) => ({
          id: m.id,
          label: m.to?.name ?? m.name,
          verbatim: true,
          icon: STATUS_ICONS[jiraStage(m.to ?? { name: m.name })],
          run: () => void move(m.id),
        }))}
      />
    </Row>
  );
}

function InJira({
  page,
  ticket,
  dossier,
  movable,
  onComment,
}: {
  page: PageOf;
  ticket: string;
  dossier: JiraDossier | null;
  /** Goes to the box for a comment in Jira; `null` where this page has none for it. */
  onComment: (() => void) | null;
  /** Jira can be read, so the ticket is where it says. */
  movable: boolean;
}) {
  const tx = useTx();
  const now = useNow();
  const issue = dossier?.issue ?? null;
  const card = cardOf(page);
  const mirror = card?.mirror ?? null;
  const pr = card?.pullRequest ?? null;
  const next = useNextStatus(issue, pr);
  const address = jiraUrlOf(page, dossier);
  const status = issue?.status ?? (mirror && { name: mirror.status, category: mirror.category });
  const type = issue ? issue.type : mirror?.issueType;
  const updated = page.kind === "ticket" ? jiraTime(issue?.updated ?? mirror?.updated) : null;
  const marked = (label: string, text: string, [icon, look]: [IconName, string | undefined]) => (
    <Row label={label}>
      <Icon name={icon} size={14} className={look} />
      <span>{text}</span>
    </Row>
  );
  const person = (label: string, user: JiraUser | null, name?: string | null) => {
    const shown = user?.displayName ?? name;
    const you = !!user?.name && user.name === dossier?.me;
    return (
      <Row label={label}>
        {!shown ? (
          <Icon name="api-person" size={14} className={styles.faint} />
        ) : you ? (
          <RoleFace role="person" size={16} />
        ) : (
          <PersonFace name={shown} size={16} />
        )}
        <span className={shown ? undefined : styles.muted}>{!shown ? tx("Nobody") : you ? tx("You") : shown}</span>
      </Row>
    );
  };
  return (
    <section aria-label={tx("In Jira")}>
      <Heading
        right={
          <span className={styles.ofTicket}>
            {onComment && (
              <IconButton
                icon="toolwindow-comments"
                size="small"
                iconSize={14}
                title={tx`Comment on ${ticket} in Jira, as you`}
                onClick={onComment}
              />
            )}
            {address ? (
              <Link
                className={styles.key}
                label={tx("Open in Jira")}
                tip={tx("Open in Jira")}
                run={() => void openExternalUrl(address)}
              >
                {ticket}
                <Icon name="external-link" size={12} />
              </Link>
            ) : (
              <span className={styles.key}>{ticket}</span>
            )}
          </span>
        }
      >
        {tx("In Jira")}
      </Heading>
      <dl className={styles.group}>
        {status && <JiraStatusRow ticket={ticket} status={status} moves={movable ? (issue?.transitions ?? []) : []} />}
        {type && marked(tx("Type"), type, typeMark(type))}
        {issue?.priority && marked(tx("Priority"), issue.priority, priorityMark(issue.priority))}
        {(issue || mirror) && person(tx("Assignee"), issue?.assignee ?? null, issue ? null : mirror?.assignee)}
        {issue?.reporter && person(tx("Reporter"), issue.reporter)}
        {issue?.sprint && marked(tx("Sprint"), issue.sprint, ["ticket-sprint", styles.muted])}
        {updated !== null && marked(tx("Updated"), ago(updated, now), ["clock", styles.muted])}
        {next && page.kind !== "ticket" && (
          <Row label="">
            <Link
              className={styles.next}
              tip={
                pr?.state === "merged"
                  ? tx("The pull request is merged. Only you move a ticket in Jira")
                  : tx("The pull request is open. Only you move a ticket in Jira")
              }
              run={() => void executeAction("factory.task.moveTicket", { task: page.detail.card.id, to: next })}
            >
              <Icon name="arrow-right" size={12} />
              {tx`Move to ${next}`}
            </Link>
          </Row>
        )}
      </dl>
    </section>
  );
}

// ------------------------------------------------------------------------------------ the design

/** Where a story comes from: the feature that was approved, by whom and when. */
function OfDesign({ story, card }: { story: TaskStory; card: TaskCard }) {
  const tx = useTx();
  const { feature, approvedBy, approvedAtMs } = story;
  const approved = [approvedBy && tx(voiceOf(approvedBy)), approvedAtMs > 0 && clockOrDay(approvedAtMs)]
    .filter(Boolean)
    .join(t("factory.comma"));
  return (
    <section aria-label={tx("Design")}>
      <Heading>{tx("Design")}</Heading>
      <dl className={styles.group}>
        {isStory(card) && (
          <Row label={tx("Type")}>
            <StoryMark />
            <span>{tx("Story")}</span>
          </Row>
        )}
        <Row label={tx("Feature")}>
          {feature ? (
            <Link run={() => void executeAction("factory.design.open", { feature: feature.id })}>{feature.title}</Link>
          ) : (
            <span className={styles.muted}>{tx("Other")}</span>
          )}
        </Row>
        {approved && (
          <Row label={tx("Approved")}>
            <span>{approved}</span>
          </Row>
        )}
      </dl>
    </section>
  );
}

// ------------------------------------------------------------------------------------ linked

/** Epic or parent first, then Jira's links, then what the board itself knows. */
function Linked({ page, dossier, factory }: { page: PageOf; dossier: JiraDossier | null; factory: FactorySnapshot }) {
  const tx = useTx();
  const issue = dossier?.issue;
  const card = cardOf(page);
  // The task it is a sub-task of stands at the top already.
  const parent = page.kind === "task" && card && isPart(card) ? parentOf(card, factory) : null;
  const inJira = issue?.parent ?? issue?.epic;
  const above = parent && inJira?.key === ticketOf(parent) ? null : inJira;
  const seen = [...factory.cards, ...factory.setAside];
  /** The epic comes without its status; another page, or the board, may have read it. */
  const statusOf = (key: string): JiraStatus | null => {
    const mirror = seen.find((c) => c.mirror?.key === key)?.mirror;
    return knownTicket(key)?.status ?? (mirror ? { name: mirror.status, category: mirror.category } : null);
  };
  const tickets = [
    ...(above
      ? [{ ...above, relation: issue?.parent ? t("factory.parent") : tx("Epic"), status: statusOf(above.key) }]
      : []),
    ...(dossier?.links ?? []),
  ];
  const detail = page.kind === "ticket" ? null : page.detail;
  const before = (detail?.card.after ?? []).filter((n) => seen.find((c) => c.id === n)?.state !== "done");
  const work = detail?.links.filter((l) => !l.removed).length ?? 0;
  if (tickets.length + before.length + work === 0) return null;
  return (
    <section aria-label={tx("Linked")}>
      <Heading>{tx("Linked")}</Heading>
      {tickets.map((l) => (
        <button
          key={`${l.relation}-${l.key}`}
          type="button"
          className={styles.ticket}
          onClick={() => void openTicket(l.key)}
          {...tooltipAttrs(
            [ticketTitle(l.key, l.summary ?? ""), l.status?.name].filter(Boolean).join("\n"),
            undefined,
            true,
          )}
        >
          <span className={styles.relation}>{relationOf(l.relation)}</span>
          <span className={styles.glyph}>
            {l.status ? (
              <JiraStatusMark status={l.status} iconOnly tip={null} />
            ) : (
              <Icon name="ticket" size={14} className={styles.faint} />
            )}
          </span>
          <span className={styles.key}>{l.key}</span>
          <span className={styles.title}>{l.summary && withoutName(l.key, l.summary)}</span>
        </button>
      ))}
      {before.length + work > 0 && (
        <dl className={styles.group}>
          {before.length > 0 && (
            <Row label={tx("Needs first")}>
              <span className={styles.refs}>
                {before.map((n) => (
                  <TaskRef key={n} id={n} />
                ))}
              </span>
            </Row>
          )}
          {work > 0 && detail && (
            <Row label={tx("Linked work")}>
              <Link run={() => void executeAction("factory.task.links", { task: detail.card.id })}>
                {t("factory.details.tasks", { count: work })}
              </Link>
            </Row>
          )}
        </dl>
      )}
    </section>
  );
}

/** What the Lead found in the code for a ticket, and the pages Jira links to. */
function Around({
  ticket,
  task,
  dossier,
  factory,
}: {
  ticket: string;
  /** Its card, which says in which repository to look. */
  task: number | null;
  dossier: JiraDossier | null;
  factory: FactorySnapshot;
}) {
  const tx = useTx();
  const touches = factory.tickets?.find((n) => n.key === ticket)?.touches;
  const pages = dossier?.webLinks ?? [];
  const covered = (flows: number | null | undefined) =>
    flows == null
      ? undefined
      : flows === 0
        ? tx("no flow covers it")
        : flows === 1
          ? tx("in 1 flow")
          : tx`in ${flows} flows`;
  return (
    <>
      {touches && touches.endpoints.length + touches.files.length > 0 && (
        <section aria-label={tx("What it touches")}>
          <Heading>{tx("What it touches")}</Heading>
          <ul className={styles.list}>
            {touches.endpoints.map((e) => (
              <li key={`${e.method} ${e.path}`} className={styles.touched}>
                <Link
                  className={styles.code}
                  tip={[`${e.method} ${e.path}`, covered(e.flows)].filter(Boolean).join("\n")}
                  run={() => void openEndpoint(e.method, e.path, task)}
                >
                  {e.method} {e.path}
                </Link>
                {e.flows === 0 && <small>{tx("no flow covers it")}</small>}
              </li>
            ))}
            {touches.files.map((path) => (
              <li key={path} className={styles.touched}>
                <Link className={styles.code} tip={path} run={() => void openProjectFile(path, task)}>
                  {path.split("/").pop()}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pages.length > 0 && (
        <section aria-label={tx("Pages")}>
          <Heading>{tx("Pages")}</Heading>
          <dl className={styles.group}>
            {pages.map((p) => (
              <Row key={p.url} label={p.kind === "confluence" ? CONFLUENCE : (p.relation ?? tx("Web page"))}>
                <Link tip={p.title} run={() => void openExternalUrl(p.url)}>
                  {p.title}
                </Link>
              </Row>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------ history

/** Two lines each at most: what happened and when. Who did it is in the tooltip, and in the activity. */
function History({
  lines,
  count,
  missing,
  onAll,
}: {
  lines: readonly HistoryLine[];
  /** How many the History of the activity has. */
  count: number;
  missing: boolean;
  onAll: () => void;
}) {
  const tx = useTx();
  if (lines.length === 0 && !missing) return null;
  const last = lines.slice(0, LAST);
  // Days that are all the same tell nothing in each line: they are said once, and the lines have the time.
  const [newest] = last;
  const ago = newest ? daysAgo(newest.atMs) : 0;
  const past = ago > 0 && last.every((l) => daysAgo(l.atMs) === ago);
  return (
    <section aria-label={tx("History")}>
      <Heading
        right={
          count > LAST && (
            <Link className={styles.all} run={onAll}>
              {tx`Show All ${count}`}
            </Link>
          )
        }
      >
        {tx("History")}
        {past && <small>{whenShort(newest!.atMs)}</small>}
      </Heading>
      {missing && (
        <p className={styles.missing}>{tx("Jira can't be read right now. Its part of the history is missing.")}</p>
      )}
      <ol className={styles.history}>
        {last.map((line) => (
          <li
            key={line.id}
            {...mo(`details:history:${line.id}`, "row")}
            {...tooltipAttrs(
              [plainText(line), line.detail, [line.who, when(line.atMs)].filter(Boolean).join(", ")]
                .filter(Boolean)
                .join("\n"),
              undefined,
              true,
            )}
          >
            <span className={styles.sign} aria-hidden="true">
              {line.icon}
            </span>
            <span className={styles.told}>
              <HistoryWords line={line.brief ? { ...line, text: line.brief } : line} />
            </span>
            <time dateTime={new Date(line.atMs).toISOString()}>{past ? clock(line.atMs) : clockOrDay(line.atMs)}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The line without its marks, for a tooltip. */
const plainText = ({ text }: HistoryLine) => text.replace(/\*\*|`/g, "");

function Cost({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }) {
  const tx = useTx();
  const views = useTaskSubViews();
  const { card, usage, rounds, timeMs } = detail;
  // One with sub-tasks began when the first of them did.
  const first = partsOf(card) ? detail.moves?.find((m) => m.state === "building")?.atMs : rounds[0]?.askedMs;
  const started = first ?? null;
  const spent = card.costUsd ?? factory.usage.byTask.find((u) => u.task === card.id)?.usd ?? 0;
  const tokens = usage ? tokensOf(turnsOf(usage.sessions)).all : 0;
  const text = tokens > 0 ? tx`${money(spent)}, ${short(tokens)} tokens` : money(spent);
  return (
    <dl className={styles.group}>
      <Row label={tx("Started")}>
        <Muted icon="clock" />
        <span
          className={styles.quiet}
          {...(timeMs !== null && tooltipAttrs(tx`It took ${duration(timeMs)}`, undefined, true))}
        >
          {started === null ? tx("Not yet") : begun(started)}
        </span>
      </Row>
      <Row label={tx("Spent")}>
        <i className={styles.spent} aria-hidden="true" />
        {views.some((v) => v.id === "usage") ? (
          <Link className={styles.quiet} tip={tx("Open Usage")} run={() => void openTaskSubView(card.id, "usage")}>
            <CountText value={text} />
          </Link>
        ) : (
          <span className={styles.quiet}>{text}</span>
        )}
      </Row>
    </dl>
  );
}

// ------------------------------------------------------------------------------------ the side

export function Details({ page, over, onClose }: { page: PageOf; over: boolean; onClose: () => void }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const root = useRef<HTMLElement>(null);
  const card = cardOf(page);
  const key = keyOf(page);
  const detail = page.kind === "ticket" ? null : page.detail;

  const read = useDossier(key);
  const dossier = read.dossier ?? (page.kind === "ticket" ? page.dossier : null);
  useEffect(() => rememberMe(dossier), [dossier]);
  const jira = useJiraHistory(key);
  const jiraState = useJiraHistoryState(key);
  const plan = factory?.plan.changes;
  // `tx` changes with the language, which the lines are written in.
  const work = useWorkLines(page);
  const lines = useMemo(() => historyLines(page, jira, work), [page, jira, work, tx]);
  const count = useMemo(
    () => (detail ? historyOf(detail, lines.toReversed(), tx, plan).length : lines.length),
    [detail, lines, tx, plan],
  );

  // Over the page it takes the keyboard; whoever opened it gets it back in `onClose`.
  useEffect(() => {
    if (over) root.current?.focus({ preventScroll: true });
  }, [over]);

  if (!factory) return null;
  const needs = card ? needsOf(factory, card.id, detail, tx) : [];
  const own = page.kind === "task" ? (card?.own ?? null) : null;
  const parts = page.kind === "task" && card ? partsOf(card) : null;
  const found =
    page.kind === "ticket"
      ? workOn(factory, page.key)
          .map((w) => `${w.id} ${w.state}`)
          .join("\n")
      : "";
  const opening = jiraState === "reading" || (read.reading && !dossier);

  const escape = (e: KeyboardEvent<HTMLElement>) => {
    // A menu or a list opened from here closes first, by itself.
    if (!over || e.key !== "Escape" || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopPropagation();
    onClose();
  };
  const showAll = () => {
    if (over) onClose();
    showActivity(idOf(page), "history");
  };

  const comment = () => {
    if (over) onClose();
    writeToJira(idOf(page));
  };
  const inJira = page.kind !== "review" && !isFixed(factory) && placesOf(page, detail ?? undefined).includes("jira");

  return (
    <aside
      ref={root}
      className={clsx(styles.details, over && styles.over)}
      aria-label={tx("Details")}
      tabIndex={-1}
      onKeyDown={escape}
      onClickCapture={holdOnClick}
    >
      <MotionGroup
        className={styles.sections}
        when={[detail, found, lines.map((l) => l.id).join("\n")]}
        // What is read when the page opens is no news.
        off={opening}
      >
        {detail && page.kind === "task" && !own && <Standing detail={detail} factory={factory} needs={needs} />}
        {(page.kind !== "task" || own) && needs.length > 0 && (
          <dl className={styles.group}>
            <Row label={tx("Needs you")}>
              <Waiting needs={needs} />
            </Row>
          </dl>
        )}
        {own ? (
          <OwnFound own={own} />
        ) : parts ? (
          <PartsWork total={parts.total} designs={detail?.story != null} />
        ) : page.kind === "task" ? (
          <TaskWork detail={page.detail} needs={needs} factory={factory} />
        ) : (
          page.kind === "ticket" && <TicketFound ticket={page.key} card={page.card} factory={factory} />
        )}
        {page.kind === "task" && page.detail.story && <OfDesign story={page.detail.story} card={page.detail.card} />}
        {key && (
          <InJira
            page={page}
            ticket={key}
            dossier={dossier}
            movable={!read.failed}
            onComment={inJira ? comment : null}
          />
        )}
        <Linked page={page} dossier={dossier} factory={factory} />
        {page.kind === "ticket" && (
          <Around ticket={page.key} task={card?.id ?? null} dossier={dossier} factory={factory} />
        )}
        <History lines={lines} count={count} missing={jiraState === "missing"} onAll={showAll} />
        {detail && page.kind === "task" && !own && <Cost detail={detail} factory={factory} />}
      </MotionGroup>
    </aside>
  );
}

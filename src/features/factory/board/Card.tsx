import clsx from "clsx";
import { memo, useId, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx, type tx as TxFn } from "@/platform/i18n";
import type {
  CardUpdate,
  Decision,
  FactorySnapshot,
  Member,
  PullRequest,
  QuickCard,
  ReviewCard,
  TaskCard,
  TaskSize,
} from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, RepositoryName, tooltipAttrs, type IconName } from "@/ui";
import { CountText, mo } from "@/ui/motion";
import { AzureChip } from "../azure/AzureChip";
import { isFollowable } from "../follow/rows";
import { comesAfter, designsLine, designsOf, lookAsDrawn } from "../shared/designsOf";
import { age, clockOrDay, duration, when } from "../shared/format";
import { FollowButton } from "../shared/FollowButton";
import { worded } from "../shared/hostWords";
import { NeedsBadge } from "../shared/NeedsBadge";
import { nameOf, plainNames, titleBeside } from "../shared/names";
import { closedOnWord } from "../shared/onWord";
import { isElsewhere, repositoryName } from "../shared/repository";
import { RoleFace } from "../shared/RoleFace";
import { isStory, StoryMark } from "../shared/StoryMark";
import { JiraStatus, TaskStatus } from "../shared/TaskStatus";
import { calledIn } from "../shared/mentions";
import type { CardMark } from "../setup/plan/foundCard";
import { ticketOf } from "../shared/ticketSummary";
import { aboutWork, nameOfWork, workInShort, workOn } from "../shared/ticketWork";
import { CodeText, LinkedText } from "../shared/ui";
import { useFactory } from "../store";
import { isPart, parentOf, partsOf, placeName, subTaskOf } from "../task/parts/model";
import { short } from "../task/usage";
import { handHint, openComments } from "./menu";
import {
  buildersBusy,
  columnOf,
  commentCount,
  hasJira,
  isHeld,
  isOutside,
  landsHere,
  waitsBehind,
  type Holder,
} from "./model";
import { canBeSeen, isKept, quickAsk, suiteLine, useSeeing, workedFor } from "./quickRun";
import styles from "./card.module.css";

type Tx = typeof TxFn;

export interface CardProps {
  card: TaskCard;
  /** The present, for how long it has been going. */
  now: number;
  /** Whose hands it is in. */
  who?: Holder | null;
  /** The question it waits with. */
  ask?: Decision | null;
  selected?: boolean;
  /** Tab reaches this card; the arrows go on from it. */
  tabbable?: boolean;
  /** The copy is old: no times that would still be running. */
  stale?: boolean;
  /** Another tool's board: it has no size to tell. */
  unsized?: boolean;
  /** The factory is paused, so nothing happens on it. */
  still?: boolean;
  /** It has not moved for longer than such a card takes. */
  stuck?: boolean;
  /** What it says before the factory has started, in place of what only a task has. */
  mark?: CardMark;
  onOpen?: (card: TaskCard) => void;
  onSelect?: (card: TaskCard) => void;
  onMenu?: (card: TaskCard, at: { x: number; y: number }) => void;
  onGrab?: (card: TaskCard, e: PointerEvent<HTMLElement>) => void;
  /** Hands a ticket or work of the person's own to the team. */
  onHand?: (card: TaskCard) => void;
}

const SIZES: Record<TaskSize, string> = { small: "Small", medium: "Medium", large: "Large" };

/** A press on one of the card's own controls is not one on the card; its name is the card itself. */
const onControl = (e: { target: EventTarget; currentTarget: Element }) => {
  const control = e.target instanceof Element ? e.target.closest("button, a") : null;
  return control !== null && control.parentElement !== e.currentTarget;
};

/** What a card says; the same card everywhere the factory shows one. */
export const Card = memo(function Card(props: CardProps) {
  const { card, now, who, ask, selected, tabbable, stale, unsized, still, stuck, mark } = props;
  const { onOpen, onSelect, onMenu, onGrab, onHand } = props;
  const tx = useTx();
  const { mirror, own, update } = card;
  const about = useId();
  const title = titleBeside(card);
  const review = card.review ?? null;
  const done = card.state === "done";
  const outside = isOutside(card);
  const asks = !outside && (!!ask || card.state === "needsYou");
  const quick = done ? null : (card.quick ?? null);
  const kept = !done && isKept(card);
  const worked = workedFor(card, now);
  const quickly = quick && ask ? quickAsk(ask, card) : null;
  const failed = quick ? quickly === "build" || quickly === "suite" : !done && card.checksFailed > 0;
  const running = !done && !outside && card.state !== "planned";
  const isStill = !!still && !asks && !outside && !review && !done;
  const busy = useFactory((s) => (card.next && card.state === "planned" && s.factory ? busyLine(s.factory) : ""));
  const hand = useFactory((s) => (onHand ? handHint(s.factory) : ""));
  // Where a task landed is on its page.
  const where = useFactory((s) =>
    done || !s.factory ? null : isPart(card) ? placeName(card, s.factory) : repositoryName(card, s.factory),
  );
  const parent = useFactory((s) => (s.factory ? parentOf(card, s.factory) : null));
  // One line says where it is and what it is a part of. A ticket of Jira's says it beside its status.
  // What builds designs says it beside its number, and has its line for what comes before it.
  const designs = designsOf(card);
  const above = done || designs ? parent : null;
  const placed = where !== null || (!done && !mirror && !designs && parent !== null);
  const after = useFactory((s) => (designs && s.factory ? comesAfter(card, s.factory) : null));
  const behind = useFactory((s) => (s.factory && !designs ? waitsBehind(card, s.factory).join(", ") : ""));
  // Why Jira made no ticket for a sub-task is said nowhere else on the board.
  const unnamed = isPart(card) && !card.ticket && card.line !== "";
  // On the board only; before the factory starts nobody is at work.
  const canFollow = useFactory((s) => !!onMenu && !!s.factory && isFollowable(s.factory, card));
  // What came back says why, which is more than what its Builder does about it.
  const line = kept
    ? suiteLine(quick?.suite ?? null)
    : ((failed ? null : designsLine(card, after, tx)) ?? ((running && !failed && doing(card, who)) || card.line));
  // Of what the team does not have, how long it lies there; a change since the person looked says its own time.
  const changed = outside && !update ? lastChange(card) : null;
  const text = (one: boolean) => (
    <span
      className={clsx(styles.line, one && styles.one, failed && styles.bad)}
      {...mo(`line:${card.id}`, undefined, { value: line })}
    >
      {done && card.version !== null ? (
        tx`Version ${card.version}`
      ) : busy ? (
        <LinkedText>{tx`Builders busy: ${busy}`}</LinkedText>
      ) : (
        line !== card.title && line !== title && <CodeText>{line}</CodeText>
      )}
    </span>
  );
  return (
    <div
      className={clsx(
        styles.card,
        // Somebody else's work, which the team does not build: a ticket in Jira, a colleague's pull request.
        outside || (review && !asks)
          ? styles.mirror
          : asks && !(quick && failed)
            ? styles.asks
            : failed
              ? styles.failed
              : undefined,
        done && styles.done,
        isStill && styles.still,
      )}
      {...mo(`card:${card.id}`, "card", {
        trace: true,
        to: "done",
        list: columnOf(card),
        value: outside ? "theirs" : "team",
      })}
      data-card={card.id}
      data-mirror={mirror ? mirror.kind : undefined}
      onClick={onOpen ? (e) => !onControl(e) && onOpen(card) : undefined}
      onPointerDown={onGrab && !outside && !review ? (e) => !onControl(e) && onGrab(card, e) : undefined}
      onContextMenu={
        onMenu
          ? (e: MouseEvent) => {
              e.preventDefault();
              onMenu(card, { x: e.clientX, y: e.clientY });
            }
          : undefined
      }
    >
      <div className={styles.top}>
        {isStory(card) && <StoryMark id={`${about}-kind`} />}
        <Refs id={`${about}-ref`} card={card} member={who?.member ?? null} mark={mark} parent={above} />
        <span className={styles.grow} />
        {done && isKnown(card.sinceMs) && <span className={styles.when}>{clockOrDay(card.sinceMs)}</span>}
        {canFollow && (
          <FollowButton to={{ task: card.id }} called={title} size="small" className={styles.follow} tabIndex={-1} />
        )}
        {onMenu && canBeSeen(quickly) && <See task={card.id} />}
        {onMenu && (
          <IconButton
            icon="more-horizontal"
            size="small"
            className={styles.more}
            title={tx`More actions for ${title}`}
            tabIndex={-1}
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onMenu(card, { x: r.left, y: r.bottom + 2 });
            }}
          />
        )}
      </div>
      <button
        type="button"
        className={styles.open}
        tabIndex={tabbable ? 0 : -1}
        aria-current={selected ? "true" : undefined}
        aria-describedby={`${isStory(card) ? `${about}-kind ` : ""}${about}-ref ${about}-body`}
        onFocus={onSelect ? () => onSelect(card) : undefined}
      >
        {title}
      </button>
      <div id={`${about}-body`} className={clsx(styles.body, done && !update && !closedOnWord(card) && styles.short)}>
        {placed && (
          <span className={styles.where}>
            {where !== null && <RepositoryName name={where} />}
            {!mirror && !above && parent && <ParentLink parent={parent} />}
          </span>
        )}
        {ask ? (
          <>
            {/* To let a quick task go on past its cap is a go-ahead, as to keep it is. */}
            <NeedsBadge decision={quickly === "cap" ? { ...ask, kind: "result" } : ask} variant="card" />
            {quickly && quickly !== "result" && !placed && text(true)}
          </>
        ) : mirror ? (
          <Ticket card={card} alone={!update && !done && !placed} parent={done ? null : parent} />
        ) : behind && !asks && !unnamed ? (
          <span className={styles.behind} {...tooltipAttrs(tx`Starts after ${behind}`, undefined, true)}>
            <Icon name="hourglass" size={12} />
            <span>{tx`Waits for ${behind}`}</span>
          </span>
        ) : (
          <>
            {asks && <TaskStatus state="needsYou" size={12} tip={null} className={styles.waits} />}
            {!(asks && placed) && text(!!update || asks || placed)}
          </>
        )}
        {/* Two lines are all there are. */}
        {update && !placed && <Changed update={update} now={now} done={done} />}
      </div>
      {!done && (
        <div className={styles.foot}>
          {(own || mirror?.kind === "assigned") && onHand && !mark?.kept && (
            <Button size="small" tabIndex={-1} onClick={() => onHand(card)} {...tooltipAttrs(hand, undefined, true)}>
              Hand to Team
            </Button>
          )}
          {review && waitsForReview(review) && onOpen && !mark?.kept && (
            <Button
              size="small"
              tabIndex={-1}
              onClick={mark?.onReview ?? (() => onOpen(card))}
              {...(!mark?.onReview && tooltipAttrs("Read what the Reviewer drafted, and pick what is sent."))}
            >
              Review
            </Button>
          )}
          {who && !kept && <RoleFace role={who.role} size={18} title={faceTitle(who, card)} />}
          {quick && !mark?.tag && <Quick quick={quick} />}
          {mark?.tag ? (
            <span className={styles.tag}>{mark.tag}</span>
          ) : (
            <CardTag card={card} unsized={unsized} stuck={stuck} />
          )}
          <span className={styles.grow} />
          {isStill && running && (
            <span className={clsx(styles.age, styles.paused)} {...tooltipAttrs("Paused")}>
              <Icon name="pause" size={12} />
              <span>{tx("Paused")}</span>
            </span>
          )}
          {quick && !kept ? (
            <span className={styles.numbers}>
              {quick.tokens > 0 && (
                <span className={styles.age}>{t("factory.quick.about", { tokens: short(quick.tokens) })}</span>
              )}
              {running && !isStill && !stale && worked !== null && (
                <span className={styles.age}>
                  {duration(worked)}
                  {quick.tokens > 0 && " ·"}
                </span>
              )}
            </span>
          ) : (
            running &&
            !kept &&
            !isStill &&
            !stale &&
            isKnown(card.sinceMs) && <span className={styles.age}>{duration(now - card.sinceMs)}</span>
          )}
          {changed !== null && !stale && (
            <span className={styles.age} {...tooltipAttrs(tx`Last changed ${when(changed)}`, undefined, true)}>
              {age(now - changed)}
            </span>
          )}
          {!outside && !quick && <Progress card={card} about={mark?.checks} />}
        </div>
      )}
    </div>
  );
});

/** Shows the result, or what changed where nothing runs. */
function See({ task }: { task: number }) {
  const { label, icon } = useSeeing();
  return (
    <IconButton
      icon={icon}
      size="small"
      className={styles.see}
      title={label}
      tabIndex={-1}
      onClick={() => void executeAction("factory.task.seeRunning", { task })}
    />
  );
}

/** Where a full task has its size. */
function Quick({ quick }: { quick: QuickCard }) {
  const tx = useTx();
  const [so, most] = [short(quick.tokens), short(quick.cap)];
  const note = tx`One Builder. No checks, no Tester. You see it before it lands. About ${so} new tokens so far; it stops and asks at about ${most}. Reads from the cache are not counted; Usage shows both.`;
  return (
    <span className={styles.quick} {...tooltipAttrs(`${tx("Quick")}\n${note}`, undefined, true)}>
      {tx("Quick")}
    </span>
  );
}

/** More than these find no room in the two lines of a card. */
const MOST_NAMED = 4;

/** "#49, #50, #44": the tasks the next one waits for, as links; empty while a Builder is free. */
function busyLine(factory: FactorySnapshot): string {
  const on = buildersBusy(factory);
  const named = on.slice(0, MOST_NAMED).map((id) => `#${id}`);
  return named.join(", ") + (on.length > MOST_NAMED ? ` +${on.length - MOST_NAMED}` : "");
}

/** A time somebody wrote down; 0 stands for none. */
const isKnown = (ms: number) => ms > 0;

/** What a card is called. Before the start it has no number of its own; the one it is told apart by is not shown. */
function nameOn(card: TaskCard): string {
  const name = nameOf(card);
  return card.id <= 0 && name === `#${card.id}` ? t("factory.new") : name;
}

/** When Jira or the person last changed what the team does not have; `null` when nobody can say. */
function lastChange({ mirror, own }: TaskCard): number | null {
  const at = mirror?.updated ? Date.parse(mirror.updated) : (own?.lastMs ?? NaN);
  return isKnown(at) ? at : null;
}

/** The person has not sent their review of it yet. */
const waitsForReview = (r: ReviewCard) => r.state === "open" && (r.stage === "reading" || r.stage === "drafted");

/** What its member says to be doing on it now, which is newer than the card's own line. */
const doing = (card: TaskCard, who: Holder | null | undefined) =>
  card.state !== "needsYou" && who?.member?.task === card.id && who.member.state === "working"
    ? who.member.activity
    : null;

const faceTitle = ({ member, team = [] }: Holder, card: TaskCard) =>
  member ? [calledIn(member.name, team), card.model ?? member.model].filter(Boolean).join(" · ") : undefined;

/**
 * The worktree a task is built in, by its folder, and by the one around it where that is another repository's;
 * `null` when only the host knows its name.
 */
function treeOf(card: TaskCard, member: Member | null | undefined): string | null {
  const path = (member?.task === card.id && member.worktree?.split(/[\\/]/).filter(Boolean)) || [];
  return path.slice(isElsewhere(card) ? -2 : -1).join("/") || card.ticket || null;
}

/** "Pull request 8768 in Azure DevOps: open, waits for review". */
function openRequest(id: number, host: string, approvals: number, rejections: number, tx: Tx): string {
  if (rejections > 0) return tx`Pull request ${id} in ${host}: open, changes were asked for`;
  if (approvals > 0) return tx`Pull request ${id} in ${host}: approved, not merged yet`;
  return tx`Pull request ${id} in ${host}: open, waits for review`;
}

const HOSTS: Readonly<Record<string, string>> = { azureDevOps: "Azure DevOps", github: "GitHub" };

/** Where the code of a task is, by its pull request. */
function requestTip(pr: PullRequest, card: TaskCard, tree: string | null, tx: Tx): string {
  if (pr.state === "merged") {
    const merged = tx`Pull request ${pr.id} is merged into ${pr.target}`;
    return card.state === "done" ? tx`${merged}. Its worktree is removed` : merged;
  }
  if (pr.state === "abandoned") return tx`Pull request ${pr.id} was closed without merging`;
  const open = openRequest(pr.id, HOSTS[pr.provider] ?? pr.provider, pr.approvals, pr.rejections, tx);
  return tree ? tx`${open}. Worktree ${tree}` : open;
}

/** What stands in Jira or on the pull request to be read, and whether it waits for an answer. */
function commentsOf(card: TaskCard, tx: Tx): { count: number; waits: boolean; tip: string } | null {
  const count = commentCount(card);
  if (count === 0) return null;
  if (card.mirror)
    return { count, waits: false, tip: count === 1 ? tx("1 comment in Jira") : tx`${count} comments in Jira` };
  return { count, waits: true, tip: count === 1 ? tx("1 comment to answer") : tx`${count} comments to answer` };
}

/** What it is called, and where else it is: its pull request, its own worktree, its comments. */
function Refs({
  id,
  card,
  member,
  mark,
  parent,
}: {
  id: string;
  card: TaskCard;
  member: Member | null;
  mark: CardMark | undefined;
  /** What it was a part of, where the card has no line for it. */
  parent: TaskCard | null;
}) {
  const tx = useTx();
  const { mirror, external, own } = card;
  const ticket = ticketOf(card);
  const pr = card.pullRequest ?? null;
  const theirs = mirror?.pullRequests[0];
  const comments = commentsOf(card, tx);
  const tree = treeOf(card, member);
  const built = !mirror && !own && card.state !== "planned" && card.state !== "done";
  const inTree = built && (card.candidate !== null || (member?.task === card.id && !!member.worktree));
  const merges = useFactory((s) => !!s.factory && landsHere(card, s.factory));
  const inJira = useFactory((s) => !!s.factory && hasJira(s.factory));
  const treeTip = merges
    ? tree
      ? tx`In worktree ${tree}`
      : tx("In its own worktree")
    : tree
      ? tx`In worktree ${tree}. No pull request yet`
      : tx("In its own worktree. No pull request yet");
  const refTip = mirror
    ? tx("A Jira issue the team does not have")
    : own
      ? own.label
      : card.review
        ? undefined
        : ticket
          ? tx`${ticket} in Jira, linked automatically`
          : external
            ? undefined
            : inJira
              ? tx("A task of the team, not in Jira")
              : tx("A task of the team");
  const high = card.priority === "high";
  const priority = ticket
    ? high
      ? tx("High priority in Jira")
      : tx("Low priority in Jira")
    : high
      ? tx("High priority")
      : tx("Low priority");
  return (
    <>
      <span id={id} className={clsx(styles.ref, own && styles.branch)} {...tooltipAttrs(refTip, undefined, true)}>
        {mark?.name ?? nameOn(card)}
      </span>
      {parent && <ParentLink parent={parent} />}
      {mark?.branch && (
        <span
          role="img"
          className={styles.chip}
          aria-label={mark.branch}
          {...tooltipAttrs(mark.branch, undefined, true)}
        >
          <Icon name="branch" size={12} />
        </span>
      )}
      {!ticket && external && external.label !== `#${card.id}` && (
        <button
          type="button"
          tabIndex={-1}
          className={clsx(styles.chip, styles.link)}
          disabled={!external.url}
          onClick={() => external.url && void openExternalUrl(external.url)}
          {...tooltipAttrs([external.state, external.pending].filter(Boolean).join(" · "), undefined, true)}
        >
          {external.label}
        </button>
      )}
      {card.state !== "done" && card.priority !== "normal" && (
        <span
          role="img"
          className={clsx(styles.priority, high ? styles.high : styles.low)}
          aria-label={priority}
          {...tooltipAttrs(priority, undefined, true)}
        >
          <Icon name={high ? "arrow-up" : "arrow-down"} size={12} />
        </span>
      )}
      {pr ? (
        <PullRequestLink
          id={pr.id}
          url={pr.url}
          tip={requestTip(pr, card, tree, tx)}
          merged={pr.state === "merged"}
          mark={pr.state !== "open" ? null : pr.rejections > 0 ? "changes" : pr.approvals > 0 ? "approved" : null}
        />
      ) : theirs ? (
        <PullRequestLink
          id={theirs.id}
          url={theirs.url}
          tip={
            theirs.status === "completed"
              ? tx`Pull request ${theirs.id} is merged into ${theirs.target}`
              : theirs.status === "abandoned"
                ? tx`Pull request ${theirs.id} was closed without merging`
                : openRequest(theirs.id, "Azure DevOps", theirs.approvals, 0, tx)
          }
          merged={theirs.status === "completed"}
          mark={theirs.approvals > 0 && theirs.status !== "completed" ? "approved" : null}
        />
      ) : (
        inTree && (
          <span role="img" className={styles.chip} aria-label={treeTip} {...tooltipAttrs(treeTip, undefined, true)}>
            <Icon name="branch" size={12} />
          </span>
        )
      )}
      <AzureChip card={card} className={clsx(styles.chip, styles.az)} />
      {comments && (
        <button
          type="button"
          tabIndex={-1}
          className={clsx(styles.chip, comments.waits && styles.high)}
          aria-label={comments.tip}
          onClick={() => openComments(card.id)}
          {...tooltipAttrs(comments.tip, undefined, true)}
        >
          <Icon name="toolwindow-comments" size={12} />
          <CountText value={comments.count} />
        </button>
      )}
    </>
  );
}

/** The task it is a sub-task of, by the name that one has on its own card; opens it. */
function ParentLink({ parent }: { parent: TaskCard }) {
  // Its name and the words change with the language.
  useTx();
  const label = subTaskOf(parent);
  return (
    <button
      type="button"
      tabIndex={-1}
      className={clsx(styles.chip, styles.parent)}
      data-parent={parent.id}
      aria-label={label}
      onClick={() => void executeAction("factory.task.open", { task: parent.id })}
      {...tooltipAttrs(label, undefined, true)}
    >
      <Icon name="sub-task" size={12} />
      <span className={styles.parentName}>{nameOf(parent)}</span>
    </button>
  );
}

function PullRequestLink({
  id,
  url,
  tip,
  merged,
  mark,
}: {
  id: number;
  url: string | null;
  tip: string;
  merged: boolean;
  mark: "approved" | "changes" | null;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className={styles.chip}
      disabled={!url}
      aria-label={tip}
      onClick={() => url && void openExternalUrl(url)}
      {...tooltipAttrs(tip, undefined, true)}
    >
      <Icon
        name={merged ? "git-merge" : "toolwindow-pull-requests"}
        size={12}
        className={merged ? styles.good : styles.request}
      />
      <span className={styles.number}>{id}</span>
      {mark === "approved" && <Icon name="check" size={10} className={styles.good} />}
      {mark === "changes" && <i aria-hidden="true" className={styles.changes} />}
    </button>
  );
}

/** How the ticket stands in Jira, whose it is there, and what others did on it. */
function Ticket({ card, alone, parent }: { card: TaskCard; alone: boolean; parent: TaskCard | null }) {
  const tx = useTx();
  const mirror = card.mirror!;
  const work = useFactory((s) => workOn(s.factory, mirror.key));
  // The second line is for a change since the person looked; a finished card has none.
  const found = alone ? workInShort(work) : null;
  const whose =
    mirror.kind === "assigned"
      ? tx`${mirror.status} in Jira, assigned to you`
      : mirror.assignee
        ? tx`${mirror.status} in Jira, assigned to ${mirror.assignee}`
        : tx`${mirror.status} in Jira`;
  return (
    <>
      <span className={styles.where}>
        <span className={styles.ticket} {...tooltipAttrs(whose, undefined, true)}>
          <JiraStatus status={{ name: mirror.status, category: mirror.category }} size={12} tip={null} />
          <span className={styles.owner}>{mirror.kind === "assigned" ? tx("yours") : mirror.assignee}</span>
        </span>
        {parent && <ParentLink parent={parent} />}
      </span>
      {found && (
        <span
          className={clsx(styles.line, styles.one)}
          data-work=""
          {...tooltipAttrs(work.map((w) => `${nameOfWork(w)} (${aboutWork(w)})`).join("\n"), undefined, true)}
        >
          {found}
        </span>
      )}
    </>
  );
}

const CHANGED: Record<CardUpdate["kind"], IconName> = {
  comment: "toolwindow-comments",
  edited: "edit",
  moved: "edit",
  merged: "git-merge",
};

/** What changed in Jira or on the pull request since the person looked. */
function Changed({ update, now, done }: { update: CardUpdate; now: number; done: boolean }) {
  const tx = useTx();
  const { source, who } = update;
  const text = update.kind === "comment" ? update.text : worded(update.text);
  // It came to Done by that, and the card says when.
  const landed = done && update.kind === "merged";
  return (
    <span
      className={styles.changed}
      data-update={update.kind}
      {...tooltipAttrs(`${source}: ${who ? `${who}: ` : ""}${plainNames(text)}`, undefined, true)}
    >
      <Icon name={CHANGED[update.kind]} size={12} />
      <span>
        {who && <b>{who} </b>}
        {landed ? tx("Merged, moved here by itself") : plainNames(text)}
      </span>
      {!landed && isKnown(update.atMs) && <span className={styles.age}>{age(now - update.atMs)}</span>}
    </span>
  );
}

/** One word on why it stands where it does; the most pressing one. */
function CardTag({ card, unsized, stuck }: Pick<CardProps, "card" | "unsized" | "stuck">) {
  const tx = useTx();
  const { hold, checksFailed, returns, mirror } = card;
  const tag = (text: string, tone?: string, tip?: string) => (
    <span className={clsx(styles.tag, tone)} {...tooltipAttrs(tip, undefined, true)}>
      {text}
    </span>
  );
  if (card.own) return null;
  if (mirror)
    return mirror.kind === "following"
      ? tag(t("factory.follow.watching"), undefined, tx("You watch it in Jira. The team leaves it alone."))
      : null;
  if (card.review) return card.review.stage === "sent" ? tag(tx("Reviewed")) : null;
  if (isHeld(card)) return tag(tx("Held"), styles.high, plainNames(worded(hold!.text)));
  if (stuck) return tag(tx("Stuck"), styles.high);
  if (card.quick) return card.next ? tag(t("factory.next")) : null;
  // How far its sub-tasks are says the rest.
  if (partsOf(card)) return null;
  // Its colour and its ring say already that a check failed.
  if (returns > 0) return tag(tx`Sent back ${returns}×`, styles.high, tx("It did not work yet when it was tried"));
  if (checksFailed > 0)
    return tag(checksFailed === 1 ? tx("1 check failed") : tx`${checksFailed} checks failed`, styles.bad);
  if (card.next) return tag(t("factory.next"));
  // While somebody works on it, how big it was thought to be says little.
  return card.state === "planned" && !unsized ? tag(tx(SIZES[card.size])) : null;
}

/** How far it is: its sub-tasks where it has some, else its designs or its checks. */
function Progress({ card, about }: { card: TaskCard; about?: string }) {
  const tx = useTx();
  const parts = partsOf(card);
  const designs = designsOf(card);
  if (!parts && designs) {
    const { built, total } = designs;
    const failed = Math.min(card.checksFailed, total - built);
    return <Ring total={total} passed={built} failed={failed} label={lookAsDrawn(designs, tx)} />;
  }
  if (!parts) return <CheckRing card={card} about={about} />;
  const { done, total } = parts;
  return <Ring total={total} passed={done} label={tx`${done} of ${total} sub-tasks done`} />;
}

/** A ring of what passed and what failed. */
function Ring({ total, passed, failed = 0, label }: { total: number; passed: number; failed?: number; label: string }) {
  const share = (n: number) => `${Math.round((n / total) * 100)}%`;
  return (
    <span className={styles.checks} role="img" aria-label={label} {...tooltipAttrs(label, undefined, true)}>
      <i style={{ "--passed": share(passed), "--answered": share(passed + failed) } as CSSProperties} />
      <CountText value={`${passed}/${total}`} />
    </span>
  );
}

function CheckRing({ card, about }: { card: TaskCard; about?: string }) {
  const tx = useTx();
  const { checksTotal: total, checksPassed: passed, checksFailed: failed } = card;
  if (total === 0) return null;
  const label =
    about ??
    (failed > 0
      ? tx`${passed} of ${total} checks pass, ${failed} failed`
      : passed + failed === 0
        ? total === 1
          ? tx("1 check")
          : tx`${total} checks`
        : tx`${passed} of ${total} checks pass`);
  return <Ring total={total} passed={passed} failed={failed} label={label} />;
}

import clsx from "clsx";
import { memo, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { CardUpdate, Decision, ReviewCard, TaskCard, TaskSize } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, tooltipAttrs, type IconName } from "@/ui";
import { age, clockOrDay, duration } from "../shared/format";
import { worded } from "../shared/hostWords";
import { NeedsBadge } from "../shared/NeedsBadge";
import { pullRequestLine } from "../shared/pullRequest";
import { closedOnWord } from "../shared/onWord";
import { RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { calledIn } from "../shared/mentions";
import { aboutWork, nameOfWork, workInShort, workOn } from "../shared/ticketWork";
import { CodeText } from "../shared/ui";
import { useFactory } from "../store";
import { columnOf, isHeld, type Holder } from "./model";
import styles from "./card.module.css";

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
  /** It came into this column while the person was looking. */
  arrived?: boolean;
  onOpen?: (card: TaskCard) => void;
  onSelect?: (card: TaskCard) => void;
  onMenu?: (card: TaskCard, at: { x: number; y: number }) => void;
  onGrab?: (card: TaskCard, e: PointerEvent<HTMLElement>) => void;
  /** Hands a ticket of the person's own to the team. */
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
  const { card, now, who, ask, selected, tabbable, stale, unsized, still, stuck, arrived } = props;
  const { onOpen, onSelect, onMenu, onGrab, onHand } = props;
  const tx = useTx();
  const { mirror, update } = card;
  const review = card.review ?? null;
  const done = card.state === "done";
  const asks = !mirror && (!!ask || card.state === "needsYou");
  const failed = !done && card.checksFailed > 0;
  const running = !done && !mirror && card.state !== "planned";
  // What came back says why, which is more than what its Builder does about it.
  const line = (running && !failed && doing(card, who)) || card.line;
  return (
    <div
      className={clsx(
        styles.card,
        // Somebody else's work, which the team does not build: a ticket in Jira, a colleague's pull request.
        mirror || (review && !asks) ? styles.mirror : asks ? styles.asks : failed ? styles.failed : undefined,
        done && styles.done,
        still && !asks && !mirror && !card.review && !done && styles.still,
        arrived && styles.arrived,
      )}
      data-card={card.id}
      data-mirror={mirror ? mirror.kind : undefined}
      onClick={onOpen ? (e) => !onControl(e) && onOpen(card) : undefined}
      onPointerDown={onGrab && !mirror && !review ? (e) => !onControl(e) && onGrab(card, e) : undefined}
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
        <Refs
          card={card}
          branch={running ? ((who?.member?.worktree && who.member.branch) ?? null) : null}
          asks={asks}
        />
        <span className={styles.grow} />
        {done && <span className={styles.when}>{clockOrDay(card.sinceMs)}</span>}
        {onMenu && (
          <IconButton
            icon="more-horizontal"
            size="small"
            className={styles.more}
            title={tx`More actions for ${card.title}`}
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
        onFocus={onSelect ? () => onSelect(card) : undefined}
      >
        {card.title}
      </button>
      <div className={clsx(styles.body, done && !update && !closedOnWord(card) && styles.short)}>
        {ask ? (
          <NeedsBadge decision={ask} variant="card" />
        ) : mirror ? (
          <Ticket card={card} alone={!update && !done} />
        ) : (
          <>
            {asks && (
              <span className={styles.waits}>
                <Icon name="bell" size={12} />
                {tx("Needs you")}
              </span>
            )}
            <span className={clsx(styles.line, (update || asks) && styles.one, failed && styles.bad)}>
              {done && card.version !== null
                ? tx`Version ${card.version}`
                : line !== card.title && <CodeText>{line}</CodeText>}
            </span>
          </>
        )}
        {update && <Changed update={update} now={now} done={done} />}
      </div>
      {!done && (
        <div className={styles.foot}>
          {mirror?.kind === "assigned" && onHand && (
            <Button
              size="small"
              tabIndex={-1}
              onClick={() => onHand(card)}
              {...tooltipAttrs("The team plans and builds it like any task, starting with its checks.")}
            >
              Hand to Team
            </Button>
          )}
          {review && waitsForReview(review) && onOpen && (
            <Button
              size="small"
              tabIndex={-1}
              onClick={() => onOpen(card)}
              {...tooltipAttrs("Read what the Reviewer drafted, and pick what is sent.")}
            >
              Review
            </Button>
          )}
          {who && <RoleFace role={who.role} size={18} title={faceTitle(who, card)} />}
          <CardTag card={card} unsized={unsized} stuck={stuck} />
          <span className={styles.grow} />
          {running && !stale && <span className={styles.age}>{duration(now - card.sinceMs)}</span>}
          {!mirror && <CheckRing card={card} />}
        </div>
      )}
    </div>
  );
});

/** The person has not sent their review of it yet. */
const waitsForReview = (r: ReviewCard) => r.state === "open" && (r.stage === "reading" || r.stage === "drafted");

/** What its member says to be doing on it now, which is newer than the card's own line. */
const doing = (card: TaskCard, who: Holder | null | undefined) =>
  card.state !== "needsYou" && who?.member?.task === card.id && who.member.state === "working"
    ? who.member.activity
    : null;

const faceTitle = ({ member, team = [] }: Holder, card: TaskCard) =>
  member ? [calledIn(member.name, team), card.model ?? member.model].filter(Boolean).join(" · ") : undefined;

/** Its number, and where else it is: the ticket, the pull request, its own worktree. */
function Refs({ card, branch, asks }: { card: TaskCard; branch: string | null; asks: boolean }) {
  const tx = useTx();
  const { mirror, ticket, external } = card;
  const pr = card.pullRequest ?? null;
  const theirs = mirror?.pullRequests[0];
  const threads = mirror ? (mirror.comments ?? 0) : pr?.state === "open" ? pr.threads : 0;
  const threadsTip = mirror
    ? threads === 1
      ? tx("1 comment in Jira")
      : tx`${threads} comments in Jira`
    : threads === 1
      ? tx("1 open comment")
      : tx`${threads} open comments`;
  const running = card.state !== "planned" && card.state !== "done";
  const ownTree = branch
    ? tx`Built on ${branch}, in its own worktree`
    : running && card.candidate !== null
      ? tx("Built in its own worktree")
      : null;
  return (
    <>
      <span className={styles.ref}>
        {mirror ? mirror.key : card.review ? tx`PR ${card.review.pullRequest}` : `#${card.id}`}
      </span>
      {!mirror && ticket && (
        <button
          type="button"
          tabIndex={-1}
          className={clsx(styles.chip, styles.link)}
          onClick={() => void executeAction("factory.ticket.open", ticket)}
          {...tooltipAttrs(tx`Open ${ticket}`, undefined, true)}
        >
          {ticket}
        </button>
      )}
      {!mirror && !ticket && external && external.label !== `#${card.id}` && (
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
          className={clsx(styles.priority, card.priority === "high" ? styles.high : styles.low)}
          aria-label={card.priority === "high" ? tx("High priority") : tx("Low priority")}
          {...tooltipAttrs(card.priority === "high" ? tx("High priority") : tx("Low priority"), undefined, true)}
        >
          <Icon name={card.priority === "high" ? "arrow-up" : "arrow-down"} size={12} />
        </span>
      )}
      {pr ? (
        <PullRequestLink
          id={pr.id}
          url={pr.url}
          tip={pullRequestLine(pr, tx)}
          merged={pr.state === "merged"}
          mark={pr.state !== "open" ? null : pr.rejections > 0 ? "changes" : pr.approvals > 0 ? "approved" : null}
        />
      ) : theirs ? (
        <PullRequestLink
          id={theirs.id}
          url={theirs.url}
          tip={`${tx`PR ${theirs.id}`} · ${theirs.title}`}
          merged={theirs.status === "completed"}
          mark={theirs.approvals > 0 && theirs.status !== "completed" ? "approved" : null}
        />
      ) : (
        ownTree && (
          <span role="img" className={styles.chip} aria-label={ownTree} {...tooltipAttrs(ownTree, undefined, true)}>
            <Icon name="branch" size={12} />
          </span>
        )
      )}
      {threads > 0 && (
        <span
          role="img"
          className={clsx(styles.chip, asks && styles.high)}
          aria-label={threadsTip}
          {...tooltipAttrs(threadsTip, undefined, true)}
        >
          <Icon name="toolwindow-comments" size={12} />
          {threads}
        </span>
      )}
    </>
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
function Ticket({ card, alone }: { card: TaskCard; alone: boolean }) {
  const tx = useTx();
  const mirror = card.mirror!;
  const at = columnOf(card);
  const tone = at === "done" ? styles.good : at === "planned" ? undefined : styles.going;
  const work = useFactory((s) => workOn(s.factory, mirror.key));
  // The second line is for a change since the person looked; a finished card has none.
  const found = alone ? workInShort(work) : null;
  return (
    <>
      <span className={styles.ticket} {...tooltipAttrs("A Jira ticket. The team leaves it until you hand it over.")}>
        <StatusGlyph state={at} size={9} />
        <span className={tone}>{mirror.status}</span>
        <span className={styles.owner}>{mirror.kind === "assigned" ? tx("yours") : mirror.assignee}</span>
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
      {...tooltipAttrs(`${source}: ${who ? `${who}: ` : ""}${text}`, undefined, true)}
    >
      <Icon name={CHANGED[update.kind]} size={12} />
      <span>
        {who && <b>{who} </b>}
        {landed ? tx("Merged, moved here by itself") : text}
      </span>
      {!landed && <span className={styles.age}>{age(now - update.atMs)}</span>}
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
  if (mirror) return mirror.kind === "following" ? tag(tx("Following")) : null;
  if (card.review) return card.review.stage === "sent" ? tag(tx("Reviewed")) : null;
  if (isHeld(card)) return tag(tx("Held"), styles.high, worded(hold!.text));
  if (stuck) return tag(tx("Stuck"), styles.high);
  // Its colour and its ring say already that a check failed.
  if (returns > 0) return tag(tx`Sent back ${returns}×`, styles.high, tx("It did not work yet when it was tried"));
  if (checksFailed > 0)
    return tag(checksFailed === 1 ? tx("1 check failed") : tx`${checksFailed} checks failed`, styles.bad);
  if (card.next) return tag(t("factory.next"));
  // While somebody works on it, how big it was thought to be says little.
  return card.state === "planned" && !unsized ? tag(tx(SIZES[card.size])) : null;
}

/** How far its checks are: a ring of what passed and what failed. */
function CheckRing({ card }: { card: TaskCard }) {
  const tx = useTx();
  const { checksTotal: total, checksPassed: passed, checksFailed: failed } = card;
  if (total === 0) return null;
  const label =
    failed > 0
      ? tx`${passed} of ${total} checks pass, ${failed} failed`
      : passed + failed === 0
        ? total === 1
          ? tx("1 check")
          : tx`${total} checks`
        : tx`${passed} of ${total} checks pass`;
  const share = (n: number) => `${Math.round((n / total) * 100)}%`;
  return (
    <span className={styles.checks} role="img" aria-label={label} {...tooltipAttrs(label, undefined, true)}>
      <i style={{ "--passed": share(passed), "--answered": share(passed + failed) } as CSSProperties} />
      {passed}/{total}
    </span>
  );
}

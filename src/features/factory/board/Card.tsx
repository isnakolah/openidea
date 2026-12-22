import clsx from "clsx";
import { memo, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { CardUpdate, Decision, ReviewCard, TaskCard, TaskSize } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, tooltipAttrs, type IconName } from "@/ui";
import { duration, whenShort } from "../shared/format";
import { NeedsBadge } from "../shared/NeedsBadge";
import { pullRequestLine } from "../shared/pullRequest";
import { RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { CodeText } from "../shared/ui";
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
  return (
    <div
      className={clsx(
        styles.card,
        // Somebody else's work, which the team does not build: a ticket in Jira, a colleague's pull request.
        mirror || (review && !asks) ? styles.mirror : asks ? styles.asks : failed ? styles.failed : undefined,
        done && styles.done,
        still && !asks && !mirror && !done && styles.still,
        selected && styles.selected,
        arrived && styles.arrived,
      )}
      data-card={card.id}
      data-mirror={mirror ? mirror.kind : undefined}
      data-review={review ? review.pullRequest : undefined}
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
        <Refs card={card} branch={(running && who?.member?.worktree && who.member.branch) || null} />
        <span className={styles.grow} />
        {done && <span className={styles.when}>{whenShort(card.sinceMs)}</span>}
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
      <div className={clsx(styles.body, done && !update && styles.short)}>
        {ask ? (
          <NeedsBadge decision={ask} variant="card" />
        ) : mirror ? (
          <Ticket card={card} />
        ) : review ? (
          <span className={clsx(styles.line, update && styles.one)}>{reviewLine(review, tx)}</span>
        ) : (
          <>
            {asks && (
              <span className={styles.waits}>
                <Icon name="bell" size={12} />
                {tx("Needs you")}
              </span>
            )}
            <span className={clsx(styles.line, (update || asks) && styles.one, failed && styles.bad)}>
              {done && card.version !== null ? (
                tx`Version ${card.version}`
              ) : (
                <CodeText>{(running && doing(card, who)) || card.line}</CodeText>
              )}
            </span>
          </>
        )}
        {update && <Changed update={update} now={now} />}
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
          {who && !review && <RoleFace role={who.role} size={18} title={faceTitle(who, card)} />}
          <CardTag card={card} unsized={unsized} stuck={stuck} />
          <span className={styles.grow} />
          {running && !stale && <span className={styles.age}>{duration(now - card.sinceMs)}</span>}
          {!mirror && !review && <CheckRing card={card} />}
        </div>
      )}
    </div>
  );
});

/** The person has not sent their review of it yet. */
const waitsForReview = (r: ReviewCard) => r.state === "open" && (r.stage === "reading" || r.stage === "drafted");

/** Where the review of a colleague's pull request stands, in a line. */
export function reviewLine(r: ReviewCard, tx: ReturnType<typeof useTx>): string {
  if (r.state === "merged") return tx("The pull request was merged");
  if (r.state === "abandoned") return tx("The pull request was abandoned");
  const { author, drafted, sent, replied } = r;
  switch (r.stage) {
    case "reading":
      return author ? tx`${author} asks for your review. The Reviewer reads it` : tx("The Reviewer reads it");
    case "drafted": {
      const asks = author ? tx`${author} asks for your review.` : tx("Your review is asked for.");
      const has =
        drafted === 0
          ? tx("No comment is drafted")
          : drafted === 1
            ? tx("1 comment is drafted")
            : tx`${drafted} comments are drafted`;
      return `${asks} ${has}`;
    }
    case "sending":
      return tx("Sending…");
    default:
      if (replied > 0)
        return replied === 1 ? tx("1 of your comments was answered") : tx`${replied} of your comments were answered`;
      if (sent === 0) return tx("You sent your vote");
      return sent === 1 ? tx("You sent 1 comment") : tx`You sent ${sent} comments`;
  }
}

/** What its member says to be doing on it now, which is newer than the card's own line. */
const doing = (card: TaskCard, who: Holder | null | undefined) =>
  card.state !== "needsYou" && who?.member?.task === card.id && who.member.state === "working"
    ? who.member.activity
    : null;

const faceTitle = ({ member }: Holder, card: TaskCard) =>
  member ? [member.label, card.model ?? member.model].filter(Boolean).join(" · ") : undefined;

/** Its number, and where else it is: the ticket, the pull request, its own worktree. */
function Refs({ card, branch }: { card: TaskCard; branch: string | null }) {
  const tx = useTx();
  const { mirror, ticket, external } = card;
  const pr = card.pullRequest ?? null;
  const theirs = mirror?.pullRequests[0];
  const threads = pr?.state === "open" ? pr.threads : 0;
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
          onClick={() => void executeAction("jira.ticket.openByKey", ticket)}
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
        branch && (
          <span
            role="img"
            className={styles.chip}
            aria-label={tx`Built on ${branch}, in its own worktree`}
            {...tooltipAttrs(tx`Built on ${branch}, in its own worktree`, undefined, true)}
          >
            <Icon name="branch" size={12} />
          </span>
        )
      )}
      {threads > 0 && (
        <span
          className={clsx(styles.chip, styles.high)}
          {...tooltipAttrs(threads === 1 ? tx("1 open comment") : tx`${threads} open comments`, undefined, true)}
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
      {id}
      {mark === "approved" && <Icon name="check" size={10} className={styles.good} />}
      {mark === "changes" && <i aria-hidden="true" className={styles.changes} />}
    </button>
  );
}

/** How the ticket stands in Jira, and whose it is there. */
function Ticket({ card }: { card: TaskCard }) {
  const tx = useTx();
  const mirror = card.mirror!;
  const at = columnOf(card);
  const tone = at === "done" ? styles.good : at === "planned" ? undefined : styles.going;
  return (
    <span className={styles.ticket} {...tooltipAttrs("A Jira ticket. The team leaves it until you hand it over.")}>
      <StatusGlyph state={at} size={9} />
      <span className={tone}>{mirror.status}</span>
      <span className={styles.owner}>{mirror.kind === "assigned" ? tx("yours") : mirror.assignee}</span>
    </span>
  );
}

const CHANGED: Record<CardUpdate["kind"], IconName> = {
  comment: "review-comment",
  edited: "edit",
  moved: "edit",
  merged: "git-merge",
};

/** What changed in Jira or on the pull request since the person looked. */
function Changed({ update, now }: { update: CardUpdate; now: number }) {
  const tx = useTx();
  const { source, who, text } = update;
  const age = duration(now - update.atMs);
  return (
    <span
      className={styles.changed}
      data-update={update.kind}
      {...tooltipAttrs(`${source}: ${who ? `${who}: ` : ""}${text}`, undefined, true)}
    >
      <Icon name={CHANGED[update.kind]} size={12} />
      <span>
        {who && <b>{who} </b>}
        {update.kind === "comment" ? text : tx(text)}
      </span>
      <span className={styles.age}>{age}</span>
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
  if (isHeld(card)) return tag(tx("Held"), styles.high, hold!.text);
  if (stuck) return tag(tx("Stuck"), styles.high);
  if (checksFailed > 0)
    return tag(checksFailed === 1 ? tx("1 check failed") : tx`${checksFailed} checks failed`, styles.bad);
  if (returns > 0) return tag(tx`Sent back ${returns}×`, styles.high, tx("It did not work yet when it was tried"));
  if (card.next) return tag(tx("Next"));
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

/** Where the person is needed on one task. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, Member, TaskComment, TaskDetail } from "@/platform/ipc";
import { isFixed, waitingDecisions } from "../board/model";
import { showMessage } from "../task/open";
import { authorOf, openReply } from "./comments";
import { openNeed } from "./NeedsBadge";
import { inOneVoice } from "./voice";

export interface Need {
  key: string;
  /** A question of the team's, words that wait for the person's OK, or somebody outside who asks. */
  kind: "question" | "draft" | "asks";
  text: string;
  /** What somebody outside wrote, for where there is room to show it. */
  words?: string;
  /** What it holds up, or that it holds up nothing. */
  sub: string;
  blocking: boolean;
  tip: string;
  /** `run` opens a popover. */
  popup: boolean;
  run(anchor: HTMLElement): void;
}

/** The task that stands still until `decision` is answered; the team goes on with the others meanwhile. */
function heldBy(decision: Decision, task: number, working: boolean): number | null {
  if (decision.blocks.includes(task) || !working) return task;
  return decision.blocks[0] ?? null;
}

const plain = (text: string) => text.replace(/`/g, "").replace(/\s+/g, " ").trim();

/** The comments of a task that wait for the person: what they are about to post, then who asks. */
function ofComments(detail: TaskDetail, members: readonly Member[]): Need[] {
  const task = detail.card.id;
  const { review, mirror } = detail.card;
  const drafts: Need[] = [];
  const asks: Need[] = [];
  const answer = (c: TaskComment) => {
    openReply(task, c, "reply");
    void showMessage(c.id, task);
  };
  for (const c of detail.comments ?? []) {
    if (c.source === "teamReview") continue;
    const jira = c.source === "jira";
    const who = authorOf(c, members);
    if (c.state === "replyWaits" && c.draft && c.draft.postingMs === null) {
      drafts.push({
        key: `draft:${c.draft.id}`,
        kind: "draft",
        text: !c.text
          ? tx("Your comment waits for your OK")
          : c.draft.by === "You"
            ? tx`Your reply to ${who} waits for your OK`
            : tx`A reply to ${who} waits for your OK`,
        sub: jira ? tx("Not posted in Jira yet") : tx("Not posted on the pull request yet"),
        blocking: false,
        tip: tx`Open it in #${task}`,
        popup: false,
        run: () => void showMessage(c.id, task),
      });
    } else if (c.state === "repliedToYou") {
      const last = c.replies.findLast((r) => !r.own);
      if (!last) continue;
      const from = authorOf(last, members);
      asks.push({
        key: `asks:${last.id}`,
        kind: "asks",
        text: jira ? tx`${from} replied to you in Jira` : tx`${from} replied to you on the pull request`,
        words: plain(last.text),
        sub: tx("Not blocking"),
        blocking: false,
        tip: plain(last.text),
        popup: false,
        run: () => answer(c),
      });
    } else if (c.state === "new" && !c.own && c.decision === null && (c.namesYou || !(review || mirror))) {
      // On work that is not the team's, others write to each other: only who names the person asks them.
      asks.push({
        key: `asks:${c.id}`,
        kind: "asks",
        text: jira ? tx`${who} asks in Jira` : tx`${who} asks on the pull request`,
        words: plain(c.text),
        sub: tx("Not blocking"),
        blocking: false,
        tip: plain(c.text),
        popup: false,
        run: () => answer(c),
      });
    }
  }
  return [...drafts, ...asks];
}

/** The comment the Lead drafted for the task's Jira ticket, which only the person posts. */
function ofTicket(factory: FactorySnapshot, key: string | null | undefined): Need[] {
  const draft = key ? factory.tickets?.find((t) => t.key === key)?.draft : null;
  if (!key || !draft) return [];
  return [
    {
      key: `ticket:${key}:${draft.atMs}`,
      kind: "draft",
      text: tx`The Lead's comment for ${key} waits for your OK`,
      sub: tx("Not posted in Jira yet"),
      blocking: false,
      tip: tx`Open ${key}`,
      popup: false,
      run: () => void executeAction("factory.ticket.open", { key }),
    },
  ];
}

/**
 * Most urgent first: what holds work up, then the rest, each oldest first: the team's questions,
 * what the person is about to post in Jira or on a pull request, and who asks them there. The
 * comments are known once the task was read (`detail`).
 */
export function needsOf(factory: FactorySnapshot, task: number, detail?: TaskDetail | null): Need[] {
  if (isFixed(factory)) return [];
  const { decisions } = factory;
  const more = detail?.card.id === task ? detail.decisions.filter((d) => !decisions.some((o) => o.id === d.id)) : [];
  const card = [...factory.cards, ...factory.setAside].find((c) => c.id === task) ?? detail?.card;
  const working = card?.state === "building" || card?.state === "testing";
  const needs = waitingDecisions({ decisions: [...decisions, ...more] })
    .filter((d) => d.task === task)
    .map((d): Need => {
      const held = heldBy(d, task, working);
      return {
        key: d.id,
        kind: "question",
        text: inOneVoice(d.question),
        sub: held === null ? tx("Not blocking") : tx`Blocks #${held} until you answer`,
        blocking: held !== null,
        tip: tx("Answer it here"),
        popup: true,
        run: (anchor) => openNeed(d, anchor),
      };
    });
  const own = detail?.card.id === task ? detail : null;
  const outside = [
    ...(own ? ofComments(own, factory.members) : []),
    ...ofTicket(factory, card?.ticket ?? card?.mirror?.key),
  ];
  return [...needs.filter((n) => n.blocking), ...needs.filter((n) => !n.blocking), ...outside];
}

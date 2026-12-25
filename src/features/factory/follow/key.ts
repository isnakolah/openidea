/** What the keys of Follow do while the factory has them: there and back, a step back or on, stop at the next step. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, Member, TaskCard } from "@/platform/ipc";
import {
  notifications,
  windowFollows,
  type Follower,
} from "@/workbench/contributions";
import { calledIn } from "../shared/mentions";
import { nameOf } from "../shared/names";
import { act, onlyHere, useFactory } from "../store";
import {
  backToWork,
  isTabInFront,
  openFollow,
  showFollow,
  whatIsInFront,
} from "./go";
import { turnLook } from "./looked";
import { standingOf } from "./model";
import { followRows } from "./rows";
import { turn, useFollow } from "./store";

function takes(): boolean {
  if (!useFactory.getState().factory) return false;
  return (
    useFollow.getState().target !== null || isTabInFront() || !windowFollows()
  );
}

function toggle(): void {
  if (isTabInFront()) void backToWork();
  else if (useFollow.getState().target) void showFollow();
  else void openFollow(whatIsInFront());
}

interface AtWork {
  factory: FactorySnapshot;
  card: TaskCard;
  member: Member;
  isHeld: boolean;
}

/** Who has the followed task now, when they can be stopped or handed back. Nobody else is ever meant. */
function atWork(): AtWork | null {
  const { factory } = useFactory.getState();
  const { target, steps } = useFollow.getState();
  if (!factory || factory.paused || target?.type !== "task") return null;
  const card = factory.cards.find((c) => c.id === target.task);
  if (!card) return null;
  const newest = steps.slice(-1);
  const standing = standingOf(factory, card, newest);
  if (standing.is === "held")
    return { factory, card, member: standing.member, isHeld: true };
  const member = followRows(factory, newest).find(
    (r) => r.card?.id === card.id,
  )?.member;
  if (!member || member.state !== "working" || member.task !== card.id)
    return null;
  // The Lead answers in its own talk, and the Committer has no session that could stop.
  return member.role === "lead" || member.role === "committer"
    ? null
    : { factory, card, member, isHeld: false };
}

async function setHeld(
  { factory, card, member }: AtWork,
  hold: boolean,
): Promise<void> {
  if (!(await act({ type: "holdMember", member: member.name, hold }))) return;
  const who = calledIn(member.name, factory.members);
  const task = nameOf(card);
  // Later it may have another task: then it is not for this notice to let it go on.
  const handBack = () => {
    const now = atWork();
    if (
      now?.isHeld &&
      now.member.name === member.name &&
      now.card.id === card.id
    )
      void setHeld(now, false);
  };
  notifications().notify({
    level: "info",
    title: hold
      ? tx`${who} stops at its next step on ${task}.`
      : tx`${who} goes on with ${task}.`,
    key: "factory.follow.held",
    userInitiated: true,
    system: false,
    actions: hold ? [{ label: "Hand It Back", run: onlyHere(handBack) }] : [],
  });
}

export const factoryFollower: Follower = {
  id: "factory",
  takes,
  toggled: isTabInFront,
  toggle,
  turn: (by) => (isTabInFront() ? turn(by) : turnLook(by)),
  pause: {
    enabled: () => atWork() !== null,
    toggled: () => atWork()?.isHeld ?? false,
    run: () => {
      const now = atWork();
      if (now) void setHeld(now, !now.isHeld);
    },
  },
};

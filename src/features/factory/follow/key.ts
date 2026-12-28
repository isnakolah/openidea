/**
 * The factory behind the Follow switch and its keys: on and off, who can be followed, a step back or on,
 * stop at the next step.
 */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, Member, TaskCard } from "@/platform/ipc";
import {
  maybeEditorService,
  notifications,
  windowFollows,
  type FollowChoice,
  type Follower,
} from "@/workbench/contributions";
import { calledIn } from "../shared/mentions";
import { nameOf } from "../shared/names";
import { act, onlyHere, useFactory } from "../store";
import { isTabInFront, openFollow, stopAndClose } from "./go";
import { FOLLOW_KIND, type Target } from "./kind";
import { turnLook } from "./looked";
import { standingOf } from "./model";
import { followRows } from "./rows";
import { follow, isOn, letGo, same, turn, useFollow, whomToFollow } from "./store";

function takes(): boolean {
  if (!useFactory.getState().factory) return false;
  return useFollow.getState().target !== null || isTabInFront() || !windowFollows();
}

const LEAD: Target = { type: "lead" };

const toggle = (): void => void (isOn() ? stopAndClose() : openFollow(whomToFollow()));

/** The factory of this window, unless another tool runs the project. */
function team(): FactorySnapshot | null {
  const { factory } = useFactory.getState();
  return factory && factory.external !== "inspect" ? factory : null;
}

function works(): boolean {
  const factory = team();
  return !!factory && !factory.paused && standingOf(factory, null, []).is !== "nobody";
}

/** The Lead, each task somebody works on, and everyone. */
function choices(): FollowChoice[] {
  const factory = team();
  if (!factory) return [];
  const { target } = useFollow.getState();
  const whom = (isOn() && target) || whomToFollow();
  const choice = (to: Target, over: Pick<FollowChoice, "id" | "label" | "action" | "role" | "icon">): FollowChoice => ({
    ...over,
    current: to.type === "everyone" ? whom.type === "everyone" : same(to, whom),
    follow: () => void openFollow(to),
  });
  const tasks = followRows(factory, []).flatMap(({ card, member, group, number }) => {
    if (!card || number === null || group === "waits") return [];
    const called = nameOf(card);
    const label = `${calledIn(member.name, factory.members)}, ${called}`;
    return [
      choice(
        { type: "task", task: card.id },
        { id: `task:${card.id}`, label, action: tx`Follow ${called}`, role: member.role },
      ),
    ];
  });
  return [
    choice(LEAD, { id: "lead", label: tx("Lead"), action: tx("Follow the Lead"), role: "lead" }),
    ...tasks,
    choice(
      { type: "everyone" },
      { id: "everyone", label: tx("Everyone"), action: tx("Follow Everyone"), icon: "people" },
    ),
  ];
}

function leave(): void {
  if (!useFollow.getState().target) return;
  letGo();
  void maybeEditorService()?.closeInput?.(FOLLOW_KIND);
}

function subscribe(changed: () => void): () => void {
  const offFactory = useFactory.subscribe((s, before) => {
    if (s.factory !== before.factory) changed();
  });
  const offFollow = useFollow.subscribe((s, before) => {
    if (s.target !== before.target) changed();
  });
  return () => {
    offFactory();
    offFollow();
  };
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
  if (standing.is === "held") return { factory, card, member: standing.member, isHeld: true };
  const member = followRows(factory, newest).find((r) => r.card?.id === card.id)?.member;
  if (!member || member.state !== "working" || member.task !== card.id) return null;
  // The Lead answers in its own talk, and the Committer has no session that could stop.
  return member.role === "lead" || member.role === "committer" ? null : { factory, card, member, isHeld: false };
}

async function setHeld({ factory, card, member }: AtWork, hold: boolean): Promise<void> {
  if (!(await act({ type: "holdMember", member: member.name, hold }))) return;
  const who = calledIn(member.name, factory.members);
  const task = nameOf(card);
  // Later it may have another task: then it is not for this notice to let it go on.
  const handBack = () => {
    const now = atWork();
    if (now?.isHeld && now.member.name === member.name && now.card.id === card.id) void setHeld(now, false);
  };
  notifications().notify({
    level: "info",
    title: hold ? tx`${who} stops at its next step on ${task}.` : tx`${who} goes on with ${task}.`,
    key: "factory.follow.held",
    userInitiated: true,
    system: false,
    actions: hold ? [{ label: "Hand It Back", run: onlyHere(handBack) }] : [],
  });
}

export const factoryFollower: Follower = {
  id: "factory",
  takes,
  toggled: isOn,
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
  works,
  choices,
  leave,
  takeOver: () => follow(LEAD),
  subscribe,
};

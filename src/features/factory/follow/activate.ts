/** Follow in the workbench: its tab, the line under the work, its keys and its actions. */
import { registerActions, type Action } from "@/platform/actions";
import { tx, useI18n } from "@/platform/i18n";
import { registerEditorKind, registerFollower, registerStageLine } from "@/workbench/contributions";
import { nameOf, titleBeside } from "../shared/names";
import { useFactory } from "../store";
import { FollowLine, useFollowsHere } from "./FollowLine";
import { FollowPane } from "./FollowPane";
import { openFollow, stopAndClose, whatIsInFront } from "./go";
import { factoryFollower } from "./key";
import { FOLLOW_KIND, type Target } from "./kind";
import { isBehind } from "./model";
import { hasParts, isFollowable } from "./rows";
import { catchUp, leaveFollow, startFollowStore, stopFollowing, useFollow } from "./store";

const CATEGORY = "Software Factory";

/** `{ task }`, `{ lead: true }` or `{ everyone: true }`; for a task also `step`, or `atMs`. */
function wanted(arg: unknown): { target: Target; at: { step?: number; atMs?: number } } {
  const { task, lead, everyone, step, atMs } = (typeof arg === "object" && arg !== null ? arg : {}) as Record<
    string,
    unknown
  >;
  const number = (value: unknown) => (typeof value === "number" ? value : undefined);
  if (typeof task === "number")
    return { target: { type: "task", task }, at: { step: number(step), atMs: number(atMs) } };
  if (lead === true) return { target: { type: "lead" }, at: {} };
  return { target: everyone === true ? { type: "everyone" } : whatIsInFront(), at: {} };
}

const actions: Action[] = [
  {
    // Found as `agents.toggleFollow`, which has the shortcut.
    id: "factory.follow.open",
    title: "Follow",
    category: CATEGORY,
    icon: "follow",
    hidden: true,
    when: "factoryOpen",
    enabled: ({ arg }) => {
      const { target } = wanted(arg);
      if (target.type !== "task") return true;
      const { factory } = useFactory.getState();
      const card = factory?.cards.find((c) => c.id === target.task);
      return !!factory && !!card && (isFollowable(factory, card) || hasParts(card));
    },
    run: ({ arg }) => {
      const { target, at } = wanted(arg);
      return openFollow(target, at);
    },
  },
  {
    id: "factory.follow.everyone",
    title: "Follow Everyone",
    description: "Shows who works on what now, and who waits for you.",
    category: CATEGORY,
    icon: "follow",
    when: "factoryOpen",
    keywords: ["watch", "live", "team", "agents"],
    run: () => openFollow({ type: "everyone" }),
  },
  {
    id: "factory.follow.stop",
    title: "Stop Following",
    category: CATEGORY,
    when: "factoryOpen",
    enabled: () => useFollow.getState().target !== null,
    run: stopAndClose,
  },
  {
    id: "factory.follow.catchUp",
    title: "Catch Up",
    description: "Goes to what happens now in the work you follow, and stays with it.",
    category: CATEGORY,
    when: "factoryOpen",
    enabled: () => isBehind(useFollow.getState()),
    run: catchUp,
  },
];

/** "Follow CRT-733" in Search Everywhere, for as long as somebody works on it. */
function offerTasks(): () => void {
  let offered = "";
  let withdraw = () => {};
  const offer = () => {
    const { factory } = useFactory.getState();
    const { locale, texts } = useI18n.getState();
    const cards = factory?.cards.filter((card) => isFollowable(factory, card)) ?? [];
    const all = cards.map((card) => ({ id: card.id, name: nameOf(card), title: titleBeside(card) }));
    const now = JSON.stringify([locale, Object.keys(texts).length, all]);
    if (now === offered) return;
    offered = now;
    withdraw();
    withdraw = registerActions(
      all.map(({ id, name, title }) => ({
        id: `factory.follow.task:${id}`,
        title: tx`Follow ${name}`,
        verbatim: true,
        category: CATEGORY,
        icon: "follow",
        when: "factoryOpen",
        keywords: ["Follow", name, title],
        run: () => openFollow({ type: "task", task: id }),
      })),
    );
  };
  offer();
  const offFactory = useFactory.subscribe((s, before) => {
    if (s.factory !== before.factory) offer();
  });
  const offLocale = useI18n.subscribe(offer);
  return () => {
    offFactory();
    offLocale();
    withdraw();
  };
}

export function activateFollow(): () => void {
  const disposers = [
    startFollowStore(),
    registerEditorKind({
      kind: FOLLOW_KIND,
      component: FollowPane,
      title: () => tx("Follow"),
      icon: () => "follow",
      singleton: true,
      restorable: false,
      keepAlive: true,
      // The tab limit would end the following without a word.
      keepsState: true,
      onClose: () => {
        // A task that is done just goes.
        leaveFollow();
        stopFollowing();
      },
    }),
    registerStageLine(FollowLine, useFollowsHere),
    registerFollower(factoryFollower),
    registerActions(actions),
    offerTasks(),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

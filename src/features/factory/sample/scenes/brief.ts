/** The brief on a ticket's page: clear and waiting, with things open, and settled in one line. */
import { executeAction } from "@/platform/actions";
import type { TaskCard, TaskDetail } from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import type { InRepository } from "../../shared/repositoryTypes";
import type { Brief, WithBrief } from "../../task/brief/types";
import { briefQuestion, cancelling, emailing, refunding, row } from "../brief";
import type { Scene, Scenes } from "../current";
import { changes, storyNetwork, withNetwork, type WithKnowledge } from "../network";
import { at } from "../people";
import {
  CANCEL,
  cancelParent,
  EMAIL,
  REFUND,
  refundCard,
  reposOrders,
  reposTasks,
  reposTickets,
  TREES,
} from "../repos";
import { otherTickets } from "../story";
import { checksOf, detailOf } from "../task-parts";
import { CANCEL_CRITERIA, cancelHanded, dossier, issue, NOOR, SITE, TO_DO } from "../ticket";

const NOW = "15:12";
const NOWHERE = { state: "none" as const, path: null, branch: null, note: null, running: null };

const EMAIL_TITLE = "Email confirmation";
const EMAIL_GOAL = "A guest who orders gets an email that says what was ordered and when it is ready.";
const emailTicket = () =>
  dossier(
    issue("CRT-719", EMAIL_TITLE, {
      status: TO_DO,
      priority: "Medium",
      reporter: NOOR,
      description: EMAIL_GOAL,
    }),
  );

const link = (key: string, title: string, kind: string) => ({ key, title, kind, url: `${SITE}/browse/${key}` });

type Page = (card: TaskCard & InRepository, brief: Brief) => TaskDetail & WithBrief;

const PAGES: Record<number, Page> = {
  [CANCEL]: (card, brief) => ({
    ...detailOf(card, {
      ...cancelHanded(CANCEL),
      ticket: link("CRT-820", card.title, "Story"),
      checks: checksOf(CANCEL_CRITERIA),
      workspace: NOWHERE,
    }),
    brief,
  }),
  [EMAIL]: (card, brief) => ({
    ...detailOf(card, {
      ticket: link("CRT-719", card.title, "Story"),
      goal: EMAIL_GOAL,
      checks: checksOf(["It says what was ordered", "It says when it is ready", "It is sent once"]),
      moves: [{ state: "planned", atMs: at("13:36") }],
      workspace: NOWHERE,
    }),
    brief,
  }),
  [REFUND]: (card, brief) => ({
    ...reposTasks()[REFUND]!,
    card,
    brief,
    workspace: card.state === "building" ? { ...NOWHERE, state: "ready", ...TREES[REFUND]! } : NOWHERE,
  }),
};

function scene(card: TaskCard & InRepository, brief: Brief, over: Partial<Scene>): Scene {
  setNow(at(NOW));
  const kept = changes().filter((c) => brief.kept.some((k) => k.id === c.id));
  const network = storyNetwork({ changes: kept.map((c) => ({ ...c, seen: true })) });
  const base = reposOrders();
  const asked = brief.state === "waits" ? [briefQuestion(card.id, brief)] : [];
  const page = PAGES[card.id]!(card, brief);
  const isBuilt = card.state === "building";
  const made: Scene & WithKnowledge = {
    factory: withNetwork(
      {
        ...base,
        cards: base.cards.map((c) => (c.id === card.id ? card : c)),
        members: isBuilt ? base.members : base.members.filter((m) => m.task !== card.id),
        decisions: [...base.decisions, ...asked],
      },
      network,
    ),
    network,
    tasks: { ...reposTasks(), [card.id]: { ...page, decisions: asked } },
    tickets: { ...otherTickets(), ...reposTickets(), "CRT-719": emailTicket() },
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      await executeAction("factory.task.open", { task: card.id });
    },
    ...over,
  };
  return made;
}

const cancelCard = (over: Partial<TaskCard> = {}) =>
  cancelParent({ state: "planned", line: "", parts: null, order: 0, sinceMs: at("14:12"), ...over });

const emailCard = (over: Partial<TaskCard> = {}) => ({
  ...refundCard({
    id: EMAIL,
    title: EMAIL_TITLE,
    ticket: "CRT-719",
    state: "planned",
    line: "",
    people: [],
    order: 1,
    checksTotal: 3,
    sinceMs: at("13:40"),
    ...over,
  }),
  repository: "notify",
});

const idleRefund = () =>
  refundCard({ state: "planned", line: "", people: [], order: 0, sinceMs: at("14:57") });

const DARK: Partial<Scene> = { dark: true };
const LIGHT: Partial<Scene> = { light: true };

const clear = (over: Partial<Scene>, brief: Partial<Brief> = {}) => scene(cancelCard(), cancelling(brief), over);
const waits = (over: Partial<Scene>) => scene(emailCard(), emailing(), over);

/** Three more than the ticket has, one of them open: as many as the page has to hold. */
const many = (): Partial<Brief> => ({
  rows: [
    ...cancelling().rows,
    row("loyalty", "affected", "Points of a cancelled order would stay"),
    row("menu", "notAffected", "Has the dishes, not the orders"),
    row("delivery-routes", "unread", "The driver may be on the way when a guest cancels, and nobody would say so", [], {
      needed: true,
    }),
  ],
  read: 10,
});

const failed: Partial<Brief> = {
  state: "failed",
  rows: [],
  trouble: "It did not answer in time.",
};

export const briefScenes: Scenes = {
  BriefClear: () => clear(LIGHT),
  BriefClearDark: () => clear(DARK),
  BriefWaits: () => waits(DARK),
  BriefWaitsLight: () => waits(LIGHT),
  BriefUnread: () => scene(refundCard(), refunding(), LIGHT),
  BriefUnreadDark: () => scene(refundCard(), refunding(), DARK),
  BriefNarrow: () => clear({ ...DARK, width: 900 }, many()),
  BriefReading: () => scene(cancelCard(), cancelling({ state: "reading", rows: [], questions: [], steps: [] }), DARK),
  BriefFailed: () =>
    scene({ ...idleRefund(), repository: null }, refunding(failed), DARK),
  BriefApproved: () =>
    scene(
      emailCard({ line: "Starts when a Builder is free" }),
      emailing({
        state: "approved",
        approvedMs: at("14:20"),
        rows: emailing().rows.map((r) => (r.needed ? { ...r, without: true, byYou: true } : r)),
        kept: [{ id: "contracts", text: "`shared-contracts` joined Repositories, read only", undone: false }],
      }),
      LIGHT,
    ),
};

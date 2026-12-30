/** The factory's part of the Agents window and tab: the Lead's one conversation, and one row per task. */
import { t, tx } from "@/platform/i18n";
import type { MenuItem } from "@/ui";
import { executeAction } from "@/platform/actions";
import {
  notifications,
  registerAgentSource,
  registerEditorBanner,
  registerSessionHeaderItem,
  type AgentRecipient,
  type AgentRow,
  type AgentSource,
  type EditorInput,
} from "@/workbench/contributions";
import { LeadHeader, LeadPanel, LeadTitle } from "../board/Lead";
import { cardMenu } from "../board/menu";
import { isFixed } from "../board/model";
import { BOARD, PLAN } from "../board/tabs";
import { showWait } from "../board/waits";
import { PageBar } from "../board/WorkBar";
import { DESIGN_KIND } from "../design/kind";
import { MANAGE_TAB } from "../manage/state";
import { useSetup } from "../setup/store";
import { worded } from "../shared/hostWords";
import { plainNames, taskName, taskTitle } from "../shared/names";
import { loadTask, useFactory } from "../store";
import { TASK_KIND, type TaskTab } from "../task/places";
import { LeadCompose } from "./Compose";
import { planning } from "./planning";
import { askOfRow, isLeadRow, LEAD_ROW, planningRow, rowsOf, taskOfRow, taskRow } from "./rows";
import { SessionDesign } from "./SessionDesign";
import { leadViews, taskViews, type TaskFacts } from "./views";
import { startHolding } from "./held";
import { useWorktreeBanner, WorktreeBar } from "./WorktreeBar";

export const TEAM_TAB = "factory.team";

const LEAD_PAGES = new Set([BOARD, PLAN, DESIGN_KIND]);
/** Pages about the factory itself, opened from More. */
const OTHER_PAGES = new Set([MANAGE_TAB, TEAM_TAB, "factory.setup", "factory.runner"]);

const cardOf = (task: number | null) => {
  const { factory } = useFactory.getState();
  return factory?.cards.find((c) => c.id === task) ?? factory?.setAside.find((c) => c.id === task);
};

function factsOf(key: string): TaskFacts | null {
  const { factory, details } = useFactory.getState();
  const task = taskOfRow(key);
  const card = cardOf(task);
  return factory && card ? { factory, card, detail: details.get(card.id) } : null;
}

/** Times in the rows ("12 min") are as old as this at most. */
const REFRESH_MS = 30_000;
let made: { of: unknown; at: number; rows: readonly AgentRow[] } = { of: null, at: 0, rows: [] };
let moment = 0;

function rows(): readonly AgentRow[] {
  const { factory } = useFactory.getState();
  const setup = planning();
  const of = factory ?? setup;
  if (made.of !== of || made.at !== moment)
    made = { of, at: moment, rows: factory ? rowsOf(factory) : setup ? [planningRow(setup)] : [] };
  return made.rows;
}

function subscribe(listener: () => void): () => void {
  const off = useFactory.subscribe((s, before) => {
    if (s.factory !== before.factory || s.details !== before.details) listener();
  });
  const offSetup = useSetup.subscribe((s, before) => {
    if (s.setup !== before.setup) listener();
  });
  const timer = setInterval(() => {
    moment++;
    listener();
  }, REFRESH_MS);
  return () => {
    off();
    offSetup();
    clearInterval(timer);
  };
}

function onPick(key: string): void {
  const task = taskOfRow(key);
  const asked = askOfRow(key);
  const { factory } = useFactory.getState();
  if (asked !== null && factory) showWait(factory.projectId, asked);
  useFactory.setState((s) => ({ openTask: task, selected: task ?? s.selected }));
  if (task === null) return;
  void loadTask(task).catch((error: unknown) =>
    notifications().notify({
      level: "error",
      title: tx`Can't open ${taskName(task)}`,
      body: plainNames(worded(error instanceof Error ? error.message : String(error))),
    }),
  );
}

function recipients(): readonly AgentRecipient[] {
  const { factory } = useFactory.getState();
  if (!factory || factory.external === "inspect") return [];
  return [
    {
      id: LEAD_ROW,
      group: tx("Your project"),
      title: tx("Lead"),
      detail: tx("Plans it and gets it done"),
      Compose: LeadCompose,
    },
  ];
}

const open = (section: string) => () => void executeAction(`factory.manage.${section}`);

function more(): MenuItem[] {
  const { factory } = useFactory.getState();
  if (!factory) return [];
  return [
    { kind: "header", label: "Software Factory" },
    { label: "Team", icon: "people", run: () => void executeAction("factory.team.open", {}) },
    { label: "Limits and Use", icon: "toolwindow-profiler", run: open("usage") },
    { label: "Versions", icon: "commit", run: open("versions") },
    { label: "Skills", icon: "skills", run: open("skills") },
    { label: "Access Given", icon: "lock", run: open("access") },
    { label: "Your Edits", icon: "edit", run: open("edits") },
    { label: t("factory.sources"), icon: "list", run: open("sources") },
    { label: "Search the History…", icon: "search", run: open("memory") },
    { label: "Factory Settings", icon: "settings", run: open("team") },
  ];
}

/** While a factory is set up, its Lead already answers questions about the plan. */
const hasLead = () => !!useFactory.getState().factory || planning() !== null;

export const factorySource: AgentSource = {
  id: "factory",
  order: 0,
  rows,
  subscribe,
  owns: (key) => (isLeadRow(key) ? hasLead() : !!useFactory.getState().factory && cardOf(taskOfRow(key)) !== undefined),
  home: () => (hasLead() ? LEAD_ROW : null),
  takes: ({ kind }: EditorInput) => {
    // Without a factory Work has no views, so the design book stands beside it.
    if (kind === DESIGN_KIND && !useFactory.getState().factory) return false;
    // A task has a tab of its own.
    if (LEAD_PAGES.has(kind) || OTHER_PAGES.has(kind)) return true;
    // With a factory the project's browser and its running game are views of the work.
    const { factory } = useFactory.getState();
    return !!factory && (kind === "browser" || kind === factory.kind.surface);
  },
  rowOf: (input) => {
    if (input.kind === TASK_KIND) return (input.data as TaskTab).task ? taskRow((input.data as TaskTab).task) : null;
    return LEAD_PAGES.has(input.kind) ? LEAD_ROW : null;
  },
  views: (key) => {
    if (isLeadRow(key)) return leadViews(useFactory.getState().factory?.kind.surface);
    const facts = factsOf(key);
    return facts ? taskViews(facts) : [];
  },
  drawsViews: (input) => input.kind === BOARD,
  barOf: () => (useFactory.getState().factory ? PageBar : undefined),
  first: (key) => (isLeadRow(key) ? "board" : "overview"),
  tabTitle: (key) => {
    const card = cardOf(taskOfRow(key));
    return card ? taskTitle(card) : tx("Work");
  },
  tabIcon: (key) => (taskOfRow(key) === null ? "board-columns" : "people"),
  onPick,
  // One Lead for everything: its conversation stays while a task is looked at.
  Conversation: LeadPanel,
  whole: { row: LEAD_ROW, Title: LeadTitle },
  Tools: LeadHeader,
  menu: (key) => {
    const { factory } = useFactory.getState();
    const card = cardOf(taskOfRow(key));
    if (!factory || !card) return [];
    const planned = factory.cards
      .filter((c) => c.state === "planned")
      .sort((a, b) => a.order - b.order || a.id - b.id)
      .map((c) => c.id);
    return cardMenu(card, { planned, offline: !factory.host.connected, fixed: isFixed(factory) });
  },
  recipients,
  more,
};

export function activatePlace(): () => void {
  const stop = [
    registerAgentSource(factorySource),
    registerEditorBanner({ id: "factory.worktree", order: 6, useBanner: useWorktreeBanner, component: WorktreeBar }),
    registerSessionHeaderItem({ id: "factory.design", order: 30, placement: "transcript", component: SessionDesign }),
    startHolding(),
  ];
  return () => stop.forEach((s) => s());
}

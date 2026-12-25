import { createElement, useEffect } from "react";
import { registerActions } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { tx, useI18n } from "@/platform/i18n";
import {
  notifyTabTitlesChanged,
  provideBeforeClose,
  provideSessionWork,
  registerEditorKind,
  registerOverlay,
  registerStatusItem,
  registerUndoHandler,
  AGENTS_WINDOW,
  editorService,
  hasUnsavedEdits,
  maybeEditorService,
  pickAgent,
  settleUnsavedEdits,
  toolWindowService,
} from "@/workbench/contributions";
import { writeToLead } from "../place/Conversation";
import { LEAD_ROW } from "../place/rows";
import { TEAM_TAB } from "../place/source";
import { isSettingUp, onBegun, putAway } from "../setup/page/begun";
import { useSetup } from "../setup/store";
import { act, useFactory } from "../store";
import { BoardEditor } from "./Board";
import { focusCard } from "./menu";
import { isFixed, NO_FILTER } from "./model";
import { startAnnouncing } from "./notify";
import { PlanEditor } from "./Plan";
import { askBeforeQuit, resumeAfterQuit } from "./leaving";
import { QuitDialog } from "./Quit";
import { sessionWork } from "./sessions";
import { FactoryActivity, FactoryAttention, FactoryCrumbs } from "./Status";
import { StandupView } from "./Standup";
import { copyStandup, writeAgain } from "./standupView";
import { BOARD, keepTabs, openTab, PLAN } from "./tabs";
import { TeamEditor } from "./Team";
import { keepKept } from "./kept";
import { useTeamView } from "./teamView";
import { undoOnBoard } from "./undo";
import { usePlanView } from "./planView";
import { keepUpdatedSaid } from "./updated";
import { keepSeen, markSeen, readOutside } from "./updates";
import { setView, viewOf } from "./view";
import { openWorkView, registerWorkView } from "./workViews";

const changeable = () => {
  const { factory } = useFactory.getState();
  return !!factory && !isFixed(factory);
};

/** Whether the project has a factory, for keys and menus; while another checkout is read, what was known stays. */
function keepContext(): () => void {
  const follow = () => {
    const { factory, unread } = useFactory.getState();
    // Work then says why, and offers to try again.
    setContext("factoryUnread", factory === undefined && unread !== null);
    if (factory !== undefined) setContext("factoryOpen", factory !== null);
    // On its way to a factory: Work shows the setup.
    setContext("factorySetup", factory === null && isSettingUp());
  };
  follow();
  const off = useFactory.subscribe(
    (s, before) => (s.factory !== before.factory || s.unread !== before.unread) && follow(),
  );
  const offSetup = useSetup.subscribe((s, before) => s.setup !== before.setup && follow());
  const offBegun = onBegun(follow);
  return () => {
    off();
    offSetup();
    offBegun();
    setContext("factoryOpen", false);
    setContext("factoryUnread", false);
    setContext("factorySetup", false);
  };
}

/** The live view of every task in earlier versions, in the tabs of a session saved then: Work comes in its place. */
const EARLIER_LIVE = "factory.live";

function EarlierLive(): null {
  useEffect(() => {
    void openTab(BOARD).then(() => maybeEditorService()?.closeInput?.(EARLIER_LIVE));
  }, []);
  return null;
}

export function activateBoard(): () => void {
  const disposers = [
    provideBeforeClose(askBeforeQuit),
    provideSessionWork(sessionWork),
    registerEditorKind({
      kind: BOARD,
      component: BoardEditor,
      title: () => tx("Work"),
      icon: () => "board-columns",
      restorable: true,
      singleton: true,
      keepAlive: true,
      pinnedByDefault: true,
      onClose: putAway,
      isBusy: hasUnsavedEdits,
      confirmBusyClose: settleUnsavedEdits,
    }),
    registerEditorKind({
      kind: PLAN,
      component: PlanEditor,
      title: () => tx("Plan"),
      icon: () => "document",
      restorable: true,
      singleton: true,
      keepAlive: true,
      pinnedByDefault: true,
    }),
    registerEditorKind({
      kind: EARLIER_LIVE,
      component: EarlierLive,
      title: () => tx("Work"),
      icon: () => "board-columns",
    }),
    registerEditorKind({
      kind: TEAM_TAB,
      component: TeamEditor,
      title: () => tx("Team"),
      icon: () => "people",
      restorable: true,
      singleton: true,
    }),
    registerWorkView({ id: "standup", render: () => createElement(StandupView) }),
    registerStatusItem({
      id: "factory.crumbs",
      align: "left",
      priority: 1,
      component: FactoryCrumbs,
      title: "Software Factory: Place",
    }),
    registerStatusItem({
      id: "factory.attention",
      align: "right",
      priority: 20,
      component: FactoryAttention,
      title: "Software Factory: Needs You",
    }),
    registerStatusItem({
      id: "factory.activity",
      align: "right",
      priority: 21,
      component: FactoryActivity,
      title: "Software Factory: Team",
    }),
    registerActions([
      {
        id: "factory.board.open",
        title: "Work",
        description: "Shows the board as it was left",
        category: "Software Factory",
        icon: "board-columns",
        keywords: ["board", "cards", "tasks", "kanban", "software factory"],
        when: "factoryOpen || factoryKept || factoryUnread || factorySetup",
        keyWhen: "factoryOpen || factoryKept || factoryUnread || factorySetup",
        // `{ task }`: with the keyboard on that card.
        run: async ({ arg }) => {
          await openWorkView("board");
          const task = (arg as { task?: unknown } | undefined)?.task;
          if (typeof task === "number") focusCard(task);
        },
      },
      {
        id: "factory.board.done",
        title: "Show or Collapse Done",
        description: "The board's last column: every finished task, or a strip with their number",
        category: "Software Factory",
        keywords: ["finished", "column", "board"],
        when: "factoryOpen",
        run: async ({ arg }) => {
          const project = useFactory.getState().factory?.projectId;
          if (!project) return;
          const open = (arg as { open?: boolean } | undefined)?.open ?? !viewOf(project).doneOpen;
          setView(project, { doneOpen: open });
          await openWorkView("board");
        },
      },
      {
        id: "factory.board.newTask",
        title: "New Factory Task…",
        description: "Writes a card by hand",
        category: "Software Factory",
        icon: "plus",
        keywords: ["card", "add", "plan"],
        when: "factoryOpen",
        enabled: changeable,
        run: async () => {
          await openWorkView("board");
          const project = useFactory.getState().factory?.projectId;
          if (project) setView(project, { adding: true });
        },
      },
      {
        id: "factory.updates.show",
        title: "Show Only Updates",
        description: "The cards that changed in Jira or Azure DevOps since you last looked",
        category: "Software Factory",
        keywords: ["jira", "azure devops", "changes", "filter"],
        when: "factoryOpen",
        run: async () => {
          const project = useFactory.getState().factory?.projectId;
          if (project) setView(project, { filter: { ...NO_FILTER, updates: true }, searching: false });
          await openWorkView("board");
        },
      },
      {
        id: "factory.updates.seen",
        title: "Mark Every Update as Seen",
        category: "Software Factory",
        when: "factoryOpen",
        enabled: () => changeable() && useFactory.getState().factory!.cards.some((c) => c.update),
        run: async () => void (await markSeen([])),
      },
      {
        id: "factory.outside.read",
        title: "Read Jira and Azure DevOps Now",
        category: "Software Factory",
        icon: "refresh",
        keywords: ["sync", "refresh", "tickets", "pull requests"],
        when: "factoryOpen",
        run: readOutside,
      },
      {
        id: "factory.standup.open",
        title: "Standup",
        description: "What was done, what moves, what is held up and what comes next, in plain words",
        category: "Software Factory",
        icon: "list",
        keywords: ["summary", "daily", "progress", "report", "done"],
        when: "factoryOpen",
        run: () => openWorkView("standup"),
      },
      {
        id: "factory.standup.copy",
        title: "Copy the Standup as Text",
        category: "Software Factory",
        icon: "copy",
        keywords: ["summary", "chat"],
        when: "factoryOpen",
        run: () => copyStandup("text"),
      },
      {
        id: "factory.standup.copyMarkdown",
        title: "Copy the Standup as Markdown",
        category: "Software Factory",
        icon: "copy",
        keywords: ["summary", "ticket"],
        when: "factoryOpen",
        run: () => copyStandup("markdown"),
      },
      {
        id: "factory.standup.refresh",
        title: "Write the Standup Again",
        description: "The Lead writes it from the record as it is now",
        category: "Software Factory",
        icon: "refresh",
        when: "factoryOpen",
        enabled: changeable,
        run: writeAgain,
      },
      {
        id: "factory.plan.open",
        title: "Plan",
        description: "What was agreed, the stages and the tasks in order",
        category: "Software Factory",
        icon: "document",
        keywords: ["roadmap", "backlog", "stages", "scope"],
        when: "factoryOpen",
        run: () => {
          usePlanView.setState({ view: "plan" });
          return openTab(PLAN);
        },
      },
      {
        // The Factory tab's Retrospective opens here; that one is the action people see.
        id: "factory.plan.retro",
        title: "Show the Retrospective",
        category: "Software Factory",
        hidden: true,
        when: "factoryOpen",
        run: () => {
          usePlanView.setState({ view: "retro" });
          return openTab(PLAN);
        },
      },
      {
        id: "factory.lead.open",
        title: "Lead",
        description: "Your conversation with the Lead and what waits for you",
        category: "Software Factory",
        icon: "toolwindow-comments",
        keywords: ["ask", "update", "decision", "question"],
        when: "factoryOpen",
        run: ({ arg }) => {
          if ((arg as { write?: boolean } | undefined)?.write) return writeToLead(null);
          pickAgent(LEAD_ROW, { quiet: true });
          toolWindowService().show(AGENTS_WINDOW, true);
        },
      },
      {
        id: "factory.team.open",
        title: "Team",
        description: "Who is on what, with which model",
        category: "Software Factory",
        icon: "people",
        keywords: ["members", "builder", "tester", "model"],
        when: "factoryOpen",
        run: ({ arg }) => {
          const member = (arg as { member?: string } | undefined)?.member;
          if (member !== undefined) useTeamView.setState({ member });
          return editorService().openInput({ kind: TEAM_TAB, key: TEAM_TAB }, { focus: true });
        },
      },
      {
        id: "factory.message",
        title: "Write to the Lead",
        description: "Puts the caret in the message box: about the open task, or about the whole work",
        category: "Software Factory",
        keywords: ["message", "ask", "chat"],
        when: "factoryOpen",
        // The same key goes to a line in the editor and to the prompt of an ordinary session.
        keyWhen: "factoryOpen && !editorFocus && !agentSessionFocus",
        run: () => writeToLead(useFactory.getState().openTask),
      },
      {
        id: "factory.pause",
        title: "Pause the Factory",
        description: "Everyone stops at the next safe point. Every step so far is saved.",
        category: "Software Factory",
        icon: "pause",
        when: "factoryOpen",
        enabled: () => changeable() && !useFactory.getState().factory!.paused,
        run: async () => void (await act({ type: "pause", reason: null })),
      },
      {
        id: "factory.resume",
        title: "Resume the Factory",
        category: "Software Factory",
        icon: "resume",
        when: "factoryOpen",
        enabled: () => changeable() && useFactory.getState().factory!.paused,
        run: async () => void (await act({ type: "resume" })),
      },
    ]),
    registerOverlay({ id: "factory.quit", component: QuitDialog }),
    resumeAfterQuit(),
    // Edit › Undo; ⌘Z itself is the board's own.
    registerUndoHandler((command, focused) => command === "undo" && undoOnBoard(focused)),
    keepContext(),
    keepTabs(),
    keepKept(),
    keepSeen(),
    startAnnouncing(),
    keepUpdatedSaid(),
    useI18n.subscribe(notifyTabTitlesChanged),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

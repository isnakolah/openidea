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
  registerToolWindow,
  toolWindowService,
} from "@/workbench/contributions";
import { focusMessageBox } from "../shared/Message";
import { act, useFactory } from "../store";
import { BoardEditor } from "./Board";
import { LeadHeader, LeadPanel } from "./Lead";
import { isFixed, waitingDecisions } from "./model";
import { startAnnouncing } from "./notify";
import { PlanEditor } from "./Plan";
import { askBeforeQuit, resumeAfterQuit } from "./leaving";
import { QuitDialog } from "./Quit";
import { sessionWork } from "./sessions";
import { FactoryActivity, FactoryAttention } from "./Status";
import { BOARD, keepTabs, openTab, PLAN } from "./tabs";
import { TeamHeader, TeamPanel } from "./Team";
import { keepKept } from "./kept";
import { useTeamView } from "./teamView";
import { usePlanView } from "./planView";
import { setView } from "./view";

const LEAD = "factory-lead";
const TEAM = "factory-team";

/** How many questions wait; the stripe says so also while the window is hidden. */
const useWaiting = () => useFactory((s) => (s.factory ? waitingDecisions(s.factory).length || null : null));

/** The caret goes to the box once the panel is drawn. */
function write(tries = 20) {
  if (focusMessageBox() || tries === 0) return;
  requestAnimationFrame(() => write(tries - 1));
}

const changeable = () => {
  const { factory } = useFactory.getState();
  return !!factory && !isFixed(factory);
};

/** Tool windows of the factory: registered while the project has one. */
function keepWindows(): () => void {
  let remove: (() => void) | null = null;
  const follow = () => {
    const { factory, unread } = useFactory.getState();
    // Work then says why, and offers to try again.
    setContext("factoryUnread", factory === undefined && unread !== null);
    // While another checkout is read, what is there stays.
    if (factory === undefined) return;
    setContext("factoryOpen", factory !== null);
    if (factory && !remove) {
      const off = [
        registerToolWindow({
          id: LEAD,
          title: "Lead",
          icon: "toolwindow-comments",
          anchor: "right",
          order: 1,
          size: 360,
          component: LeadPanel,
          headerActions: LeadHeader,
          useBadge: useWaiting,
        }),
        registerToolWindow({
          id: TEAM,
          title: "Team",
          icon: "people",
          anchor: "right",
          order: 3,
          size: 360,
          component: TeamPanel,
          headerActions: TeamHeader,
        }),
      ];
      remove = () => off.forEach((d) => d());
    } else if (!factory && remove) {
      remove();
      remove = null;
    }
  };
  follow();
  const off = useFactory.subscribe((s, before) => {
    if (!!s.factory !== !!before.factory || s.factory === null || s.unread !== before.unread) follow();
  });
  return () => {
    off();
    remove?.();
    setContext("factoryOpen", false);
    setContext("factoryUnread", false);
  };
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
        when: "factoryOpen || factoryKept || factoryUnread",
        keyWhen: "factoryOpen || factoryKept || factoryUnread",
        run: async () => {
          const project = useFactory.getState().factory?.projectId;
          if (project) setView(project, { resume: false });
          await openTab(BOARD);
        },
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
        description: "The Lead's update, your conversation with it and what waits for you",
        category: "Software Factory",
        icon: "toolwindow-comments",
        keywords: ["ask", "update", "decision", "question"],
        when: "factoryOpen",
        run: ({ arg }) => {
          const writing = (arg as { write?: boolean } | undefined)?.write === true;
          toolWindowService().show(LEAD, !writing);
          if (writing) write();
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
          toolWindowService().show(TEAM, true);
        },
      },
      {
        id: "factory.message",
        title: "Write to the Team",
        description: "Puts the caret in the message box on screen, or in the Lead's",
        category: "Software Factory",
        keywords: ["message", "ask", "chat"],
        when: "factoryOpen",
        // The same key goes to a line in the editor and to the prompt of an ordinary session.
        keyWhen: "factoryOpen && !editorFocus && !agentSessionFocus",
        run: () => {
          if (focusMessageBox()) return;
          toolWindowService().show(LEAD, false);
          write();
        },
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
    keepWindows(),
    keepTabs(),
    keepKept(),
    startAnnouncing(),
    useI18n.subscribe(notifyTabTitlesChanged),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

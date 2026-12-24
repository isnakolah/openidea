/**
 * Shell services and built-in contributions. Call before `activateFeatures()`
 * so features can rely on the tool window and notification services.
 */
import { installToolWindowAvailability } from "./toolwindows/availability";
import { openPolicy } from "./projectWindow";
import type { ProjectInfo } from "@/bindings";
import { setContext } from "@/platform/context";
import { isRemoteWindow, projectLocation, useRemote } from "@/platform/remote";
import { projectIdentity, useProject } from "@/platform/project";
import { featuresReady, featuresReadyNow } from "@/platform/startupReadiness";
import {
  provideNotificationService,
  provideToolWindowService,
  registerOverlay,
  registerStatusItem,
  registerTitleItem,
  registerToolWindow,
  registerWorkbenchBanner,
  useWorkPlaces,
} from "./contributions";
import { installBrowserGuards } from "./browserGuards";
import { installDistractionFree } from "./distractionFree";
import { installPresentationMode } from "./presentationMode";
import { installZenMode } from "./zenMode";
import { installNarrowWindow } from "./narrowWindow";
import { installFileDrop } from "./fileDrop";
import { installFocusTracking } from "./focus";
import { installFocusScopeTracking } from "@/ui/focusScope";
import { clearProjectNotifications, installNotifyEvents, notificationServiceImpl } from "./notificationStore";
import { NOTIFICATIONS_TOOL_WINDOW, NotificationsToolWindow, useUnreadNotifications } from "./Notifications";
import { loadPlatformInfo } from "@/platform/platformInfo";
import { registerShellActions } from "./shellActions";
import { MainToolbarDialogHost } from "./MainToolbarDialog";
import { PLACE_WIDGET } from "./mainToolbar";
import { PlaceItem } from "./PlaceItem";
import { BackgroundTasksHost, StatusInfo, TaskStatus } from "./StatusBar";
import { newsCommand, StatusNews } from "./StatusNews";
import { registerActions } from "@/platform/actions";
import { installTaskEvents } from "./tasks";
import { installClearConsoleAction } from "./clearConsole";
import { installToolWindowActions } from "./toolwindows/actions";
import { installToolWindowLayoutsSync, loadProjectToolWindowLayout } from "./toolwindows/layouts";
import { installToolWindowLayoutSync, setFocusedToolWindow, toolWindowServiceImpl } from "./toolwindows/store";
import { TabColorPicker } from "./TabColorPicker";
import { WebConnectionBanner } from "./WebConnectionBanner";
import { installWebSessionGuard } from "./webSessionGuard";

/** The place button before Build and Run, while the project has a factory. */
function installPlaceItem(): () => void {
  let dispose: (() => void) | null = null;
  const sync = (factory: boolean) => {
    if (factory && !dispose) {
      dispose = registerTitleItem({
        id: PLACE_WIDGET,
        title: "Place Widget",
        icon: "folder",
        align: "right",
        // Just before Build (-1) and Run (0).
        priority: -2,
        component: PlaceItem,
      });
    } else if (!factory && dispose) {
      dispose();
      dispose = null;
    }
  };
  sync(useWorkPlaces.getState().factory);
  const stop = useWorkPlaces.subscribe((s) => sync(s.factory));
  return () => {
    stop();
    sync(false);
  };
}

export function activateWorkbench(): () => void {
  provideToolWindowService(toolWindowServiceImpl);
  provideNotificationService(notificationServiceImpl);
  void loadPlatformInfo();

  const syncProjectContext = () => {
    const project = useProject.getState().project;
    setContext("projectLocal", !!project && !isRemoteWindow() && !useProject.getState().lightEdit);
    setContext("projectRemote", !!project && isRemoteWindow());
    setContext("workspaceOpen", !!project?.workspace);
    setContext("projectAttached", !!project?.workspace && project.workspace.projects[0] === project.root);
    setContext("workspaceContainer", !!project?.workspace && project.workspace.projects[0] !== project.root);
    setContext("projectOpenAsk", openPolicy() === "ask");
  };
  // Synchronous so the frame's first render after opening already has the project's layout.
  // A project's checkouts share one layout: its scope is the project, not the worktree shown.
  const layoutScope = (project: ProjectInfo | null) =>
    projectLocation(isRemoteWindow() ? project?.root : projectIdentity(project));
  let prevLocation = layoutScope(useProject.getState().project);
  let layoutRequest = 0;
  const onProject = (scope: string | null) => {
    setContext("projectOpen", scope !== null);
    syncProjectContext();
    setContext("lightEdit", useProject.getState().lightEdit);
    if (scope !== null) {
      if (featuresReadyNow()) loadProjectToolWindowLayout(scope);
      else {
        // Tool windows register with their features; load the saved layout once they are all in.
        const request = ++layoutRequest;
        void featuresReady().then(() => {
          if (request !== layoutRequest) return;
          if (projectLocation(useProject.getState().project?.root) !== scope) return;
          loadProjectToolWindowLayout(scope);
        });
      }
    } else layoutRequest++;
  };
  onProject(prevLocation);
  const unsubProject = useProject.subscribe((s, prev) => {
    syncProjectContext();
    const nextLocation = layoutScope(s.project);
    if (nextLocation === prevLocation && s.lightEdit === prev.lightEdit) return;
    prevLocation = nextLocation;
    // The previous project's notifications (and their actions) no longer apply.
    if (prev.project) clearProjectNotifications();
    onProject(nextLocation);
  });

  const disposers = [
    unsubProject,
    useRemote.subscribe(syncProjectContext),
    registerShellActions(),
    installToolWindowActions(),
    installClearConsoleAction(),
    installToolWindowLayoutsSync(),
    installToolWindowLayoutSync(),
    installToolWindowAvailability(),
    installDistractionFree(),
    installZenMode(),
    installPresentationMode(),
    installNarrowWindow(),
    installFocusTracking(setFocusedToolWindow),
    installFocusScopeTracking(),
    installTaskEvents(),
    installNotifyEvents(),
    installBrowserGuards(),
    installWebSessionGuard(),
    installFileDrop(),
    installPlaceItem(),
    registerWorkbenchBanner({ id: "workbench.webConnection", component: WebConnectionBanner }),
    registerOverlay({ id: "workbench.customizeToolbar", component: MainToolbarDialogHost }),
    registerOverlay({ id: "workbench.backgroundTasks", component: BackgroundTasksHost }),
    registerOverlay({ id: "workbench.projectColor", component: TabColorPicker }),
    // In the Background: the project's work out of sight, after the news and before the file group.
    registerStatusItem({
      id: "workbench.tasks",
      align: "right",
      priority: -50,
      component: TaskStatus,
      lightEdit: true,
    }),
    registerStatusItem({ id: "workbench.info", align: "left", priority: 5, component: StatusInfo, lightEdit: true }),
    // A notice: first at the left, where the path is without it (StatusBar.tsx). Untitled, so it can't be hidden.
    registerStatusItem({ id: "workbench.news", align: "left", priority: -100, component: StatusNews }),
    registerActions([
      {
        id: "workbench.news.next",
        title: "Next Notification",
        description: "Shows the next item of the news in the status bar.",
        category: "Notifications",
        run: () => void newsCommand("next"),
      },
      {
        id: "workbench.news.previous",
        title: "Previous Notification",
        description: "Shows the previous item of the news in the status bar.",
        category: "Notifications",
        run: () => void newsCommand("previous"),
      },
      {
        id: "workbench.news.open",
        title: "Open Notification",
        description: "Opens what the status bar's news item is about: its file at the line, or its first action.",
        category: "Notifications",
        run: () => void newsCommand("open"),
      },
      {
        id: "workbench.news.fix",
        title: "Fix Notification with Claude",
        description: "Hands the problem the status bar's news item reports to the chat you're in.",
        category: "Notifications",
        when: "projectOpen",
        run: () => void newsCommand("fix"),
      },
      {
        id: "workbench.news.hide",
        title: "Hide Notifications Until Something New",
        category: "Notifications",
        run: () => void newsCommand("hide"),
      },
    ]),
    registerToolWindow({
      id: NOTIFICATIONS_TOOL_WINDOW,
      title: "Notifications",
      icon: "bell",
      anchor: "right",
      order: 0,
      component: NotificationsToolWindow,
      useBadge: useUnreadNotifications,
    }),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

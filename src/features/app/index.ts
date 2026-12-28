/**
 * Desktop shell integration: native menu bridge, multi-window, window title,
 * close / quit guards, About, Keymap Reference, logs, update check and i18n wiring.
 */
import { installCheckoutActivity } from "./checkoutActivity";
import { registerMenuGroup, registerOverlay, registerStatusItem } from "@/workbench/contributions";
import { AboutOverlay } from "./AboutDialog";
import { appActions, updateActions } from "./appActions";
import { installUpdateChecks } from "./updates";
import { cliActions } from "./cliCommand";
import { installCloseGuard } from "./closeGuard";
import { TerminationOverlay } from "./termination";
import { InvalidateCachesOverlay, registerInvalidateCachesActions } from "./InvalidateCaches";
import { buildInfo } from "./host";
import { KeymapReferenceOverlay } from "./KeymapReference";
import { KeepAwakeStatus } from "./KeepAwakeStatus";
import { LightEditStatus } from "./LightEditStatus";
import { installAppearanceSync } from "./appearance";
import { installLocaleSync, registerLocalizedActions } from "./locale";
import { installMenuBridge } from "./menuBridge";
import { NewProjectOverlay } from "./NewProject";
import { NewModuleOverlay } from "./NewModule";
import { followKeepAwake } from "@/platform/keepAwake";
import { useProject } from "@/platform/project";
import { projectActions, registerPowerSaveBanner } from "./projectActions";
import { installAutoSync, settingsSyncActions } from "./settingsSync";
import { installWindowTitle } from "./title";
import {
  installCheckoutArrival,
  installHibernationGuard,
  installLaunchHandling,
  installLightEditAutoClose,
  windowActions,
} from "./windows";
import { WorkspaceDialogHost } from "./WorkspaceDialog";
import { installWindowGroups } from "@/platform/windowGroups";

export function activate(): () => void {
  const disposers = [
    installLocaleSync(),
    installAppearanceSync(),
    registerLocalizedActions(() => [...appActions(), ...windowActions()]),
    registerLocalizedActions(cliActions),
    registerOverlay({ id: "app.about", component: AboutOverlay }),
    registerOverlay({ id: "app.keymapReference", component: KeymapReferenceOverlay }),
    registerOverlay({ id: "app.invalidateCaches", component: InvalidateCachesOverlay }),
    registerOverlay({ id: "app.newProject", component: NewProjectOverlay }),
    registerOverlay({ id: "app.newModule", component: NewModuleOverlay }),
    registerMenuGroup({
      id: "app.newModule",
      menus: ["new"],
      order: -100,
      items: (_menu, ctx) =>
        // Under New the row is just "Module…", as in IDEA; the action keeps its full title elsewhere.
        useProject.getState().project
          ? [{ kind: "action", action: "project.newModule", arg: ctx.paths[0], label: "Module…" }]
          : [],
    }),
    registerOverlay({ id: "app.termination", component: TerminationOverlay }),
    registerStatusItem({
      id: "app.lightEdit",
      align: "left",
      priority: 20,
      component: LightEditStatus,
      lightEdit: true,
    }),
    followKeepAwake(),
    registerStatusItem({
      id: "app.keepAwake",
      title: "Keep the computer awake",
      align: "right",
      priority: -42,
      component: KeepAwakeStatus,
      lightEdit: true,
    }),
    registerLocalizedActions(projectActions),
    registerLocalizedActions(settingsSyncActions),
    installAutoSync(),
    registerPowerSaveBanner(),
    registerInvalidateCachesActions(),
    installMenuBridge(),
    installWindowTitle(),
    installCloseGuard(),
    installCheckoutActivity(),
    installLaunchHandling(),
    installCheckoutArrival(),
    installHibernationGuard(),
    installWindowGroups(),
    registerOverlay({ id: "app.workspace", component: WorkspaceDialogHost }),
    installLightEditAutoClose(),
  ];
  let disposed = false;
  void buildInfo().then((b) => {
    if (!b?.updates || disposed) return;
    disposers.push(registerLocalizedActions(updateActions));
    disposers.push(installUpdateChecks());
  });
  return () => {
    disposed = true;
    disposers.reverse().forEach((d) => d());
  };
}

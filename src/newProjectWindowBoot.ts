import type { ComponentType } from "react";
import { installLocaleSync } from "./features/app/locale";
import { NewProjectWindow } from "./features/app/newProjectWindow";
import { followRequests } from "./features/app/newProjectRequest";
import { registerFactoryKind } from "./features/factory/setup/kind";
import { githubCloneSource } from "./features/github/clone/source";
import { startCloneSourcePlugins } from "./features/plugins/cloneSource";
import { registerRemoteKinds } from "./features/remote-dev/newProjectKinds";
import { trackRuntimeSettings } from "./features/settings/runtime";
import { activateAskpassPrompts } from "./features/ssh/askpassPrompts";
import { VcsDialogHost } from "./features/vcs/dialogs";
import { registerRepositoryKinds } from "./features/vcs/newProjectKinds";
import { provideEmbeddedTerminal, registerCloneSource, registerOverlay } from "./workbench/contributions";
import { activateDialogWindow } from "./workbench/dialogWindow";
import { activateList } from "./windowBoot";

/** The embedded terminal of the GitHub Sign In dialog, loaded on first use. */
function embeddedTerminal(): () => void {
  provideEmbeddedTerminal(async (host, options) =>
    (await import("./features/terminal/loader"))
      .loadTerminalRuntime()
      .then((rt) => rt.createEmbeddedTerminal(host, options)),
  );
  return () => provideEmbeddedTerminal(undefined);
}

/** New Project window of project window `parent`: what a project can start from, no workbench. */
export function bootNewProjectWindow(parent: string): ComponentType {
  activateList("new project window", [
    ["locale", installLocaleSync],
    ["settings", trackRuntimeSettings],
    ["terminal", embeddedTerminal],
    ["github", () => registerCloneSource(githubCloneSource)],
    ["plugin clone sources", startCloneSourcePlugins],
    ["factory", registerFactoryKind],
    ["repositories", registerRepositoryKinds],
    ["remote", registerRemoteKinds],
    ["request", () => followRequests(parent)],
    ["dialog", () => activateDialogWindow(parent)],
    // A clone's credential prompts: this window stays above its project window.
    ["askpass", activateAskpassPrompts],
    // Subversion's repository locations and SVN Checkout Options open dialogs of their own.
    ["vcs dialogs", () => registerOverlay({ id: "vcs.dialogs", component: VcsDialogHost })],
  ]);
  return NewProjectWindow;
}

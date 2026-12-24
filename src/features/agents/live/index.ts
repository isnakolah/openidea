/**
 * Live: what a session does now, in one view, whatever checkout it works in. Its steps turn there,
 * and nothing else in the window opens or moves for them.
 */
import { tx } from "@/platform/i18n";
import { lazyComponent } from "@/ui";
import { provideSessionLive, provideSessionNow, registerEditorKind, type EditorInput } from "@/workbench/contributions";
import { agentIcon, useAgents } from "../store";
import { LIVE_KIND, type LiveData } from "./model";
import { sessionWatch } from "./now";

const taskOf = (input: EditorInput) => useAgents.getState().tasks.get((input.data as LiveData).session);

export function activateLive(): () => void {
  const disposers = [
    provideSessionNow(sessionWatch),
    provideSessionLive({
      Live: lazyComponent(() => import("./Live").then((m) => m.Live)),
      Tile: lazyComponent(() => import("./Tile").then((m) => m.Tile)),
    }),
    registerEditorKind({
      kind: LIVE_KIND,
      component: lazyComponent(() => import("./Live").then((m) => m.LivePage)),
      title: (input) => taskOf(input)?.title ?? tx("Live"),
      icon: (input) => {
        const task = taskOf(input);
        return task ? agentIcon(task.provider) : "toolwindow-agents";
      },
      keepAlive: true,
    }),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

/**
 * Follow mode: what this window's agent does, shown as steps the user reads at their own pace,
 * each where it happened, with one line under the work to turn them; agent changes stay marked in
 * the editor, its tabs and the Project view.
 */
import { registerEditorContribution } from "@/editor/api";
import { registerActions } from "@/platform/actions";
import { auxiliaryWindow } from "@/platform/auxWindow";
import { lazyComponent } from "@/ui";
import { registerEditorKind, registerStageLine } from "@/workbench/contributions";
import type { McpUiRequest } from "@/bindings";
import { activateLive } from "../live";
import { STEP_KIND } from "../model";
import { activateFollowController, revealStagedEdit } from "./controller";
import { followEditorExtensions } from "./editor";
import { FOLLOWING, isFollowing } from "./followState";
import { lookAway, useFollow } from "./followStore";
import { goBack, turnStep } from "./pacer";
import { StageLine } from "./StepLine";
import type { StepPageData } from "./StepPage";

export function activateFollow(): () => void {
  // A lightweight window shows a conversation, not the project's editors.
  if (auxiliaryWindow()) return () => {};
  const disposers = [
    activateFollowController(),
    registerEditorContribution({ id: "agents.follow", extensions: followEditorExtensions }),
    registerStageLine(StageLine),
    activateLive(),
    registerEditorKind({
      kind: STEP_KIND,
      component: lazyComponent(() => import("./StepPage").then((m) => m.StepPage)),
      title: (input) => {
        const { step } = input.data as StepPageData;
        return useFollow.getState().steps.find((s) => s.id === step)?.title ?? "Step";
      },
      icon: () => "agent-claude",
      singleton: true,
    }),
    registerActions([
      {
        id: "agents.toggleFollow",
        title: "Follow Agent",
        description:
          "Goes back to the step of this window's agent that you were reading, or leaves it there while you look around.",
        category: "Agents",
        icon: "toolwindow-agents",
        when: "projectOpen",
        keywords: ["agent", "follow", "pause", "resume", "watch"],
        toggled: () => isFollowing(useFollow.getState().follow),
        run: () => (isFollowing(useFollow.getState().follow) ? lookAway(null) : goBack()),
      },
      {
        // The factory's Task panel: one person's session by its id, or `null` to choose none.
        // `{ session, hold: true }` shows its line and leaves the work area as it is.
        id: "agents.followSession",
        title: "Follow Session",
        category: "Agents",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => {
          const { session, hold } =
            typeof arg === "object" && arg !== null
              ? (arg as { session?: unknown; hold?: unknown })
              : { session: arg, hold: false };
          if (session !== null && typeof session !== "string") return;
          useFollow.setState({ picked: session });
          if (session === null || useFollow.getState().task !== session) return;
          if (hold !== true) return goBack();
          useFollow.setState((s) => ({ follow: FOLLOWING, held: true, open: s.active, opened: null, reading: null }));
        },
      },
      {
        // Stage before execute (`McpUiRequest::StageCall`): the followed agent's edit, shown before it lands.
        id: "agents.stageCall",
        title: "Show Agent Edit Before It Lands",
        category: "Agents",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const request = arg as Extract<McpUiRequest, { type: "stageCall" }>;
          if (request.path)
            await revealStagedEdit(request.taskId, request.path, request.line == null ? null : request.line - 1);
        },
      },
      {
        id: "agents.followPreviousChange",
        title: "Previous Step",
        description: "Shows the step the followed agent did before this one, and stays there.",
        category: "Agents",
        icon: "chevron-left",
        when: "projectOpen",
        keywords: ["agent", "follow", "step", "change", "previous"],
        run: () => turnStep(-1),
      },
      {
        id: "agents.followNextChange",
        title: "Next Step",
        description: "Shows the step the followed agent did after this one.",
        category: "Agents",
        icon: "chevron-right",
        when: "projectOpen",
        keywords: ["agent", "follow", "step", "change", "next"],
        run: () => turnStep(1),
      },
    ]),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

/**
 * Follow mode: the main window shows what this window's agent is doing (the files it reads
 * and edits, its caret on the lines it writes), pausing as soon as the user works in an
 * editor; agent changes stay marked in the editor, its tabs and the Project view.
 */
import { registerEditorContribution } from "@/editor/api";
import { registerActions } from "@/platform/actions";
import { auxiliaryWindow } from "@/platform/auxWindow";
import { registerEditorBanner } from "@/workbench/contributions";
import type { McpUiRequest } from "@/bindings";
import { activateFollowController, revealStagedEdit } from "./controller";
import { followEditorExtensions } from "./editor";
import { FollowBar, useFollowBanner } from "./FollowBar";
import { isFollowing } from "./followState";
import { toggleFollow, useFollow } from "./followStore";
import { stepChange } from "./navigate";

export function activateFollow(): () => void {
  // A lightweight window shows a conversation, not the project's editors.
  if (auxiliaryWindow()) return () => {};
  const disposers = [
    activateFollowController(),
    registerEditorContribution({ id: "agents.follow", extensions: followEditorExtensions }),
    registerEditorBanner({
      id: "agents.follow",
      order: -5,
      useBanner: useFollowBanner,
      component: FollowBar,
    }),
    registerActions([
      {
        id: "agents.toggleFollow",
        title: "Follow Agent",
        description:
          "Shows what this window's agent is doing in the editor, or pauses that; resuming jumps to where the agent is now.",
        category: "Agents",
        icon: "toolwindow-agents",
        when: "projectOpen",
        keywords: ["agent", "follow", "pause", "resume", "watch"],
        toggled: () => isFollowing(useFollow.getState().follow),
        run: () => toggleFollow(),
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
        title: "Previous Agent Change",
        description:
          "Opens the change the followed agent made before this one in its current turn, and stops following.",
        category: "Agents",
        icon: "arrow-up",
        when: "projectOpen",
        keywords: ["agent", "follow", "change", "previous"],
        run: () => stepChange(-1),
      },
      {
        id: "agents.followNextChange",
        title: "Next Agent Change",
        description:
          "Opens the change the followed agent made after this one in its current turn, and stops following.",
        category: "Agents",
        icon: "arrow-down",
        when: "projectOpen",
        keywords: ["agent", "follow", "change", "next"],
        run: () => stepChange(1),
      },
    ]),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

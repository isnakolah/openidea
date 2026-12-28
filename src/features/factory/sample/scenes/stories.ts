/** Approved designs as user stories: their cards in Planned and picked up, a big one with its sub-tasks, their pages. */
import { executeAction } from "@/platform/actions";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { NO_FILTER } from "../../board/model";
import { setView } from "../../board/view";
import { setNow } from "../../shared/format";
import type { Scene, Scenes } from "../current";
import { designTexts } from "../design";
import { at } from "../people";
import {
  bigStoryOrders,
  bigStoryTasks,
  PICKED_UP,
  pickedUpOrders,
  STORY,
  storyDesign,
  storyOrders,
  storyTask,
} from "../stories";

const NOW = "15:06";

function scene(of: Pick<Scene, "tasks" | "design"> & { factory: NonNullable<Scene["factory"]> }, page = false): Scene {
  setNow(at(NOW));
  return {
    ...of,
    texts: designTexts,
    dark: true,
    open: async () => {
      setNow(at(NOW));
      setView(of.factory.projectId, {
        view: "board",
        filter: NO_FILTER,
        searching: false,
        doneOpen: false,
        adding: false,
      });
      await executeAction("factory.board.open");
      toolWindowService().show(AGENTS_WINDOW, false);
      if (page) await executeAction("factory.task.open", { task: STORY });
    },
  };
}

const usual = (page?: boolean) =>
  scene({ factory: storyOrders(), tasks: { [STORY]: storyTask() }, design: storyDesign() }, page);
const big = (page?: boolean) =>
  scene({ factory: bigStoryOrders(), tasks: bigStoryTasks(), design: storyDesign() }, page);

export const storiesScenes: Scenes = {
  StoryCard: () => usual(),
  StoryBig: () => big(),
  StoryPickedUp: () =>
    scene({
      factory: pickedUpOrders(),
      tasks: { [STORY]: storyTask(PICKED_UP, ["passed"]) },
      design: storyDesign("building"),
    }),
  StoryPage: () => usual(true),
  StoryPageBig: () => big(true),
};

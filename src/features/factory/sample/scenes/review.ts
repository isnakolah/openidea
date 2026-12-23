/** The review of a colleague's pull request: `/?factory=Review` before it is sent, `/?factory=ReviewSent` after. */
import { executeAction } from "@/platform/actions";
import type { TaskDetail } from "@/platform/ipc";
import { setNow } from "../../shared/format";
import { at } from "../people";
import { draftedReview, REVIEW, sentReview } from "../review";
import type { Scene, Scenes } from "../current";
import { tableForTwo } from "../table";

function review(detail: TaskDetail, time: string, dark = false): Scene {
  const factory = tableForTwo();
  return {
    factory: { ...factory, cards: [...factory.cards, detail.card] },
    tasks: { [REVIEW]: detail },
    dark,
    open: async () => {
      setNow(at(time));
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task: REVIEW });
    },
  };
}

export const reviewScenes: Scenes = {
  Review: () => review(draftedReview(), "15:14"),
  ReviewDark: () => review(draftedReview(), "15:14", true),
  ReviewSent: () => review(sentReview(), "15:22"),
};

/** The one Follow tab of the window. */
import type { EditorInput } from "@/workbench/contributions";
import type { FollowTarget } from "./types";

export const FOLLOW_KIND = "factory.follow";

/** What is followed. `partsOf`: everyone, with the parts of this task on top. */
export type Target = Exclude<FollowTarget, { type: "everyone" }> | { type: "everyone"; partsOf?: number };

export interface FollowData {
  target: Target;
}

export const followInput = (target: Target): EditorInput => ({
  kind: FOLLOW_KIND,
  key: FOLLOW_KIND,
  data: { target } satisfies FollowData,
});

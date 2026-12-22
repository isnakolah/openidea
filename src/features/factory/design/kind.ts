import { showAgentSide, useAgentPlace } from "@/workbench/contributions";

export const DESIGN_KIND = "factory.design";

/** The comments beside a canvas, in place of the conversation. */
export const COMMENTS_SIDE = "design-comments";

export function toggleComments(): void {
  showAgentSide(useAgentPlace.getState().side === COMMENTS_SIDE ? null : COMMENTS_SIDE);
}

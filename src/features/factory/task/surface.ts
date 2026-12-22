/** The tab where a kind's result runs, when it knows a task's place there: its action `<surface>.place`. */
import { executeAction, getAction } from "@/platform/actions";
import { useFactory } from "../store";

const placeAction = (): string | null => {
  const surface = useFactory.getState().factory?.kind.surface;
  const id = `${surface}.place`;
  return surface && getAction(id) ? id : null;
};

/** The tab's action that plays a candidate before it lands, when it has one. */
export function playsCandidates(): string | null {
  const id = `${useFactory.getState().factory?.kind.surface}.playCandidate`;
  return getAction(id) ? id : null;
}

/** Shows the task there, at its recording with `clip`; false when the surface has no such place. */
export function showInPlace(task: number, clip = false): boolean {
  const id = placeAction();
  if (id) void executeAction(id, clip ? { task, view: "clip" } : { task });
  return id !== null;
}

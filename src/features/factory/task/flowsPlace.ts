/** Where the person is in a task's Flows view: kept while they look at the task's other views. */
import { create } from "zustand";
import type { TaskFlow } from "@/platform/ipc";
import { keepByProject } from "../store";
import { chosenFlow } from "./flows";
import type { TaskSubViewAt } from "./taskViews";

export interface FlowsPlace {
  /** The flow's file. */
  flow?: string;
  /** 0-based, in the steps of `flow`; of none, the step that failed is shown. */
  step?: number;
  env?: string;
  /** The link that was followed last. */
  link?: TaskSubViewAt;
}

const START: FlowsPlace = {};
const usePlaces = create<{ byTask: Readonly<Record<number, FlowsPlace>> }>(() => ({ byTask: {} }));
keepByProject(
  () => usePlaces.getState(),
  (was) => usePlaces.setState(was ?? { byTask: {} }),
);

export const setFlowsPlace = (task: number, place: FlowsPlace) =>
  usePlaces.setState((s) => ({ byTask: { ...s.byTask, [task]: place } }));

export const useFlowsPlace = (task: number): FlowsPlace => usePlaces((s) => s.byTask[task] ?? START);

/** `place` after `link`: a new one wins over what was picked before it, and none changes nothing. */
export function placeAfter(place: FlowsPlace, link: TaskSubViewAt | null, flows: readonly TaskFlow[]): FlowsPlace {
  if (!link || link === place.link) return place;
  return { env: place.env, flow: chosenFlow(flows, link)?.file, step: link.step, link };
}

/** Tests. */
export const forgetFlowsPlaces = () => usePlaces.setState({ byTask: {} });

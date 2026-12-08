/**
 * Whether sessions show the trail (one row per call, each IDE tool call with the window it works
 * in) instead of the whole conversation. One choice for every session, kept between launches.
 */
import { create } from "zustand";
import type { Action } from "@/platform/actions";

const KEY = "openidea.agents.sessionView";

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === "trail";
  } catch {
    return false;
  }
}

export const useTrailView = create<{ trail: boolean }>(() => ({ trail: stored() }));

export function setTrailView(trail: boolean) {
  try {
    localStorage.setItem(KEY, trail ? "trail" : "conversation");
  } catch {
    // Not kept: the choice lasts this session.
  }
  useTrailView.setState({ trail });
}

export const toggleTrailView = () => setTrailView(!useTrailView.getState().trail);

export const trailActions: Action[] = [
  {
    id: "agents.toggleTrail",
    title: "Show Agent Trail",
    description:
      "Shows each agent session as its trail, one row per call with the IDE window it works in, or the whole conversation again.",
    category: "Agents",
    icon: "list",
    when: "projectOpen",
    keywords: ["agent", "trail", "steps", "calls", "timeline", "conversation"],
    toggled: () => useTrailView.getState().trail,
    run: () => toggleTrailView(),
  },
];

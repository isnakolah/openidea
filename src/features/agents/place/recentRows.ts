/** Switch to Recent Session 1–4: the first rows of the agents' list, from the keyboard. */
import type { Action } from "@/platform/actions";
import { agentRows, pickAgent } from "@/workbench/contributions";

const TITLES = [
  "Switch to Recent Session 1",
  "Switch to Recent Session 2",
  "Switch to Recent Session 3",
  "Switch to Recent Session 4",
];

const rowAt = (place: number) => agentRows().filter((r) => r.group !== "finished" && r.parent === undefined)[place];

export const recentRowActions: Action[] = TITLES.map((title, place) => ({
  id: `agents.switchToRecentSession${place + 1}`,
  title,
  description: "Shows the conversation in that place of the agents' list, counting what needs you first.",
  category: "Agents",
  when: "projectOpen",
  enabled: () => !!rowAt(place),
  run: () => {
    const row = rowAt(place);
    if (row) pickAgent(row.key);
  },
}));

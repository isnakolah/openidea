/** The one agents' tab: which pages it takes, and what it is called while they show. */
import { createElement } from "react";
import {
  AGENTS_PLACE,
  agentSourceOf,
  agentViewOf,
  notifyTabTitlesChanged,
  pickedAgent,
  registerEditorPlace,
  useAgentPlace,
  useContributions,
  type AgentView,
  type EditorInput,
} from "@/workbench/contributions";
import { AgentsFrame } from "./AgentsFrame";
import { WorkingDot } from "./WorkingDot";

/** The row that stands for all the work. */
export function homeAgent(): string | null {
  for (const source of useAgentPlace.getState().sources) {
    const home = source.home?.();
    if (home) return home;
  }
  return null;
}

/** The view of the home row to go back to: the one last looked at there, else its first. */
export function homeView(): { row: string; view: AgentView } | null {
  const row = homeAgent();
  const views = row === null ? [] : (agentSourceOf(row)?.views(row) ?? []);
  const last = row === null ? undefined : useAgentPlace.getState().views[row];
  const view = views.find((v) => v.id === last) ?? views[0];
  return row !== null && view ? { row, view } : null;
}

/** What a page calls itself, for one that is no view of the picked row. */
export const ownTitle = (input: EditorInput): string =>
  useContributions.getState().editorKinds.get(input.kind)?.title(input) ?? input.key;

export function activateAgentsTab(): () => void {
  const takes = (input: EditorInput) => useAgentPlace.getState().sources.some((s) => s.takes(input));
  const worksOf = (input: EditorInput) =>
    useAgentPlace.getState().sources.find((s) => s.takes(input) && (s.barOf?.(input) || s.drawsViews?.(input)));
  const about = (input: EditorInput) => {
    // Every page under one row of views is that work, whatever is picked.
    const home = worksOf(input)?.home?.();
    if (home) return home;
    const picked = pickedAgent();
    return picked !== null && agentViewOf(picked, input) ? picked : null;
  };
  // The tab's name comes from the sources, which the tab row knows nothing of.
  let offs: (() => void)[] = [];
  const follow = () => {
    offs.forEach((off) => off());
    offs = useAgentPlace.getState().sources.map((s) => s.subscribe(notifyTabTitlesChanged));
    notifyTabTitlesChanged();
  };
  follow();
  const disposers = [
    registerEditorPlace({
      id: AGENTS_PLACE,
      takes,
      frame: AgentsFrame,
      title: (input) => {
        const row = about(input);
        return row ? agentSourceOf(row)!.tabTitle(row) : ownTitle(input);
      },
      icon: (input) => {
        const row = about(input);
        return row ? agentSourceOf(row)!.tabIcon(row) : "toolwindow-agents";
      },
      trailing: (input) => (worksOf(input) ? null : createElement(WorkingDot)),
    }),
    useAgentPlace.subscribe((s, before) => {
      if (s.sources !== before.sources) follow();
      else if (s.picked !== before.picked) notifyTabTitlesChanged();
    }),
    () => offs.forEach((off) => off()),
  ];
  return () => disposers.reverse().forEach((d) => d());
}

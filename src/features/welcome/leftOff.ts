/** The files the editor had open in a project when this computer last closed it: the active one, then in tab order. */
import { loadSession, type SessionLayout } from "@/editor/core/model/session";

const MOST = 40;

type Pane = Extract<SessionLayout, { kind: "pane" }>;
const panesOf = (layout: SessionLayout): Pane[] =>
  layout.kind === "pane" ? [layout] : layout.children.flatMap(panesOf);

export function filesLeftOpen(root: string): string[] {
  const session = loadSession(root);
  if (!session) return [];
  const panes = panesOf(session.layout);
  const front = panes[session.activePane] ?? panes[0];
  if (!front) return [];
  const tabs = [front.tabs[front.active], ...front.tabs, ...panes.flatMap((p) => (p === front ? [] : p.tabs))];
  const paths = tabs.flatMap((tab) => (tab?.path && !tab.library ? [tab.path] : []));
  return [...new Set(paths)].slice(0, MOST);
}

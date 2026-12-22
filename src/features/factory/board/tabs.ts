/** The Work and Plan tabs: there for every project with a factory, and only for those. */
import { maybeEditorService, toolWindowService, type EditorInput } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { useFactory } from "../store";

export const BOARD = "factory.board";
export const PLAN = "factory.plan";

/** One tab of each kind per window. */
export const tabInput = (kind: string): EditorInput => ({ kind, key: kind });

/** Below this the Lead would leave too little of the board; it opens over it when asked for. */
const ROOM_FOR_LEAD = 1100;

export async function openTab(kind: string, focus = true) {
  asked++;
  await maybeEditorService()?.openInput(tabInput(kind), { focus });
}

/** Counts the tabs asked for, so that opening a project does not cover one asked for meanwhile. */
let asked = 0;

export function openFor(hasOpened: Set<string>, project: string) {
  const editor = maybeEditorService();
  if (!editor || hasOpened.has(project)) return;
  hasOpened.add(project);
  const before = asked;
  void (async () => {
    // Opening waits for the tabs of the last session, so what is open is known only after it.
    await editor.openInput(tabInput(BOARD), { focus: false, pinned: true, index: 0 });
    const tabs = editor.openTabs?.() ?? [];
    const front = tabs
      .filter((t) => t.input.key !== BOARD && t.lastActive > 0)
      .sort((x, y) => y.lastActive - x.lastActive)[0]?.input;
    if (!tabs.some((t) => t.input.key === PLAN))
      await editor.openInput(tabInput(PLAN), { focus: false, pinned: true, index: 1 });
    if (asked !== before) return;
    // What the person was in stays in front.
    await editor.openInput(front ?? tabInput(BOARD), { focus: false });
    if (!front && window.innerWidth >= ROOM_FOR_LEAD) toolWindowService().show("factory-lead", false);
  })();
}

/** Work stays where it is open when the factory was turned off: it offers to turn it on again. */
export async function closeAll() {
  const editor = maybeEditorService();
  const isOpen = (key: string) => editor?.openTabs?.().some((t) => t.input.key === key);
  if (isOpen(PLAN)) void editor?.closeInput?.(PLAN);
  if (!isOpen(BOARD)) return;
  const kept = await factoryClient()
    .kept()
    .catch(() => false);
  if (!kept && useFactory.getState().factory === null) void editor?.closeInput?.(BOARD);
}

/** Opens the tabs the first time a project turns out to have a factory; takes them away when it has none. */
export function keepTabs(): () => void {
  const opened = new Set<string>();
  const follow = () => {
    const { factory } = useFactory.getState();
    if (factory) openFor(opened, factory.projectId);
    else if (factory === null) {
      opened.clear();
      void closeAll();
    }
  };
  follow();
  return useFactory.subscribe((s, before) => {
    if (s.factory?.projectId !== before.factory?.projectId || (s.factory === null) !== (before.factory === null))
      follow();
  });
}

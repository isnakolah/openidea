/** The pages of the whole work, and the one tab they share: there for every project with a factory, or on its way to one. */
import {
  AGENTS_WINDOW,
  maybeEditorService,
  pickAgent,
  toolWindowService,
  type EditorInput,
} from "@/workbench/contributions";
import { factoryClient } from "../client";
import { LEAD_ROW } from "../place/leadRow";
import { endBegun, staysOpen } from "../setup/page/begun";
import { useFactory } from "../store";

export const BOARD = "factory.board";
export const PLAN = "factory.plan";

/** One page of each kind per window. */
export const tabInput = (kind: string): EditorInput => ({ kind, key: kind });

/** Below this the window would leave too little of the board; it opens when asked for. */
export const ROOM_FOR_AGENTS = 1100;

export async function openTab(kind: string, focus = true) {
  asked++;
  pickAgent(LEAD_ROW, { quiet: true });
  await maybeEditorService()?.openInput(tabInput(kind), { focus });
}

/** Counts the tabs asked for, so that opening a project does not cover one asked for meanwhile. */
let asked = 0;

export function openFor(hasOpened: Set<string>, project: string) {
  const editor = maybeEditorService();
  if (!editor || hasOpened.has(project)) return;
  hasOpened.add(project);
  const turn = asked;
  void (async () => {
    // Opening waits for the tabs of the last session, so what is open is known only after it.
    const before = editor.activeInput?.()?.key;
    await editor.openInput(tabInput(BOARD), { focus: false, pinned: true, index: 0 });
    if (asked !== turn) return;
    const tabs = editor.openTabs?.() ?? [];
    const front = tabs
      .filter((t) => t.input.key !== BOARD && t.lastActive > 0)
      .sort((x, y) => y.lastActive - x.lastActive)[0]?.input;
    // What the person was in stays in front.
    if (front && (before === undefined || before === front.key)) await editor.openInput(front, { focus: false });
    if (!front && window.innerWidth >= ROOM_FOR_AGENTS) toolWindowService().show(AGENTS_WINDOW, false);
  })();
}

/**
 * Work stays open when the factory was turned off: it offers to turn it on again. It stays also while the project is
 * set up, and when the start was taken back.
 */
export async function closeAll() {
  const editor = maybeEditorService();
  const isOpen = editor?.openTabs?.().some((t) => t.input.key === BOARD);
  if (!isOpen) return;
  const kept = await factoryClient()
    .kept()
    .catch(() => false);
  if (kept || (await staysOpen())) return;
  if (useFactory.getState().factory === null) void editor?.closeInput?.(BOARD);
}

/** Opens the tab the first time a project turns out to have a factory; takes it away when it has none. */
export function keepTabs(): () => void {
  const opened = new Set<string>();
  const follow = () => {
    const { factory } = useFactory.getState();
    if (factory) {
      endBegun();
      openFor(opened, factory.projectId);
    } else if (factory === null) {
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

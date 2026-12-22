/** What changed outside: read again on request, and taken as seen once the person opened its card. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { CardUpdate } from "@/platform/ipc";
import { factoryClient } from "../client";
import { act, refreshFactory, refused, useFactory } from "../store";
import { isFixed } from "./model";

/** The person has seen these changes; all of them when no card is named. */
export const markSeen = (tasks: number[]) => act({ type: "markSeen", tasks });

/** Reads Jira and the pull requests now instead of at their next turn. */
export async function readOutside(): Promise<void> {
  try {
    await factoryClient().refreshSources(null);
    await refreshFactory();
  } catch (e) {
    refused(tx("Jira could not be read"), e);
  }
}

/** What had changed on the open task when it was opened: looking takes it off the card, and its page still says it. */
export const useLooked = create<{ task: number | null; update: CardUpdate | null }>(() => ({
  task: null,
  update: null,
}));

function look(task: number | null): CardUpdate | null {
  const { factory } = useFactory.getState();
  if (task === null || !factory || isFixed(factory)) return null;
  const update = factory.cards.find((c) => c.id === task)?.update ?? null;
  if (update) void markSeen([task]);
  return update;
}

/** Opening a card is looking at what changed on it; so is leaving it with what came meanwhile. */
export const keepSeen = (): (() => void) =>
  useFactory.subscribe((s, before) => {
    if (s.openTask === before.openTask) return;
    look(before.openTask);
    useLooked.setState({ task: s.openTask, update: look(s.openTask) });
  });

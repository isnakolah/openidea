/** What changed outside: read again on request, and taken as seen once the person opened its card. */
import { tx } from "@/platform/i18n";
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

function look(task: number | null): void {
  const { factory } = useFactory.getState();
  if (task === null || !factory || isFixed(factory)) return;
  if (factory.cards.find((c) => c.id === task)?.update) void markSeen([task]);
}

/** Opening a card is looking at what changed on it; so is leaving it with what came meanwhile. */
export const keepSeen = (): (() => void) =>
  useFactory.subscribe((s, before) => {
    if (s.openTask === before.openTask) return;
    look(before.openTask);
    look(s.openTask);
  });

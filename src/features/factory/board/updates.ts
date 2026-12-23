/** What changed outside: read again on request, and taken as seen once the person opened its card. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { CardUpdate, FactorySnapshot, OutsideReading } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { act, refreshFactory, refused, useFactory } from "../store";
import { isFixed } from "./model";

/** The person has seen these changes; all of them when no card is named. */
export const markSeen = (tasks: number[]) => act({ type: "markSeen", tasks });

/** How long an asked reading is waited for before nothing is said about it. */
const READING_MS = 60_000;

/** What of the board comes from outside, as one text: another one means that something is new. */
const fromOutside = ({ cards }: FactorySnapshot) =>
  JSON.stringify(cards.map((c) => [c.id, c.update, c.mirror, c.pullRequest?.state, c.pullRequest?.threads, c.review]));

/** The reading that comes after `before`, once it has ended; `null` when it does not come. */
function nextReading(before: OutsideReading): Promise<OutsideReading | null> {
  return new Promise((resolve) => {
    let began = false;
    const end = (reading: OutsideReading | null) => {
      clearTimeout(timer);
      off();
      resolve(reading);
    };
    const look = () => {
      const now = useFactory.getState().factory?.outside;
      if (!now) return end(null);
      if (now.reading) began = true;
      else if (began || now.lastMs !== before.lastMs || now.problem !== before.problem) end(now);
    };
    const timer = setTimeout(() => end(null), READING_MS);
    const off = useFactory.subscribe(look);
    look();
  });
}

const say = (title: string) => notifications().notify({ level: "info", title, userInitiated: true, system: false });

/** Reads Jira and the pull requests now instead of at their next turn, and says so when nothing came of it. */
export async function readOutside(): Promise<void> {
  const { factory } = useFactory.getState();
  const was = factory && fromOutside(factory);
  try {
    await factoryClient().refreshSources(null);
    await refreshFactory();
  } catch (e) {
    return refused(tx("Jira could not be read"), e);
  }
  if (!factory?.outside) return;
  const read = await nextReading(factory.outside);
  const now = useFactory.getState().factory;
  if (!read || now?.projectId !== factory.projectId) return;
  if (read.problem) say(tx("Jira still does not answer. Trying again every minute."));
  else if (fromOutside(now) === was) say(tx("Read. Nothing new."));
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

/** What a card offers before the start. */
import { formatBinding } from "@/platform/keymap";
import { tx } from "@/platform/i18n";
import type { FoundTask, Setup } from "@/platform/ipc";
import { showContextMenu, type MenuItem } from "@/ui";
import { withoutName } from "../../shared/names";
import { isUnaccepted, teamCards } from "../store";
import { doFirst, handToTeam, leaveAlone, makeOne, takeOff } from "./corrections";
import { isFinished, isOthers, isTeams, planCards } from "./foundCard";

interface At {
  x: number;
  y: number;
}

/** The other open cards, to say which of them is the same work. */
function pickSame(setup: Setup, found: FoundTask, at: At, owner: Element | null): void {
  const others = planCards(setup).filter((c) => c.found.id !== found.id && !isFinished(c.found));
  showContextMenu(
    at,
    others.map(({ found: other }) => ({
      label: other.key ? `${other.key} ${withoutName(other.key, other.title)}`.trim() : other.title,
      verbatim: true,
      run: () => void makeOne(found, other),
    })),
    { owner, title: "Which card is the same work?" },
  );
}

export function planMenu(setup: Setup, found: FoundTask, at: At, owner: Element | null, open: () => void): MenuItem[] {
  const from: MenuItem = { label: "Show Where It Came From", shortcut: formatBinding("Enter"), run: open };
  if (!isUnaccepted(setup)) return [from];
  const off: MenuItem = { label: "Take Off the Board", run: () => void takeOff(found) };
  if (isFinished(found)) return [from, { kind: "separator" }, off];
  const team = isTeams(found);
  const alone = planCards(setup).filter((c) => !isFinished(c.found)).length < 2;
  const whose: MenuItem = team
    ? { label: "Leave It Alone", run: () => void leaveAlone(found) }
    : { label: "Hand to Team", run: () => void handToTeam(found) };
  return [
    from,
    { kind: "separator" },
    ...(isOthers(found) ? [] : [whose]),
    ...(team
      ? [{ label: "Do First", disabled: teamCards(setup)[0]?.id === found.id, run: () => void doFirst(found) }]
      : []),
    { label: "Same as Another Card…", disabled: alone, run: () => pickSame(setup, found, at, owner) },
    { kind: "separator" },
    off,
  ];
}

export const planMenuTitle = (found: FoundTask): string => tx`Actions for ${found.title}`;

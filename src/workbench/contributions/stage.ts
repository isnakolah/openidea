/**
 * The stage: which part of the window shows the work being followed, framed in the colour of who
 * leads, and the line under the work area that turns its steps.
 */
import { createElement, type ComponentType, type ReactNode } from "react";
import { create } from "zustand";

export interface StageFrame {
  /** "editor", or the id of a tool window. */
  panel: string;
  /** Who works there: the agent, or the user while they have the lead. */
  who: "agent" | "you";
}

interface StageLine {
  id: number;
  /** Renders nothing while there is nothing to turn. */
  line: ComponentType;
  /** Whether it goes before the others now: a store hook, called in a component of its own. */
  first?: () => boolean;
}

interface StageState {
  frame: StageFrame | null;
  /** The lines that may stand under the work area; one of them shows. */
  lines: readonly StageLine[];
}

export const useStage = create<StageState>(() => ({ frame: null, lines: [] }));

/** Moves the frame. It never resizes the window it frames: tool windows keep the size the user set. */
export function setStageFrame(frame: StageFrame | null) {
  const s = useStage.getState();
  if (s.frame?.panel === frame?.panel && s.frame?.who === frame?.who) return;
  useStage.setState({ frame });
}

let made = 0;

/** The line whose `first()` is true shows, else the one that was registered first. */
export function registerStageLine(line: ComponentType, first?: () => boolean): () => void {
  const own: StageLine = { id: ++made, line, first };
  useStage.setState((s) => ({ lines: [...s.lines, own] }));
  return () => useStage.setState((s) => ({ lines: s.lines.filter((l) => l !== own) }));
}

const never = () => false;

/** Asks one line after the other: a hook can't be called in a loop, and each line has its own. */
function LineFrom({ lines, at }: { lines: readonly StageLine[]; at: number }): ReactNode {
  const isFirst = (lines[at]!.first ?? never)();
  if (isFirst) return createElement(lines[at]!.line);
  if (at + 1 < lines.length) return createElement(LineFrom, { key: at + 1, lines, at: at + 1 });
  return createElement(lines[0]!.line);
}

/** The line under the work area. */
export function StageLineSlot(): ReactNode {
  const lines = useStage((s) => s.lines);
  // Another set of lines has other hooks: nothing of the one before is kept.
  return lines.length ? createElement(LineFrom, { key: lines.map((l) => l.id).join(), lines, at: 0 }) : null;
}

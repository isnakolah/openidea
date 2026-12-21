/**
 * The stage: which part of the window shows the work being followed, framed in the colour of who
 * leads, and the line under the work area that turns its steps.
 */
import type { ComponentType } from "react";
import { create } from "zustand";

export interface StageFrame {
  /** "editor", or the id of a tool window. */
  panel: string;
  /** Who works there: the agent, or the user while they have the lead. */
  who: "agent" | "you";
}

interface StageState {
  frame: StageFrame | null;
  /** The bottom tool window that takes most of the height to be read, until the steps leave it or the user resizes it. */
  tall: string | null;
  /** The line under the work area; renders nothing while there is nothing to turn. */
  line: ComponentType | null;
}

export const useStage = create<StageState>(() => ({ frame: null, tall: null, line: null }));

/** Moves the frame. `tall`: the tool window being read at the bottom, where it is too low otherwise. */
export function setStageFrame(frame: StageFrame | null, tall: string | null = null) {
  const s = useStage.getState();
  const same = s.frame?.panel === frame?.panel && s.frame?.who === frame?.who;
  if (same && s.tall === tall) return;
  useStage.setState({ frame: same ? s.frame : frame, tall });
}

/** The user chose the height themselves. */
export function endTallStage() {
  if (useStage.getState().tall) useStage.setState({ tall: null });
}

export function registerStageLine(line: ComponentType): () => void {
  useStage.setState({ line });
  return () => {
    if (useStage.getState().line === line) useStage.setState({ line: null });
  };
}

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
  /** The line under the work area; renders nothing while there is nothing to turn. */
  line: ComponentType | null;
}

export const useStage = create<StageState>(() => ({ frame: null, line: null }));

/** Moves the frame. It never resizes the window it frames: tool windows keep the size the user set. */
export function setStageFrame(frame: StageFrame | null) {
  const s = useStage.getState();
  if (s.frame?.panel === frame?.panel && s.frame?.who === frame?.who) return;
  useStage.setState({ frame });
}

export function registerStageLine(line: ComponentType): () => void {
  useStage.setState({ line });
  return () => {
    if (useStage.getState().line === line) useStage.setState({ line: null });
  };
}

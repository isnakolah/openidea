/** The Follow tab in the editor area. While it is in front the line goes, and leaving it holds the picture. */
import { useEffect } from "react";
import { create } from "zustand";
import { lazyComponent } from "@/ui";
import { usePaneShown, type EditorInput } from "@/workbench/contributions";
import { resetLook } from "./looked";
import { isBehind } from "./model";
import { catchUp, enterFollow, leaveFollow, useFollow } from "./store";

const FollowTab = lazyComponent<{ input: EditorInput }>(() => import("./FollowTab").then((m) => m.FollowTab));

/** How many panes show the tab now. */
export const useFollowPane = create<{ shown: number }>(() => ({ shown: 0 }));

function entered(): void {
  useFollowPane.setState((s) => ({ shown: s.shown + 1 }));
  resetLook();
  enterFollow();
  const s = useFollow.getState();
  if (s.look) useFollow.setState({ look: false });
  // Nothing happened meanwhile: it goes on with what comes.
  if (s.at !== null && s.steps.length > 0 && !isBehind(s)) catchUp();
}

function left(): void {
  useFollowPane.setState((s) => ({ shown: s.shown - 1 }));
  // Moved to another pane, it is there again at once.
  queueMicrotask(() => {
    if (useFollowPane.getState().shown === 0) leaveFollow();
  });
}

export function FollowPane({ input }: { input: EditorInput }) {
  const isShown = usePaneShown();
  useEffect(() => {
    if (!isShown) return;
    entered();
    return left;
  }, [isShown]);
  return <FollowTab input={input} />;
}

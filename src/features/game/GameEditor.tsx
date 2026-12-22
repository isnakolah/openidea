/**
 * The Game tab: the project's game, running, or at a task's place the game as that task has it:
 * what a Tester plays, the clip it recorded, before and after a round, the versions.
 */
import { useEffect } from "react";
import type { EditorInput } from "@/workbench/contributions";
import { ClipView } from "./ClipView";
import { clipsOf, viewOf } from "./place";
import { PlayView } from "./PlayView";
import { RoundView } from "./RoundView";
import { readClips, refresh, usePlace } from "./source";
import styles from "./Game.module.css";

export function GameEditor(_props: { input: EditorInput }) {
  const { detail, factory, chosen, error } = usePlace();
  useEffect(() => void refresh(), []);
  useEffect(() => {
    if (detail) void readClips(clipsOf(detail).map((c) => c.proof));
  }, [detail]);
  const view = viewOf(detail, factory, chosen);
  return (
    <div className={styles.pane}>
      {error && (
        <pre className={styles.problem} role="alert">
          {error}
        </pre>
      )}
      {view === "clip" ? <ClipView /> : view === "round" ? <RoundView /> : <PlayView versions={view === "versions"} />}
    </div>
  );
}

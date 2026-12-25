/** The newest step for the line and the look, at a pace that can be read, wherever the tab's picture is held. */
import { useEffect, useRef, useState } from "react";
import { followClient } from "./client";
import { createPace, type Pace } from "./pace";
import { useFollow } from "./store";
import type { StepBody, WorkStep } from "./types";

const followed = (s: ReturnType<typeof useFollow.getState>) =>
  s.target === null ? "" : s.target.type === "task" ? `task:${s.target.task}` : s.target.type;

export function useNewestStep(): WorkStep | null {
  const target = useFollow(followed);
  const newest = useFollow((s) => s.steps.at(-1)?.id ?? null);
  const [shown, setShown] = useState<{ target: string; id: number } | null>(null);
  const pace = useRef<{ target: string; pace: Pace } | null>(null);
  useEffect(() => {
    if (newest === null) return;
    if (pace.current?.target !== target) {
      pace.current?.pace.stop();
      pace.current = { target, pace: createPace((id) => setShown({ target, id })) };
    }
    pace.current.pace.offer(newest);
  }, [target, newest]);
  useEffect(() => {
    const wake = () => document.visibilityState === "visible" && pace.current?.pace.wake();
    document.addEventListener("visibilitychange", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      pace.current?.pace.stop();
      pace.current = null;
    };
  }, []);
  const id = shown?.target === target ? shown.id : newest;
  return useFollow((s) => s.steps.find((step) => step.id === id) ?? s.steps.at(-1) ?? null);
}

/** A step that is over can be written again, with one more edit or with texts that were held back. */
const stateOf = (s: WorkStep) =>
  s.endedMs === null ? "runs" : [s.endedMs, s.joined, s.added, s.removed, s.hidden, s.object, s.texts].join(" ");

/** The body of `step`. The store reads only that of the step in the tab, so another one is read here. */
export function useStepBody(step: WorkStep | null): StepBody | undefined {
  const streamed = useFollow((s) => (step ? s.bodies.get(step.id) : undefined));
  const [read, setRead] = useState<{ key: string; body: StepBody } | null>(null);
  const [task, id] = [step?.task ?? null, step?.id ?? null];
  const key = step && step.body === "kept" ? `${step.task} ${step.id} ${stateOf(step)}` : null;
  useEffect(() => {
    if (key === null || id === null) return;
    let live = true;
    followClient()
      .step(task, id)
      .then(
        (body) => live && setRead({ key, body }),
        // What the stream brought stays.
        () => {},
      );
    return () => {
      live = false;
    };
  }, [key, task, id]);
  const own = read !== null && read.key === key ? read.body : undefined;
  return step?.endedMs === null ? (streamed ?? own) : (own ?? streamed);
}

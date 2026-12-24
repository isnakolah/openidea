/** The page a flow, a request file and an endpoint share: its head, the times, the form or the source, and the answer. */
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { SegmentedControl, SplitGroup, SplitHandle, SplitPanel } from "@/ui";
import { formatMs } from "../../format";
import type { FlowStep } from "../flowFile";
import type { Outcome, StepRun } from "../flowRun";
import type { View } from "../view";
import { parts } from "./Parts";
import { stateOf } from "./StepCard";
import styles from "./Editor.module.css";

/** Below this the answer goes under the steps. */
const NARROW = 760;
/** The answer's width at first, beside the form and beside the source. */
const WIDTH: Record<View, number> = { form: 460, source: 350 };

export function ViewSwitch({
  view,
  why,
  onChange,
}: {
  view: View;
  /** Why there is no form for this text. */
  why?: string;
  onChange: (view: View) => void;
}) {
  return (
    <SegmentedControl<View>
      aria-label="View"
      value={view}
      options={[
        { value: "form", label: "Form", disabled: !!why, detail: why },
        { value: "source", label: "Source" },
      ]}
      onChange={onChange}
    />
  );
}

/** "2 passed, 20 ms", "Failed at Read it back". */
export function Status({ total, steps }: { total: Outcome | null; steps: readonly Pick<FlowStep, "title">[] }) {
  if (!total) return null;
  const { state, passed, failedAt, totalMs } = total;
  const left = steps.length - passed;
  return (
    <span role="status" className={clsx(styles.summary, parts.ellipsis, state === "failed" ? parts.bad : parts.muted)}>
      {state === "running"
        ? tx("Running…")
        : state === "failed"
          ? tx`Failed at ${steps[failedAt!]?.title ?? ""}`
          : state === "unreached"
            ? tx("Not run")
            : state === "passed"
              ? tx`${passed} passed, ${formatMs(totalMs)}`
              : tx`${passed} passed, ${left} not run`}
    </span>
  );
}

/** A thin line of how long each step took; a press goes to that step. */
export function Times({
  steps,
  results,
  current,
  onSelect,
}: {
  steps: readonly Pick<FlowStep, "title">[];
  results: readonly (StepRun | null)[];
  current: number;
  onSelect: (at: number) => void;
}) {
  if (!results.some((r) => r?.result)) return null;
  return (
    <div className={styles.times} aria-hidden>
      {results.map((r, i) => {
        const state = stateOf(r);
        const ms = r?.result?.totalMs ?? 0;
        return (
          // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- the rows below do the same from the keyboard
          <div
            // oxlint-disable-next-line react/no-array-index-key -- a step is its place
            key={i}
            className={clsx(
              styles.time,
              state === "failed" ? styles.timeBad : (state === "idle" || state === "waiting") && styles.timeNone,
              i === current && styles.timeOn,
            )}
            style={{ flexGrow: Math.max(1, ms) }}
            title={`${steps[i]?.title ?? ""}, ${formatMs(ms)}`}
            onClick={() => onSelect(i)}
          />
        );
      })}
    </div>
  );
}

function useWidth(ref: RefObject<HTMLDivElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const look = () => setWidth(el.clientWidth);
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width;
}

export function EditorFrame({
  view,
  head,
  notices,
  form,
  source,
  answer,
  onKeyDown,
  boxRef,
  ...data
}: {
  view: View;
  head: ReactNode;
  notices?: ReactNode;
  form: ReactNode;
  /** Always there, hidden while the form shows: it holds the text. */
  source: ReactNode;
  answer: ReactNode;
  onKeyDown?: (e: KeyboardEvent) => void;
  boxRef?: RefObject<HTMLDivElement | null>;
} & Record<`data-${string}`, string>) {
  const own = useRef<HTMLDivElement>(null);
  const ref = boxRef ?? own;
  const width = useWidth(ref);
  // Hidden behind another tab it has no width, which is no reason to move anything.
  const [last, setLast] = useState(0);
  if (width && width !== last) setLast(width);
  const across = !last || last >= NARROW;
  const measured = last > 0;
  const layout = useMemo(() => {
    if (!across) return { steps: 56, answer: 44 };
    const answer = measured ? Math.min(60, (WIDTH[view] / last) * 100) : 38;
    return { steps: 100 - answer, answer };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the width it opens with: a wider window doesn't undo a drag
  }, [view, across, measured]);
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the run and undo keys work from any field in it
    <div ref={ref} className={styles.tab} data-view={view} onKeyDown={onKeyDown} {...data}>
      <div className={styles.head}>{head}</div>
      {notices}
      <div className={styles.body}>
        <SplitGroup
          orientation={across ? "horizontal" : "vertical"}
          storageKey={`openidea.api.editor.${view}.${across ? "beside" : "below"}`}
          defaultLayout={layout}
        >
          <SplitPanel id="steps" minSize={across ? 280 : 120}>
            <div className={clsx(styles.side, view !== "form" && styles.hidden)}>{form}</div>
            <div className={clsx(styles.side, view !== "source" && styles.hidden)}>{source}</div>
          </SplitPanel>
          <SplitHandle />
          <SplitPanel id="answer" minSize={across ? 260 : 100}>
            {answer}
          </SplitPanel>
        </SplitGroup>
      </div>
    </div>
  );
}

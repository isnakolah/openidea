/**
 * The rewind under the map: the last day as an activity graph of 5-minute steps (requests in grey, failed
 * requests in red: the higher, the more happened), the day's changes as marks to jump to, Earlier and Later to
 * skip to the next stretch with activity, and a slider that puts the map back in time.
 */
import { useTx } from "@/platform/i18n";
import { Button, IconButton, tooltipAttrs } from "@/ui";
import { clock } from "../../shared/format";
import { activityCurve, activityStops, nextStop, type MarkGroup, type Rewind as RewindData } from "../band/rewind";
import styles from "./system.module.css";

/** The graph's height in its own units (one a pixel); the width is one unit a step. */
const HEIGHT = 32;
/** The progress rail along the graph's foot, like a video's. */
const RAIL = 3;
const BASE = HEIGHT - RAIL;

/** A closed area under `values` (0 to 1), one point a step, standing on the rail. */
function areaPath(values: readonly number[]): string {
  if (!values.length) return "";
  const points = values.map((v, i) => `L${i + 0.5} ${(BASE - v * (BASE - 2)).toFixed(2)}`).join("");
  return `M0 ${BASE}${points}L${values.length} ${BASE}Z`;
}

/** What a mark says: its first changes, and how many more. */
function markText(group: MarkGroup, more: (n: number) => string): string {
  const said = group.marks.slice(0, 3).map((m) => `${clock(m.t)} · ${m.text}`);
  const rest = group.marks.length - said.length;
  return rest > 0 ? `${said.join("\n")}\n${more(rest)}` : said.join("\n");
}

interface RewindProps {
  rewind: RewindData;
  groups: readonly MarkGroup[];
  /** The step shown; `null` is now. */
  index: number | null;
  onChange: (index: number | null) => void;
}

export function Rewind({ rewind, groups, index, onChange }: RewindProps) {
  const tx = useTx();
  const steps = rewind.steps.length;
  const last = steps - 1;
  const at = index ?? last;
  const step = rewind.steps[at];
  const time = step ? clock(step.t) : "";
  const quiet = step && step.calls === 0;
  const label = index === null ? tx`Now · ${time}` : quiet ? tx`${time} · quiet` : time;
  const pick = (i: number) => onChange(i >= last ? null : i);
  const ticks = [0, 0.25, 0.5, 0.75].map((f) => rewind.steps[Math.round(f * last)]);
  const curve = activityCurve(rewind);
  const stops = activityStops(rewind, groups);
  const later = nextStop(stops, at, 1);
  const earlier = nextStop(stops, at, -1);
  const stopTime = (i: number | null) => (i === null ? "" : clock(rewind.steps[i]?.t ?? 0));
  const earlierAt = stopTime(earlier);
  const laterAt = stopTime(later);
  return (
    <section className={styles.rewind} aria-label={tx("Rewind")}>
      <div className={styles.rewindHead}>
        <span className={styles.rewindTitle}>{tx("Rewind")}</span>
        <span className={styles.rewindHint}>
          {rewind.silent
            ? tx("No requests in the last 24 h. Marks still show what changed.")
            : tx("The higher the graph, the more happened. Drag along it, or click a mark to jump.")}
        </span>
        <span className={styles.rewindJumps}>
          <IconButton
            icon="chevron-left"
            size="small"
            title={earlier === null ? tx("No earlier activity") : tx`Earlier activity, at ${earlierAt}`}
            disabled={earlier === null}
            onClick={() => earlier !== null && pick(earlier)}
          />
          <IconButton
            icon="chevron-right"
            size="small"
            title={later === null ? tx("No later activity") : tx`Later activity, at ${laterAt}`}
            disabled={later === null}
            onClick={() => later !== null && pick(later)}
          />
        </span>
        <span className={styles.rewindTime}>{label}</span>
        {index !== null && (
          <Button size="small" variant="ghost" onClick={() => onChange(null)}>
            Back to Now
          </Button>
        )}
      </div>
      <div className={styles.track}>
        <svg
          className={styles.strip}
          viewBox={`0 0 ${steps} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={tx`Requests and failed requests over the last 24 hours, in ${steps} steps`}
        >
          <path d={areaPath(curve.calls)} className={styles.activity} />
          <path d={areaPath(curve.failed)} className={styles.activityFailed} />
          <rect x={0} y={BASE} width={steps} height={RAIL} className={styles.rail} />
          <rect x={0} y={BASE} width={at + 1} height={RAIL} className={styles.played} />
          <line x1={at + 0.5} x2={at + 0.5} y1={0} y2={HEIGHT} className={styles.cursor} />
        </svg>
        <input
          type="range"
          className={styles.range}
          min={0}
          max={last}
          step={1}
          value={at}
          aria-label={tx("Time, over the last 24 hours. The graph shows how much happened")}
          aria-valuetext={label}
          onChange={(e) => pick(Number(e.target.value))}
        />
        {groups.map((g) => {
          const text = markText(g, (n) => tx`and ${n} more`);
          return (
            <button
              key={`${g.index} ${g.kind}`}
              type="button"
              className={styles.markButton}
              data-kind={g.kind}
              data-many={g.marks.length > 1 ? "" : undefined}
              style={{ left: `${(g.index / Math.max(1, last)) * 100}%` }}
              aria-label={tx`${text.replace(/\n/g, ". ")}. Jump here`}
              onClick={() => pick(g.index)}
              data-tooltip-focus=""
              {...tooltipAttrs(text, undefined, true)}
            />
          );
        })}
      </div>
      <div className={styles.ticks} aria-hidden="true">
        {ticks.map((t, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- the ticks are fixed places
          <span key={i}>{t ? clock(t.t) : ""}</span>
        ))}
        <span>{tx("Now")}</span>
      </div>
    </section>
  );
}

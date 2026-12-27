/**
 * The environment as a map of its apps and the services they call, over the last day, with the
 * rewind under it: drag back and the map shows each role's state at that time, easing from one
 * step to the next. One aggregate for the map and one for the rewind, read again every 5 minutes.
 */
import clsx from "clsx";
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AzEnvOverview } from "@/platform/ipc";
import { Button } from "@/ui";
import { clock } from "../../shared/format";
import { azure } from "../api";
import { FitWidth } from "../band/FitWidth";
import { activeEdges, busyNow, frameAt, groupMarks, rewindMarks } from "../band/rewind";
import { MapView } from "../band/MapView";
import { useMapGraph, useRewind } from "../band/useMap";
import { compact } from "../band/words";
import { Mark, azStateWord } from "../parts/Mark";
import { ReadState } from "../pages/ReadState";
import { useAzureRead } from "../pages/useAzureRead";
import { envLabel, go, useAzure } from "../store";
import { MakeAlert } from "./MakeAlert";
import { Rewind } from "./Rewind";
import band from "../band/sections.module.css";
import sections from "../pages/sections.module.css";

export function SystemMap({ env }: { env: AzEnvOverview }) {
  const tx = useTx();
  const label = envLabel(env);
  const insights = env.resources.some((r) => r.kind === "appInsights");
  const { rows, graph } = useMapGraph(insights ? env : null);
  const { rewind } = useRewind(insights ? env.name : null);
  const paused = useAzure((s) => s.paused);
  const alerts = useAzure((s) => s.alerts.value);
  // The day's changes: read when the map opens, not on a timer.
  const activity = useAzureRead(insights ? `activity ${env.name} 24` : null, () => azure.activity(env.name, 24));
  const [index, setIndex] = useState<number | null>(null);
  const [alerting, setAlerting] = useState(false);
  const last = rewind ? rewind.steps.length - 1 : -1;
  const at = index === null || index > last ? null : index;
  const frame = graph && rewind && at !== null ? frameAt(graph, rewind, at) : null;
  const active = graph && rewind ? activeEdges(graph, rewind, at ?? last) : null;
  const busy = !!rewind && busyNow(rewind);
  const marks = rewind
    ? rewindMarks({
        rewind,
        env: env.name,
        alerts: alerts?.fired ?? [],
        activity: activity.value ?? [],
        apps: env.apps,
      })
    : [];
  const groups = rewind ? groupMarks(marks, rewind.steps.length) : [];
  const when = at !== null && rewind ? clock(rewind.steps[at]!.t) : null;
  return (
    <section className={sections.panel} aria-label={tx("System map")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("System map")}</h2>
        <span className={sections.panelSub}>
          {when
            ? tx`${label} at ${when}`
            : graph
              ? tx`${label} · last 24 h · ${compact(graph.requests)} requests`
              : label}
        </span>
        <span className={sections.panelEnd}>
          <Button size="small" disabled={!env.apps.length || !insights} onClick={() => setAlerting(true)}>
            {tx("Make an alert…")}
          </Button>
        </span>
      </div>
      {!insights ? (
        <p className={sections.empty}>
          {tx`${label} has no Application Insights: there are no requests or dependencies to draw.`}
        </p>
      ) : (
        <ReadState reading={rows} retry={rows.retry}>
          {() =>
            graph && (
              <>
                <div className={band.mapScroll}>
                  <FitWidth width={graph.width} height={graph.height}>
                    <MapView
                      graph={graph}
                      env={env.name}
                      label={when ? tx`System map of ${label} at ${when}` : tx`System map of ${label}`}
                      frame={frame}
                      active={active}
                      moving={at === null && busy && !paused}
                      onOpen={go}
                    />
                  </FitWidth>
                </div>
                <div className={band.legend}>
                  {(["healthy", "watch", "failing"] as const).map((s) => (
                    <span key={s} className={band.legendItem}>
                      <Mark state={s} iconOnly size={12} tip={null} label="" />
                      {azStateWord(s)}
                    </span>
                  ))}
                  <span className={band.legendItem}>
                    <i className={band.swatchAsync} aria-hidden="true" />
                    {tx("Async (Service Bus)")}
                  </span>
                  <span className={clsx(!busy && band.muted)}>
                    {graph.requests === 0
                      ? tx("No requests in the last 24 h: the apps are drawn from the environment.")
                      : busy
                        ? tx("Dots are requests moving now.")
                        : tx("Quiet now: no requests in the last 15 minutes.")}
                  </span>
                  {graph.folded > 0 && <span>{tx`${graph.folded} least called services are folded into one box`}</span>}
                </div>
                {rewind && <Rewind rewind={rewind} groups={groups} index={at} onChange={setIndex} />}
              </>
            )
          }
        </ReadState>
      )}
      {alerting && <MakeAlert env={env} onClose={() => setAlerting(false)} />}
    </section>
  );
}

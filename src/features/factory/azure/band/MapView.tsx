/**
 * The system map: boxes for the apps and the services they call, lines for the calls between them,
 * thicker where there are more, in the state colour where they fail or are slow. Requests move along
 * the lines while they really happen (not when paused, not with Reduce Motion). Every box opens its
 * page. With a frame of the rewind it shows the system as it was; colours ease between frames.
 */
import clsx from "clsx";
import { useEffect, useState, type CSSProperties } from "react";
import { useTx } from "@/platform/i18n";
import { tooltipAttrs } from "@/ui";
import { opensText } from "../parts/InLink";
import { Mark, azStateWord } from "../parts/Mark";
import { routeOfResource } from "../pages/resourceRoutes";
import type { AzureRoute } from "../store";
import { edgeMiddle, edgePath, NODE_H, NODE_W, type MapEdge, type MapGraph, type MapNode } from "./graph";
import type { FrameCell, MapFrame } from "./rewind";
import { compact, edgeTitle, nodeLine, nodeTitle, unreadableText } from "./words";
import styles from "./map.module.css";

/** Where a box opens: its app or resource page; nothing for who calls and what is not readable. */
export function routeOfNode(env: string, node: MapNode): AzureRoute | null {
  if (node.app) return { page: "app", env, name: node.app.name };
  if (node.resource) return routeOfResource(env, node.resource);
  if (node.kind === "registry" && node.readable) return { page: "registry", env, name: node.name };
  return null;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** 1 to 3.5 px by the number of calls. */
const widthOf = (calls: number) => (calls > 0 ? 1 + Math.min(2.5, Math.log10(calls + 1) / 1.5) : 1);

/** Room for a label on a line this long. */
const LABEL_ROOM = 150;

interface MapViewProps {
  graph: MapGraph;
  env: string;
  label: string;
  /** A step of the rewind; the live window without one. */
  frame?: MapFrame | null;
  /** What the picked ticket touches: outlined, the rest steps back. */
  touched?: ReadonlySet<string> | null;
  /** The lines that carry requests now: they get a dot. */
  active?: ReadonlySet<string> | null;
  /** The dots move (not paused); they stand still otherwise, and with Reduce Motion. */
  moving: boolean;
  onOpen: (route: AzureRoute) => void;
}

export function MapView({ graph, env, label, frame, touched, active, moving, onOpen }: MapViewProps) {
  const tx = useTx();
  const reduced = useReducedMotion();
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const near = touched?.size ? new Set(touched) : null;
  if (near && touched)
    for (const e of graph.edges) {
      if (touched.has(e.from)) near.add(e.to);
      if (touched.has(e.to)) near.add(e.from);
    }
  const nodeCell = (n: MapNode): FrameCell =>
    frame?.nodes.get(n.id) ?? { calls: n.calls, failed: n.failed, p95: n.p95, state: n.state };
  const edgeCell = (e: MapEdge): FrameCell =>
    frame?.edges.get(e.id) ?? { calls: e.calls, failed: e.failed, p95: e.p95, state: e.state };
  const animate = moving && !reduced;
  return (
    <div
      className={styles.map}
      role="group"
      aria-label={label}
      style={{ width: graph.width, height: graph.height } as CSSProperties}
    >
      <svg className={styles.lines} width={graph.width} height={graph.height} aria-hidden="true">
        {graph.edges.map((e) => {
          const from = byId.get(e.from);
          const to = byId.get(e.to);
          if (!from || !to) return null;
          const cell = edgeCell(e);
          const d = edgePath(from, to);
          const mine = !!touched?.has(e.from) || !!touched?.has(e.to);
          const faded = !!near && !mine;
          const mid = edgeMiddle(from, to);
          const room = Math.abs(to.x - from.x) - NODE_W >= LABEL_ROOM - NODE_W / 2;
          return (
            <g key={e.id} className={clsx(faded && styles.faded)}>
              <path
                d={d}
                className={clsx(styles.edge, e.async && styles.async, e.image && styles.image, mine && styles.mine)}
                data-state={cell.calls > 0 ? cell.state : "quiet"}
                style={{ strokeWidth: widthOf(cell.calls) }}
              >
                <title>{edgeTitle(e, from, to, cell)}</title>
              </path>
              {cell.calls > 0 && !e.image && room && (
                <text x={mid.x} y={mid.y - 5} className={styles.edgeLabel} textAnchor="middle">
                  {compact(cell.calls)}
                </text>
              )}
              {!e.image &&
                active?.has(e.id) &&
                (animate ? (
                  <circle r={3} className={styles.dot} data-state={cell.state}>
                    <animateMotion dur={e.async ? "1.8s" : "1.3s"} repeatCount="indefinite" path={d} />
                  </circle>
                ) : (
                  <circle r={3} cx={mid.x} cy={mid.y} className={styles.dot} data-state={cell.state} />
                ))}
            </g>
          );
        })}
      </svg>
      {graph.nodes.map((n) => {
        const cell = nodeCell(n);
        const route = routeOfNode(env, n);
        const mine = !!touched?.has(n.id);
        const faded = !!near && !near.has(n.id);
        const title = nodeTitle(n);
        const line = nodeLine(n, cell);
        const unreadable = unreadableText(n);
        const tip = [title, `${azStateWord(cell.state)} · ${line}`, unreadable, route ? opensText(route) : null]
          .filter(Boolean)
          .join("\n");
        const name = n.kind === "outside" ? tx("Who calls") : n.kind === "more" ? tx`${n.folded} more` : n.name;
        return (
          <button
            key={n.id}
            type="button"
            className={clsx(
              styles.node,
              mine && styles.mine,
              faded && styles.faded,
              !n.readable && styles.external,
              !route && styles.still,
            )}
            data-state={cell.state}
            style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H } as CSSProperties}
            aria-label={tip.replace(/\n/g, ". ")}
            aria-disabled={route ? undefined : true}
            onClick={() => route && onOpen(route)}
            data-tooltip-focus=""
            {...tooltipAttrs(tip, undefined, true)}
          >
            <Mark state={cell.state} iconOnly size={12} tip={null} label="" className={styles.mark} />
            <span className={styles.text}>
              <span className={styles.name}>
                {name}
                {n.detail && n.kind !== "outside" && <span className={styles.detail}>{` ${n.detail}`}</span>}
              </span>
              <span className={styles.line}>{line}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

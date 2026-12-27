/**
 * The map and the rewind of one environment, read while they show: one aggregate each over the last
 * day, again every 5 minutes (they are day-long windows; a faster poll would only cost reads).
 */
import { useMemo } from "react";
import type { AzEnvOverview } from "@/platform/ipc";
import { useAzureRead, type PageReading } from "../pages/useAzureRead";
import { useAzure } from "../store";
import { band } from "./api";
import { buildGraph, type MapGraph } from "./graph";
import type { MapRow, RewindRow } from "./kql";
import { bucketRewind, type Rewind } from "./rewind";

const EVERY_MS = 5 * 60_000;

export interface MapReading {
  rows: PageReading<MapRow[]>;
  graph: MapGraph | null;
}

/** The env's graph; `null` until its rows are read. `env` `null` reads nothing. */
export function useMapGraph(env: AzEnvOverview | null | undefined): MapReading {
  const name = env?.name ?? null;
  const rows = useAzureRead(name && `band map ${name}`, () => band.map(name!), EVERY_MS);
  const registries = useAzure((s) => s.config?.registries);
  const graph = useMemo(
    () => (env && rows.value ? buildGraph({ rows: rows.value, env, registries }) : null),
    [env, rows.value, registries],
  );
  return { rows, graph };
}

export interface RewindReading {
  rows: PageReading<RewindRow[]>;
  rewind: Rewind | null;
}

export function useRewind(env: string | null): RewindReading {
  const rows = useAzureRead(env && `band rewind ${env}`, () => band.rewind(env!), EVERY_MS);
  const at = rows.at;
  const rewind = useMemo(
    () => (rows.value && at !== null && at !== undefined ? bucketRewind(rows.value, at) : null),
    [rows.value, at],
  );
  return { rows, rewind };
}

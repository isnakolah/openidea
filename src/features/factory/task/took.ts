/** How long a test took: "4 ms", "4.2 s"; a test tree has no use for "under a minute". */
import { duration } from "../shared/format";

export const took = (ms: number): string =>
  ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : duration(ms);

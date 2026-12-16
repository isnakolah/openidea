/** What API testing adds to a route's gutter icon: whether a flow covers it, and the flow commands. */
import type { MenuItem } from "@/ui";
import type { EndpointEntry } from "@/workbench/contributions";

export interface GutterFlows {
  /** False: no flow goes through it, and nobody said it needs none. */
  covered: (e: EndpointEntry) => boolean;
  /** Commands for the endpoints declared on a line. */
  items: (list: readonly EndpointEntry[]) => MenuItem[];
  /** The endpoints of a file the store knows, for languages whose icons another editor part draws. */
  at: (path: string, line: number) => EndpointEntry[];
  onChange: (listener: () => void) => () => void;
}

let flows: GutterFlows | null = null;
export const provideGutterFlows = (f: GutterFlows): (() => void) => {
  flows = f;
  return () => {
    if (flows === f) flows = null;
  };
};
export const gutterFlows = (): GutterFlows | null => flows;

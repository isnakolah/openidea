/** Splits a console line's styled spans at link and find-match boundaries for rendering. */
import type { PluginConsoleLinkMatch } from "@/ui/consoleRules";
import { segmentSpans, type SpanMark, type SpanSegment } from "@/ui/spanSegments";
import type { Span } from "./console";
import type { OutputLink } from "./links";

export type SegmentLink = OutputLink | PluginConsoleLinkMatch;

export function mergeSegmentLinks(
  builtin: readonly SegmentLink[],
  plugin: readonly PluginConsoleLinkMatch[],
): readonly SegmentLink[] {
  if (plugin.length === 0) return builtin;
  const merged = [...builtin];
  let added = false;
  for (const link of plugin) {
    if (!builtin.some((b) => link.start < b.end && b.start < link.end)) {
      merged.push(link);
      added = true;
    }
  }
  return added ? merged.sort((a, b) => a.start - b.start) : builtin;
}

/** A find match on one line, in UTF-16 offsets. */
export type SegmentMark = SpanMark;

export type Segment = SpanSegment<SegmentLink>;

export function segmentLine(
  spans: readonly Span[],
  links: readonly SegmentLink[],
  marks: readonly SegmentMark[] = [],
): Segment[] {
  return segmentSpans<SegmentLink>(spans, links, marks);
}

/** The pieces of the link `is` picks as one: it has a colour of its own, so colours inside it don't split it. */
export function joinLink<L extends { start: number; end: number }>(
  segments: readonly SpanSegment<L>[],
  is: (link: L) => boolean,
): SpanSegment<L>[] {
  const out: SpanSegment<L>[] = [];
  for (const s of segments) {
    const prev = out[out.length - 1];
    if (prev?.link && prev.link === s.link && !prev.mark && !s.mark && is(prev.link))
      out[out.length - 1] = { ...prev, text: prev.text + s.text };
    else out.push(s);
  }
  return out;
}

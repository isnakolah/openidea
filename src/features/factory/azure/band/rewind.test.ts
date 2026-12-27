import { describe, expect, it } from "vitest";
import type { AzActivity, AzAppSummary, AzFiredAlert } from "@/platform/ipc";
import { buildGraph } from "./graph";
import type { MapRow, RewindRow } from "./kql";
import {
  activeEdges,
  activityCurve,
  activityStops,
  bucketRewind,
  busyNow,
  frameAt,
  groupMarks,
  revisionShort,
  rewindMarks,
  nextStop,
  stepAt,
  type RewindMark,
} from "./rewind";

const MIN = 60_000;
const NOW = Date.parse("2026-12-27T02:02:00Z");
const STEP = 5 * MIN;
/** The start of the step `ago` steps before the current one. */
const stepStart = (ago: number) => Math.floor(NOW / STEP) * STEP - ago * STEP;
const hourOf = (t: number) => Math.floor(t / (60 * MIN)) * 60 * MIN;

const API = "ca-x-api";
const app = (name: string, created = "2026-12-26T20:00:00Z"): AzAppSummary => ({
  id: `/apps/${name}`,
  name,
  role: "api",
  latestRevision: `${name}--0000007`,
  runningStatus: "Running",
  fqdn: null,
  revisions: [
    {
      name: `${name}--0000007`,
      active: true,
      trafficWeight: 100,
      image: "example.io/api:1",
      createdTime: created,
      healthState: "Healthy",
      provisioningState: "Provisioned",
      runningState: "Running",
      replicas: 1,
    },
  ],
});

const role = (ago: number, calls: number, failed = 0): RewindRow => ({
  part: "role",
  t: stepStart(ago),
  role: API,
  target: "",
  calls,
  failed,
  p95: 100,
});

describe("bucketRewind", () => {
  it("has every 5-minute step of the day, quiet ones empty", () => {
    const r = bucketRewind([role(0, 10), role(2, 5, 1)], NOW);
    expect(r.steps).toHaveLength(288);
    expect(r.steps.at(-1)!.t).toBe(stepStart(0));
    expect(r.steps.at(-1)!.calls).toBe(10);
    expect(r.steps.at(-3)).toMatchObject({ calls: 5, failed: 1 });
    expect(r.steps.at(-2)!.calls).toBe(0);
    expect(r.silent).toBe(false);
  });

  it("adds rows of the same role and step, and drops rows outside the day", () => {
    const r = bucketRewind([role(1, 3), role(1, 4), role(400, 99)], NOW);
    expect(r.steps.at(-2)!.calls).toBe(7);
    expect(r.steps.reduce((s, x) => s + x.calls, 0)).toBe(7);
  });

  it("marks quiet stretches of 15 minutes or more, and a silent day", () => {
    const r = bucketRewind([role(0, 1), role(4, 1), role(6, 1)], NOW);
    // Steps -3..-1 are quiet (3 steps); step -5 alone is too short.
    expect(r.quiet.at(-1)).toEqual({ from: 284, to: 286 });
    expect(r.quiet.some((q) => q.from === 282)).toBe(false);
    const night = bucketRewind([], NOW);
    expect(night.silent).toBe(true);
    expect(night.quiet).toEqual([{ from: 0, to: 287 }]);
    expect(activityCurve(night).calls.every((v) => v === 0)).toBe(true);
    expect(busyNow(night)).toBe(false);
  });

  it("finds the step of a time", () => {
    const r = bucketRewind([], NOW);
    expect(stepAt(r, NOW)).toBe(287);
    expect(stepAt(r, 0)).toBe(0);
    expect(stepAt(r, NOW + 60 * MIN)).toBe(287);
  });
});

describe("activity graph", () => {
  it("scales requests to the busiest step, failures on the same scale", () => {
    const curve = activityCurve(bucketRewind([role(10, 100, 25), role(5, 4)], NOW));
    expect(curve.calls).toHaveLength(288);
    expect(Math.max(...curve.calls)).toBeCloseTo(1);
    const at = curve.calls.indexOf(Math.max(...curve.calls));
    expect(curve.failed[at]).toBeCloseTo(0.5);
    expect(curve.calls[0]).toBe(0);
  });

  it("stops at marks, peaks and where failures start, a stretch apart", () => {
    const rows = [...Array.from({ length: 40 }, (_, i) => role(i, 10)), role(30, 60), role(12, 10, 3), role(11, 10, 3)];
    const r = bucketRewind(rows, NOW);
    const peak = 287 - 30;
    const failing = 287 - 12;
    const groups = [
      { index: 100, kind: "deploy" as const, marks: [] },
      { index: 102, kind: "config" as const, marks: [] },
    ];
    const stops = activityStops(r, groups);
    expect(stops).toEqual([100, peak, failing]);
    expect(nextStop(stops, 0, 1)).toBe(100);
    expect(nextStop(stops, 100, 1)).toBe(peak);
    expect(nextStop(stops, peak, -1)).toBe(100);
    expect(nextStop(stops, 287, 1)).toBeNull();
    expect(nextStop(stops, 100, -1)).toBeNull();
  });
});

describe("frameAt", () => {
  const rows: MapRow[] = [
    { part: "role", caller: "", callee: API, target: "", type: "", calls: 100, failed: 0, p95: 90, last: "" },
    {
      part: "dep",
      caller: API,
      callee: "",
      target: "psql-x.postgres.database.azure.com | db",
      type: "postgresql",
      calls: 300,
      failed: 0,
      p95: 9,
      last: "",
    },
  ];
  const graph = buildGraph({ rows, env: { apps: [app(API)], resources: [], health: null } });
  const dep = (t: number, calls: number, failed = 0): RewindRow => ({
    part: "dep",
    t: hourOf(t),
    role: API,
    target: "psql-x.postgres.database.azure.com | db",
    calls,
    failed,
    p95: 9,
  });

  it("shows each app's requests in that step and the calls of its hour", () => {
    const rewind = bucketRewind([role(0, 20, 5), dep(stepStart(0), 40)], NOW);
    const frame = frameAt(graph, rewind, 287);
    expect(frame.nodes.get(`app:${API}`)).toMatchObject({ calls: 20, failed: 5, state: "failing" });
    expect(frame.nodes.get("postgres:psql-x")).toMatchObject({ calls: 40, state: "healthy" });
    const edge = graph.edges.find((e) => e.to === "postgres:psql-x")!;
    expect(frame.edges.get(edge.id)!.calls).toBe(40);
    expect(activeEdges(graph, rewind, 287).has(edge.id)).toBe(true);
  });

  it("draws nothing moving while it was quiet", () => {
    const rewind = bucketRewind([dep(stepStart(0), 40)], NOW);
    expect(activeEdges(graph, rewind, 287).size).toBe(0);
    expect(frameAt(graph, rewind, 0).nodes.get(`app:${API}`)!.calls).toBe(0);
  });
});

describe("rewindMarks and groupMarks", () => {
  const rewind = bucketRewind([], NOW);
  const alert = (name: string, startedAt: string, environment: string | null): AzFiredAlert =>
    ({ id: name, name, severity: "Sev2", state: "new", condition: "fired", startedAt, environment }) as AzFiredAlert;
  const activity = (at: string, status: string, operation: string, resourceType: string): AzActivity =>
    ({ at, status, operation, resourceType, resource: "appcs-x", level: "Informational", caller: "" }) as AzActivity;

  it("puts the day's deploys, alerts, config changes and failures on the slider", () => {
    const marks = rewindMarks({
      rewind,
      env: "nonprod",
      apps: [app(API, "2026-12-26T20:00:00Z")],
      alerts: [
        alert("High 5xx", "2026-12-26T21:00:00Z", "nonprod"),
        alert("Other env", "2026-12-26T21:00:00Z", "prod"),
        alert("Last week", "2026-12-19T21:00:00Z", null),
      ],
      activity: [
        activity(
          "2026-12-26T22:00:00Z",
          "Succeeded",
          "Write key-value",
          "Microsoft.AppConfiguration/configurationStores",
        ),
        activity("2026-12-26T23:00:00Z", "Failed", "Restart", "Microsoft.App/containerApps"),
        activity("2026-12-26T23:30:00Z", "Succeeded", "Restart", "Microsoft.App/containerApps"),
      ],
    });
    expect(marks.map((m) => m.kind)).toEqual(["deploy", "alert", "config", "failed"]);
    expect(marks[0]!.index).toBe(stepAt(rewind, Date.parse("2026-12-26T20:00:00Z")));
  });

  it("keeps one group per step, and buckets dense marks into stretches", () => {
    const mark = (index: number, kind: RewindMark["kind"]): RewindMark => ({ t: index, index, kind, text: "" });
    const few = groupMarks([mark(10, "config"), mark(10, "failed"), mark(20, "deploy")], 288);
    expect(few.map((g) => [g.index, g.kind, g.marks.length])).toEqual([
      [10, "failed", 2],
      [20, "deploy", 1],
    ]);
    const many = groupMarks(
      Array.from({ length: 288 }, (_, i) => mark(i, "deploy")),
      288,
    );
    expect(many.length).toBeLessThanOrEqual(41);
    expect(many.reduce((s, g) => s + g.marks.length, 0)).toBe(288);
  });

  it("shortens revision names", () => {
    expect(revisionShort("ca-x-api--0000100")).toBe("0000100");
    expect(revisionShort("plain")).toBe("plain");
  });
});

import { describe, expect, it } from "vitest";
import type { AdoRun, AzAppSummary, AzConfigChange, AzFiredAlert, AzTable, Incident } from "@/platform/ipc";
import {
  activeHolds,
  barsOf,
  binMinutes,
  compact,
  eventsByBar,
  impactOf,
  incidentSpan,
  mergeTimeline,
  phaseOfIncident,
  renderWriteUp,
  seriesQuery,
  shortImage,
  timelineRows,
  type TimelineEvent,
} from "./model";

const T = (hhmm: string) => Date.parse(`2026-12-26T${hhmm}:00Z`);
const iso = (hhmm: string) => new Date(T(hhmm)).toISOString();

const incident = (over: Partial<Incident> = {}): Incident => ({
  version: 1,
  id: "20261226-1055-nonprod-api-5xx",
  title: "Nonprod api 5xx",
  env: "nonprod",
  app: "ca-orders-np-eus-api",
  severity: "Sev3",
  alertId: null,
  startedAt: iso("10:55"),
  startedBy: null,
  lead: "person",
  resolvedAt: null,
  notes: [{ id: "n1", at: iso("10:56"), who: "person", text: "Held deploy-app-configuration" }],
  actions: [
    {
      id: "a1",
      title: "Restore Certificates:Issuer",
      detail: null,
      owner: "person",
      createdAt: iso("10:56"),
      doneAt: iso("10:58"),
    },
    { id: "a2", title: "Guard the mapper", detail: null, owner: "builder", createdAt: iso("10:56"), doneAt: null },
  ],
  holds: [
    { id: "h1", what: "Deploys to prod", env: "prod", by: "lead", since: iso("10:52"), releasedAt: null },
    {
      id: "h2",
      what: "deploy-app-configuration",
      env: "nonprod",
      by: "person",
      since: iso("10:55"),
      releasedAt: iso("11:10"),
    },
  ],
  updatedAt: iso("10:58"),
  ...over,
});

const alert = (id: string, at: string, environment: string | null = "nonprod"): AzFiredAlert => ({
  id,
  name: "HTTP 5xx",
  severity: "Sev3",
  state: "new",
  condition: "fired",
  startedAt: iso(at),
  target: "ca-orders-np-eus-api",
  targetType: "microsoft.app/containerapps",
  environment,
  description: null,
});

const app: AzAppSummary = {
  id: "/x/api",
  name: "ca-orders-np-eus-api",
  role: "api",
  latestRevision: "ca-orders-np-eus-api--r-0f3a2",
  runningStatus: "Running",
  fqdn: null,
  revisions: [
    {
      name: "ca-orders-np-eus-api--r-0f3a2",
      active: true,
      trafficWeight: 100,
      image: "acrshareddeus.azurecr.io/orders-api@sha256:4e1c9d0aaaaaaaaaaaa",
      createdTime: iso("10:41"),
      healthState: "Healthy",
      provisioningState: "Provisioned",
      runningState: "Running",
      replicas: 1,
    },
    {
      name: "ca-orders-np-eus-api--r-old",
      active: true,
      trafficWeight: 0,
      image: "x",
      createdTime: iso("08:00"),
      healthState: "Healthy",
      provisioningState: "Provisioned",
      runningState: "Running",
      replicas: 1,
    },
  ],
};

const run: AdoRun = {
  id: 51941,
  number: "51941",
  definitionId: 7,
  definitionName: "deploy-app-configuration",
  status: "completed",
  result: "succeeded",
  sourceBranch: "refs/heads/main",
  sourceVersion: "abc",
  prId: null,
  reason: "manual",
  queuedAt: iso("10:35"),
  startedAt: iso("10:36"),
  finishedAt: iso("10:37"),
  requestedFor: "x",
} as AdoRun;

const change = (key: string, at: string, value: string | null, masked = false): AzConfigChange => ({
  at: iso(at),
  key,
  label: "nonprod",
  value,
  masked,
  keyVaultRef: null,
});

describe("the incident's clock", () => {
  it("spans from a while before the start to the end, or now", () => {
    const span = incidentSpan(incident(), T("11:05"));
    expect(span).toEqual({ from: T("10:25"), to: T("11:05") });
    expect(incidentSpan(incident({ resolvedAt: iso("11:00") }), T("12:00")).to).toBe(T("11:00"));
  });

  it("grows the bin so that the chart keeps at most 120 bars", () => {
    expect(binMinutes({ from: 0, to: 40 * 60_000 })).toBe(1);
    expect(binMinutes({ from: 0, to: 6 * 60 * 60_000 })).toBe(5);
    expect(binMinutes({ from: 0, to: 30 * 24 * 60 * 60_000 })).toBe(480);
    expect(binMinutes({ from: 0, to: 60 * 24 * 60 * 60_000 })).toBe(1440);
  });

  it("asks for one app's requests, bounded", () => {
    const q = seriesQuery({ from: T("10:25"), to: T("11:05") }, 1, 'ca"api');
    expect(q).toContain("datetime(2026-12-26T10:25:00.000Z) .. datetime(2026-12-26T11:05:00.000Z)");
    expect(q).toContain('cloud_RoleName =~ "ca\\"api"');
    expect(q).toContain("bin(timestamp, 1m)");
    expect(q).toContain("take 2000");
  });

  it("fills minutes without requests and measures the impact", () => {
    const table: AzTable = {
      columns: [
        { name: "t", type: "datetime" },
        { name: "requests", type: "long" },
        { name: "failed", type: "long" },
      ],
      rows: [
        [iso("10:50"), "400", "1"],
        [iso("10:56"), "400", "12"],
        [iso("10:57"), "400", "14"],
      ],
    };
    const span = { from: T("10:50"), to: T("11:00") };
    const bars = barsOf(table, span, 1, T("11:00") + 30_000);
    expect(bars).toHaveLength(11);
    expect(bars[1]).toMatchObject({ requests: 0, failed: 0, partial: false });
    expect(bars.at(-1)!.partial).toBe(true);
    const impact = impactOf(bars, T("10:55"));
    expect(impact).toMatchObject({ failed: 26, requests: 800, since: T("10:50"), peak: 14 });
    expect(impact.before).toBeCloseTo(1 / 400);
    // No failure since 10:58: the incident is watched, not open.
    expect(phaseOfIncident(incident(), bars, T("11:00") + 30_000)).toBe("watching");
    expect(phaseOfIncident(incident({ resolvedAt: iso("11:00") }), bars, T("11:01"))).toBe("resolved");
    expect(barsOf(null, span, 1, T("11:00"))).toHaveLength(11);
  });
});

describe("the timeline", () => {
  const span = { from: T("10:25"), to: T("11:05") };

  it("merges alerts, revisions, runs, config changes, notes, actions and holds on one clock", () => {
    const events = mergeTimeline(
      {
        incident: incident(),
        alerts: [alert("a1", "10:44"), alert("a2", "10:44", "prod"), alert("old", "09:00")],
        apps: [app],
        runs: [run],
        activity: [
          {
            at: iso("10:40"),
            caller: "x",
            operation: "Create or Update Container App",
            status: "Started",
            resource: "api",
            resourceType: "",
            level: "",
          },
          {
            at: iso("10:40"),
            caller: "x",
            operation: "Create or Update Container App",
            status: "Succeeded",
            resource: "api",
            resourceType: "",
            level: "",
          },
        ],
        config: [change("Certificates:Issuer", "10:37", ""), change("Db:Password", "10:38", null, true)],
      },
      span,
    );
    expect(events.map((e) => [e.kind, e.title])).toEqual([
      ["config", "Certificates:Issuer (nonprod) changed"],
      ["run", "Run 51941 of deploy-app-configuration"],
      ["config", "Db:Password (nonprod) changed"],
      ["change", "Create or Update Container App"],
      ["deploy", "ca-orders-np-eus-api--r-0f3a2 of api created"],
      ["alert", "HTTP 5xx fired"],
      ["hold", "Held: Deploys to prod"],
      ["hold", "Held: deploy-app-configuration"],
      ["incident", "Incident started"],
      ["note", "Held deploy-app-configuration"],
      ["action", "Done: Restore Certificates:Issuer"],
      ["hold", "Released: deploy-app-configuration"],
    ]);
    expect(events[0]!.detail).toBe("Set to an empty value");
    expect(events[2]!.detail).toBe("Value hidden: it looks secret");
    expect(events[4]!.detail).toContain("orders-api@sha256:4e1c9d0");
    expect(events[4]!.to).toEqual({ page: "app", env: "nonprod", name: "ca-orders-np-eus-api" });
  });

  it("folds dense runs of one kind into buckets, and never folds alerts or notes", () => {
    const many: TimelineEvent[] = Array.from({ length: 200 }, (_, i) => ({
      key: `c${i}`,
      at: T("10:30") + i * 1000,
      kind: "config",
      state: "notYet",
      title: `K${i}`,
      detail: null,
      who: null,
      to: null,
      run: null,
    }));
    const note: TimelineEvent = { ...many[0]!, key: "n", kind: "note", at: T("10:31") + 500 };
    const rows = timelineRows([...many, note].sort((a, b) => a.at - b.at));
    expect(rows.length).toBeLessThanOrEqual(80);
    expect(rows.some((r) => r.kind === "one" && r.event.key === "n")).toBe(true);
    expect(rows.filter((r) => r.kind === "many").length).toBeGreaterThan(0);
    expect(rows.reduce((n, r) => n + (r.kind === "many" ? r.events.length : 1), 0)).toBe(201);
    expect(timelineRows(many.slice(0, 10))).toHaveLength(10);
  });

  it("pins events to the bar they fall in", () => {
    const bars = barsOf(null, { from: T("10:40"), to: T("10:45") }, 1, T("10:45"));
    const events = mergeTimeline(
      { incident: incident({ notes: [], holds: [], actions: [] }), alerts: [alert("a", "10:44")] },
      span,
    );
    const pins = eventsByBar(events, bars);
    expect(pins.get(4)?.map((e) => e.kind)).toEqual(["alert"]);
  });
});

describe("the write-up", () => {
  it("says what happened, the impact, the actions, the holds and what is left", () => {
    const i = incident({ resolvedAt: iso("11:15") });
    const events = mergeTimeline({ incident: i, runs: [run] }, { from: T("10:25"), to: T("11:15") });
    const text = renderWriteUp(i, events, {
      envLabel: "Nonprod",
      now: T("11:20"),
      stamp: (ms) => new Date(ms).toISOString().slice(11, 16),
      zone: "UTC",
      impact: { failed: 212, requests: 6800, since: T("10:41"), before: 0.001, during: 0.031, peak: 14 },
    });
    expect(text).toContain("# Nonprod api 5xx");
    expect(text).toContain("- Environment: Nonprod");
    expect(text).toContain("- Resolved: 11:15 (open for 20 min)");
    expect(text).toContain(
      "212 of 6800 requests failed with 500 or more since it started (3.1%, against 0.1% before).",
    );
    expect(text).toContain("- 10:37 Run 51941 of deploy-app-configuration — main");
    expect(text).toContain("- [x] Restore Certificates:Issuer (You, done 10:58)");
    expect(text).toContain("- [ ] Guard the mapper (Builder)");
    expect(text).toContain("- deploy-app-configuration: held from 10:55 to 11:10");
    expect(text).toContain("- Deploys to prod: held since 10:52");
    expect(text).toContain("## Follow-ups\n\n- Guard the mapper (Builder)");
    expect(text).toContain("- 10:56 You: Held deploy-app-configuration");
  });

  it("says plainly when there was no traffic", () => {
    const text = renderWriteUp(incident({ notes: [], actions: [], holds: [] }), [], {
      envLabel: "Dev",
      now: T("11:00"),
    });
    expect(text).toContain("Application Insights recorded no requests for this time.");
    expect(text).toContain("Still open (for 5 min so far)");
    expect(text).toContain("None yet.");
  });
});

describe("helpers", () => {
  it("keeps only the holds of open incidents that are not released", () => {
    expect(activeHolds([incident(), incident({ id: "b", resolvedAt: iso("11:00") })]).map((h) => h.hold.id)).toEqual([
      "h1",
    ]);
  });

  it("shortens images and counts", () => {
    expect(shortImage("acr.azurecr.io/orders-api@sha256:4e1c9d0aaaa")).toBe("orders-api@sha256:4e1c9d0");
    expect(shortImage("nginx:1.27")).toBe("nginx:1.27");
    expect(compact(950)).toBe("950");
    expect(compact(1234)).toBe("1.2K");
  });
});

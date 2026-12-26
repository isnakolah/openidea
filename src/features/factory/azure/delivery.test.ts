import { describe, expect, it } from "vitest";
import type { AdoApproval, AdoRun, AdoTimelineRecord, AzureEnvironment, TaskCard } from "@/platform/ipc";
import {
  chipOf,
  chipText,
  deliveryOf,
  envOfStage,
  matchRuns,
  mergedPullRequest,
  sameCommit,
  type Delivery,
  type DeliveryInput,
} from "./delivery";
import { jobsOf, recordState, stagesOf, tasksOf, took } from "./timeline";

const ENVS: Pick<AzureEnvironment, "name" | "label" | "prod">[] = [
  { name: "dev", label: null, prod: false },
  { name: "nonprod", label: "Nonprod", prod: false },
  { name: "prod", label: null, prod: true },
];

const MERGE = "4e1c9d0a7b3f";

const run = (id: number, over: Partial<AdoRun> = {}): AdoRun => ({
  id,
  number: `20261226.${id}`,
  definitionId: 1,
  definitionName: "build-deploy-code-api",
  status: "completed",
  result: "succeeded",
  sourceBranch: "main",
  sourceVersion: MERGE,
  prId: null,
  reason: "individualCI",
  queuedAt: "2026-12-26T10:28:00Z",
  startedAt: "2026-12-26T10:28:10Z",
  finishedAt: "2026-12-26T10:58:00Z",
  requestedFor: "Build Service",
  ...over,
});

let ids = 0;
const record = (
  kind: AdoTimelineRecord["kind"],
  name: string,
  over: Partial<AdoTimelineRecord> = {},
): AdoTimelineRecord => ({
  id: over.id ?? `r${++ids}`,
  parentId: null,
  kind,
  name,
  identifier: null,
  state: "completed",
  result: "succeeded",
  startedAt: "2026-12-26T10:30:00Z",
  finishedAt: "2026-12-26T10:36:00Z",
  logId: null,
  order: null,
  errorCount: 0,
  warningCount: 0,
  issues: [],
  ...over,
});

const stage = (name: string, order: number, over: Partial<AdoTimelineRecord> = {}) =>
  record("stage", name, { id: `stage-${name}`, order, ...over });

/** Build, dev and nonprod done; prod waits at its approval. */
function waitingAtProd(): AdoTimelineRecord[] {
  return [
    stage("Build", 1),
    stage("Deploy_dev", 2, { finishedAt: "2026-12-26T10:36:00Z" }),
    stage("Deploy to nonprod", 3, { identifier: "deploy_nonprod", finishedAt: "2026-12-26T10:41:00Z" }),
    stage("Deploy_prod", 4, { state: "pending", result: null, startedAt: null, finishedAt: null }),
    record("checkpoint", "Checkpoint", {
      id: "cp",
      parentId: "stage-Deploy_prod",
      state: "inProgress",
      result: null,
      startedAt: "2026-12-26T10:42:00Z",
      finishedAt: null,
    }),
    record("checkpoint", "Approval", {
      id: "approval-1",
      parentId: "cp",
      state: "inProgress",
      result: null,
      startedAt: "2026-12-26T10:42:00Z",
      finishedAt: null,
    }),
  ];
}

const approval = (over: Partial<AdoApproval> = {}): AdoApproval => ({
  id: "approval-1",
  status: "pending",
  pipelineName: "build-deploy-code-api",
  runId: 51938,
  stageName: "Deploy_prod",
  createdOn: "2026-12-26T10:42:00Z",
  instructions: null,
  minRequiredApprovers: 1,
  approvers: ["Daniel"],
  ...over,
});

const input = (over: Partial<DeliveryInput> = {}): DeliveryInput => ({
  pr: 8841,
  runs: [run(51938)],
  timelines: new Map([[51938, waitingAtProd()]]),
  environments: ENVS,
  approvals: [],
  ...over,
});

const states = (d: Delivery) => d.envs.map((e) => [e.name, e.state]);

describe("the merged pull request of a card", () => {
  const card = (over: Partial<TaskCard>) => over as TaskCard;

  it("is the team's own when it is merged, with its merge commit", () => {
    const pr = { id: 8841, state: "merged", mergeCommit: MERGE } as TaskCard["pullRequest"];
    expect(mergedPullRequest(card({ pullRequest: pr }))).toEqual({ id: 8841, mergeCommit: MERGE });
  });

  it("is none while it is open, and a Jira ticket's first completed one by its number", () => {
    const open = { id: 8841, state: "open", mergeCommit: null } as TaskCard["pullRequest"];
    expect(mergedPullRequest(card({ pullRequest: open }))).toBeNull();
    const mirror = {
      pullRequests: [
        { id: 9, status: "active" },
        { id: 7, status: "completed" },
      ],
    } as TaskCard["mirror"];
    expect(mergedPullRequest(card({ mirror }))).toEqual({ id: 7, mergeCommit: null });
  });
});

describe("the runs a merge started", () => {
  it("are those of its pull request or of its merge commit, short or long", () => {
    const runs = [
      run(1, { prId: 8841, sourceVersion: "ffff000" }),
      run(2, { sourceVersion: MERGE.toUpperCase() }),
      run(3, { sourceVersion: "4e1c9d0" }),
      run(4, { sourceVersion: "4e1c9" }),
      run(5, { sourceVersion: "aaaa1111" }),
    ];
    expect(matchRuns(runs, { id: 8841, mergeCommit: MERGE }).map((r) => r.id)).toEqual([1, 2, 3]);
    expect(matchRuns(runs, { id: 8841, mergeCommit: null }).map((r) => r.id)).toEqual([1]);
    expect(sameCommit("", "")).toBe(false);
  });
});

describe("the environment of a stage", () => {
  const names = ENVS.map((e) => e.name);

  it("is the one its name or identifier is, or contains, the longest name first", () => {
    expect(envOfStage({ name: "Deploy to nonprod", identifier: null }, names)).toBe("nonprod");
    expect(envOfStage({ name: "Promote", identifier: "Deploy_NonProd" }, names)).toBe("nonprod");
    expect(envOfStage({ name: "PROD", identifier: null }, names)).toBe("prod");
    expect(envOfStage({ name: "Deploy_prod", identifier: null }, names)).toBe("prod");
    expect(envOfStage({ name: "Build", identifier: "build" }, names)).toBeNull();
  });
});

describe("a timeline", () => {
  it("is read as a tree: stages in order, the jobs of a stage through its phases, the steps of a job", () => {
    const records = [
      stage("Deploy", 2, { id: "s2" }),
      stage("Build", 1, { id: "s1" }),
      record("phase", "Phase", { id: "p1", parentId: "s1" }),
      record("job", "Test", { id: "j2", parentId: "p1", order: 2 }),
      record("job", "Compile", { id: "j1", parentId: "p1", order: 1 }),
      record("task", "Checkout", { id: "t1", parentId: "J1", order: 1 }),
    ];
    expect(stagesOf(records).map((r) => r.name)).toEqual(["Build", "Deploy"]);
    expect(jobsOf(records, "s1").map((r) => r.name)).toEqual(["Compile", "Test"]);
    expect(tasksOf(records, "j1").map((r) => r.name)).toEqual(["Checkout"]);
  });

  it("says a stage waits at its approval, runs, failed, or did not get there", () => {
    const records = waitingAtProd();
    const [build, , , prod] = stagesOf(records);
    expect(recordState(build!, records)).toBe("healthy");
    expect(recordState(prod!, records)).toBe("waits");
    const of = (over: Partial<AdoTimelineRecord>) => recordState(record("stage", "x", over), []);
    expect(of({ state: "inProgress", result: null })).toBe("deploying");
    expect(of({ result: "failed" })).toBe("failing");
    expect(of({ result: "partiallySucceeded" })).toBe("watch");
    expect(of({ result: "canceled" })).toBe("notYet");
    expect(of({ result: "none" })).toBe("notYet");
    expect(of({ state: "pending", result: null })).toBe("notYet");
  });

  it("says how long something took", () => {
    const now = Date.parse("2026-12-26T11:00:00Z");
    expect(took("2026-12-26T10:59:18Z", "2026-12-26T11:00:00Z", now)).toBe("42 s");
    expect(took("2026-12-26T10:57:00Z", null, now)).toBe("3 min");
    expect(took(null, null, now)).toBeNull();
  });
});

describe("where a change runs", () => {
  it("goes by the stage of each environment, with its time and run", () => {
    const d = deliveryOf(input());
    expect(states(d)).toEqual([
      ["dev", "healthy"],
      ["nonprod", "healthy"],
      ["prod", "waits"],
    ]);
    expect(d.envs.map((e) => e.at)).toEqual(["2026-12-26T10:36:00Z", "2026-12-26T10:41:00Z", "2026-12-26T10:42:00Z"]);
    expect(d.envs.map((e) => e.run?.id)).toEqual([51938, 51938, 51938]);
    expect(d.envs.map((e) => e.label)).toEqual(["Dev", "Nonprod", "Prod"]);
  });

  it("names the approvals that hold a stage, by their checkpoint or by the stage's name", () => {
    const byCheckpoint = approval();
    const byName = approval({ id: "other", runId: 51938, stageName: "deploy_PROD" });
    const elsewhere = approval({ id: "x", runId: 1, stageName: "Deploy_prod" });
    const d = deliveryOf(input({ approvals: [byCheckpoint, byName, elsewhere] }));
    expect(d.envs[2]!.gates.map((g) => g.id)).toEqual(["approval-1", "other"]);
    expect(d.envs[0]!.gates).toEqual([]);
  });

  it("says what failed, and nothing after it", () => {
    const records = [
      stage("Deploy_dev", 1),
      stage("Deploy_nonprod", 2, { result: "failed", finishedAt: "2026-12-26T09:58:00Z" }),
      record("job", "Apply", { parentId: "stage-Deploy_nonprod", result: "failed", issues: ["403: role assignments"] }),
      stage("Deploy_prod", 3, { state: "pending", result: null, startedAt: null, finishedAt: null }),
    ];
    const d = deliveryOf(input({ timelines: new Map([[51938, records]]) }));
    expect(states(d)).toEqual([
      ["dev", "healthy"],
      ["nonprod", "failing"],
      ["prod", "notYet"],
    ]);
    expect(d.envs[1]!.issues).toEqual(["403: role assignments"]);
    expect(d.envs[2]!.at).toBeNull();
  });

  it("goes by the newest run of each pipeline, and by the worst of the pipelines", () => {
    const api = (id: number, queuedAt: string, result: AdoTimelineRecord["result"]) => ({
      run: run(id, { queuedAt }),
      records: [stage("Deploy_dev", 1, { result })],
    });
    const older = api(1, "2026-12-26T10:00:00Z", "failed");
    const newer = api(2, "2026-12-26T11:00:00Z", "succeeded");
    const bff = {
      run: run(3, { definitionId: 2, definitionName: "build-deploy-code-bff" }),
      records: [stage("Deploy_dev", 1, { state: "inProgress", result: null, finishedAt: null })],
    };
    const of = (...all: { run: AdoRun; records: AdoTimelineRecord[] }[]) =>
      deliveryOf(input({ runs: all.map((a) => a.run), timelines: new Map(all.map((a) => [a.run.id, a.records])) }));
    expect(of(older, newer).envs[0]!.state).toBe("healthy");
    expect(of(older, newer).runs.map((r) => r.run.id)).toEqual([2, 1]);
    expect(of(newer, bff).envs[0]).toMatchObject({ state: "deploying", run: { id: 3 } });
  });

  it("is not there yet where a run's timeline could not be read, unless an approval holds it", () => {
    const d = deliveryOf(input({ timelines: new Map() }));
    expect(d.runs[0]!.unread).toBe(true);
    expect(states(d).map(([, s]) => s)).toEqual(["notYet", "notYet", "notYet"]);
  });
});

describe("the Azure chip", () => {
  it("shows the furthest environment the change reached, and how it stands there", () => {
    const chip = chipOf(deliveryOf(input()));
    expect(chip).toMatchObject({ env: "prod", state: "waits", before: false });
    expect(chipText(chip!)).toMatch(/^Waits for approval to deploy to prod, asked at /);
  });

  it("is none while no run on main comes from the change", () => {
    expect(chipOf(deliveryOf(input({ runs: [], timelines: new Map() })))).toBeNull();
  });

  it("says when the run failed or runs before the first environment", () => {
    const build = [stage("Build", 1, { result: "failed" }), stage("Deploy_dev", 2, { state: "pending", result: null })];
    const failed = chipOf(
      deliveryOf(input({ runs: [run(51938, { result: "failed" })], timelines: new Map([[51938, build]]) })),
    );
    expect(failed).toMatchObject({ env: "dev", state: "failing", before: true });
    expect(chipText(failed!)).toBe("build-deploy-code-api #51938 failed before it reached dev");
    const running = chipOf(
      deliveryOf(input({ runs: [run(51938, { status: "inProgress", result: null })], timelines: new Map() })),
    );
    expect(running).toMatchObject({ env: "dev", state: "deploying", before: true });
  });

  it("says a healthy or failing environment with its time", () => {
    const records = [stage("Deploy_dev", 1, { result: "failed", finishedAt: "2026-12-26T10:41:00Z" })];
    const chip = chipOf(deliveryOf(input({ timelines: new Map([[51938, records]]) })));
    expect(chip).toMatchObject({ env: "dev", state: "failing", at: "2026-12-26T10:41:00Z" });
    expect(chipText({ ...chip!, at: null })).toBe("Failing in dev");
    expect(chipText({ ...chip!, state: "healthy", at: null })).toBe("Healthy in dev");
  });
});

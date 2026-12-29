import { beforeEach, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, Limits } from "@/platform/ipc";
import { provideNotificationService, type NotificationService } from "@/workbench/contributions";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { changeLimitsAndTell } from "./changeLimits";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const notify = vi.fn<NotificationService["notify"]>();
let host: FactorySnapshot;

const counted = (n: number) => host.team.map((r) => (r.role === "builder" ? { ...r, count: n } : r));
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const limitsNow = () => host.limits;
/** Somebody else changes it: another window, or the Lead. */
const elsewhere = (limits: Partial<Limits>) => (host = { ...host, limits: { ...host.limits, ...limits } });

beforeEach(() => {
  const base = tableForTwo();
  host = {
    ...base,
    limits: { ...base.limits, cpuCores: 6, memoryGb: 12, diskGb: 40, builders: 3 },
    team: base.team.map((r) => (r.role === "builder" ? { ...r, count: 3 } : r)),
  };
  notify.mockReset();
  provideNotificationService({ notify } as never);
  client.snapshot.mockReset().mockImplementation(async () => host);
  client.act.mockReset().mockImplementation(async (action: FactoryAction) => {
    if (action.type === "setLimits") host = { ...host, limits: action.limits };
    if (action.type === "setTeam") host = { ...host, team: action.team };
    return { revision: 1, task: null, message: null, made: null, next: null, repeated: false };
  });
  useFactory.setState({ factory: host, details: new Map() });
});

async function save(change: Partial<Limits>) {
  await changeLimitsAndTell(host, { ...host.limits, ...change });
  client.act.mockClear();
  return () => notify.mock.calls[0]![0].actions![0]!.run();
}

it("puts back what it changed, and leaves what somebody changed since", async () => {
  const undo = await save({ memoryGb: 8 });
  elsewhere({ diskGb: 99 });
  undo();
  await vi.waitFor(() => expect(limitsNow().memoryGb).toBe(12));
  expect(limitsNow()).toMatchObject({ memoryGb: 12, diskGb: 99, cpuCores: 6 });
  expect(notify).toHaveBeenCalledTimes(1);
});

it("does not take back a value that was changed again, and names it", async () => {
  const undo = await save({ memoryGb: 8, cpuCores: 4 });
  elsewhere({ memoryGb: 10 });
  undo();
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
  expect(limitsNow()).toMatchObject({ memoryGb: 10, cpuCores: 6 });
  expect(notify.mock.calls[1]![0].title).toBe("Not put back, because it was changed again: Memory");
});

it("takes back the limit of a quick task where none was written before", async () => {
  const undo = await save({ quickTokens: 200_000 });
  undo();
  await vi.waitFor(() => expect(acted()).toHaveLength(1));
  expect(limitsNow().quickTokens).toBeUndefined();
  expect(notify).toHaveBeenCalledTimes(1);
});

it("changes nothing when all of it was changed again", async () => {
  const undo = await save({ memoryGb: 8 });
  elsewhere({ memoryGb: null });
  undo();
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
  expect(acted()).toEqual([]);
});

it("names the Builders when their number was changed in the team since", async () => {
  const undo = await save({ builders: 5 });
  expect(host.team).toEqual(counted(5));
  host = { ...host, team: counted(4) };
  undo();
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
  expect(host.team).toEqual(counted(4));
  expect(notify.mock.calls[1]![0].title).toBe("Not put back, because it was changed again: Builders");
});

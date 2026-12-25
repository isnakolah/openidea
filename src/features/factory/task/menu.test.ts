import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactorySnapshot, Proof, TaskDetail } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { task47 } from "../sample/task-others";
import { tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { taskMenu, ticketMenu } from "./menu";
import { proofOf } from "./places";

const world = vi.hoisted(() => ({
  run: vi.fn(async () => true),
  url: vi.fn(),
  copy: vi.fn(),
}));
vi.mock("@/platform/actions", async (load) => ({ ...(await load<object>()), executeAction: world.run }));
vi.mock("@/platform/openUrl", () => ({ openExternalUrl: world.url }));
vi.mock("@/platform/clipboard", () => ({ writeClipboardText: world.copy }));

const factory = tableForTwo();
const items = (detail: TaskDetail, jira: string | null = null, of: FactorySnapshot = factory) =>
  taskMenu(detail, of, jira).filter((i): i is Exclude<MenuItem, { kind: "separator" }> => !("kind" in i));
const named = (label: string, ...given: Parameters<typeof items>) =>
  items(...given).find((i) => "label" in i && i.label === label) as { run: () => void } | undefined;

beforeEach(() => vi.clearAllMocks());

describe("the menu of a task", () => {
  it("leads to Jira by the key and the address the page knows, also when only the card has them", () => {
    const base = task47();
    const url = "https://jira.example.test/browse/CRT-741";
    const external = { provider: "Jira", label: "CRT-741", url, state: null, pending: null };
    const detail = { ...base, ticket: null, card: { ...base.card, ticket: null, external } };
    named("Open CRT-741 in Jira", detail, url)!.run();
    expect(world.url).toHaveBeenCalledWith(url);
    // Without an address there is nowhere to go.
    expect(named("Open CRT-741 in Jira", detail, null)).toBeUndefined();
  });

  it("shows what changed once there is a try or it is merged", () => {
    const base = task42("10:55");
    const none = { ...base, landing: null, card: { ...base.card, candidate: null } };
    expect(named("See What Changed", none)).toBeUndefined();
    named("See What Changed", { ...none, card: { ...none.card, candidate: "B" } })!.run();
    expect(world.run).toHaveBeenCalledWith("factory.task.changes", { task: 42 });
    const landing = { candidate: "B", branch: "main", version: 12 } as unknown as TaskDetail["landing"];
    expect(named("See What Changed", { ...none, landing })).toBeDefined();
  });

  it("follows it while somebody works on it", () => {
    const base = task42("10:24");
    const member = { ...factory.members[0]!, role: "builder" as const, task: 42, state: "working" as const };
    const detail = { ...base, card: { ...base.card, state: "building" as const, people: [] } };
    named("Follow", detail, null, tableForTwo({ members: [member] }))!.run();
    expect(world.run).toHaveBeenCalledWith("factory.follow.open", { task: 42 });
    expect(named("Follow", detail, null, tableForTwo({ members: [] }))).toBeUndefined();
    const done = { ...detail, card: { ...detail.card, state: "done" as const } };
    expect(named("Follow", done, null, tableForTwo({ members: [member] }))).toBeUndefined();
  });

  it("has no size for a task that is worked on in sub-tasks", () => {
    const base = task42("10:24");
    const card = { ...base.card, state: "planned" as const };
    expect(named("Size", { ...base, card })).toBeDefined();
    const parts = { total: 2, done: 0, building: 0 };
    expect(named("Size", { ...base, card: { ...card, ...{ parts } } })).toBeUndefined();
    expect(named("Priority", { ...base, card: { ...card, ...{ parts } } })).toBeDefined();
  });

  it("plays a recording that can still be played", () => {
    const base = task42("10:55");
    const card = { ...base.card, candidate: "B" };
    const recording = proofOf(base, "B").find((p) => p.kind === "recording")!;
    const [check] = base.checks;
    const having = (...proof: Proof[]) => ({
      ...base,
      card,
      messages: [],
      checks: [{ ...check!, candidate: "B", proof }],
    });
    named("Play the Recording", having(recording))!.run();
    expect(world.run).toHaveBeenCalledWith("factory.task.proof", { proof: recording });
    expect(named("Play the Recording", having({ ...recording, available: false }))).toBeUndefined();
    expect(named("Play the Recording", having())).toBeUndefined();
  });
});

it("copies a ticket's name without saying its key twice", () => {
  const page = { kind: "ticket", key: "CRT-820", card: null, dossier: null } as const;
  const menu = ticketMenu(page, { title: "[CRT-820] Guests can cancel an order", url: null, fixed: false });
  (menu.find((i) => "label" in i && i.label === "Copy Name") as { run: () => void }).run();
  expect(world.copy).toHaveBeenCalledWith("CRT-820 Guests can cancel an order");
});

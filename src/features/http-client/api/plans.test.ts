import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { buildPlan, dropPlan, planFlows, plansTurnEnded, tick, usePlans } from "./plans";
import { useProposals } from "./proposals";

const FLOWS = [
  { title: "Complete a todo", about: "create, complete, read back" },
  { title: "Edit and delete" },
  { title: "Search and sort", about: "" },
];
const sent: { text: string; task?: string }[] = [];
let off: () => void;
const only = () => usePlans.getState().list[0]!;

beforeEach(() => {
  usePlans.setState({ list: [] });
  useProposals.setState({ list: [], building: [] });
  sent.length = 0;
  off = registerAction({ id: "agents.enqueue", title: "x", run: ({ arg }) => void sent.push(arg as never) });
});
afterEach(() => {
  off();
  vi.useRealTimers();
});

describe("a plan of flows", () => {
  it("builds only what stays ticked", async () => {
    useProposals.setState({ building: ["Todos"] });
    const told = planFlows(FLOWS, "chat-1");
    expect(useProposals.getState().building).toEqual([]);
    tick(only().id, "Edit and delete", false);
    await buildPlan(only().id);
    expect(await told).toBe(
      'Build these 2, one propose_flow each, under these titles: "Complete a todo", "Search and sort".' +
        ` The user doesn't want "Edit and delete": don't build it.`,
    );
    expect(useProposals.getState().building).toEqual(["Complete a todo", "Search and sort"]);
    expect(usePlans.getState().list).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("takes an unticked one back", () => {
    void planFlows(FLOWS, "chat-1");
    tick(only().id, "Edit and delete", false);
    tick(only().id, "Edit and delete", true);
    expect(only().without).toEqual([]);
  });

  it("builds none when it is discarded", async () => {
    const told = planFlows(FLOWS, "chat-1");
    dropPlan(only().id);
    expect(await told).toContain("wants none of these");
    expect(useProposals.getState().building).toEqual([]);
  });

  it("isn't asked about one flow, and reads a title once", async () => {
    expect(await planFlows([{ title: "Complete a todo" }, { title: " Complete a todo " }], "c")).toContain(
      "One flow needs no plan",
    );
    expect(await planFlows([{ about: "no title" }], "c")).toContain("names no flow");
    expect(await planFlows("nonsense", "c")).toContain("names no flow");
    expect(usePlans.getState().list).toEqual([]);
  });

  it("gives way to a newer one of the same chat, not of another", async () => {
    const first = planFlows(FLOWS, "chat-1");
    void planFlows(FLOWS, "chat-2");
    void planFlows(FLOWS.slice(0, 2), "chat-1");
    expect(await first).toContain("newer plan");
    expect(usePlans.getState().list.map((p) => [p.agent, p.flows.length])).toEqual([
      ["chat-2", 3],
      ["chat-1", 2],
    ]);
  });

  it("is answered by message once the turn is over", async () => {
    const told = planFlows(FLOWS, "chat-1");
    plansTurnEnded("chat-2");
    plansTurnEnded("chat-1");
    expect(await told).toBe("");
    tick(only().id, "Search and sort", false);
    await buildPlan(only().id);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ task: "chat-1", text: expect.stringContaining('"Edit and delete"') });
  });

  it("doesn't keep the agent waiting for ever", async () => {
    vi.useFakeTimers();
    const told = planFlows(FLOWS, "chat-1", 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await told).toContain("hasn't chosen yet");
    expect(usePlans.getState().list).toHaveLength(1);
    await buildPlan(only().id);
    expect(sent).toHaveLength(1);
  });
});

it("shows no plan with a name that would be refused later", async () => {
  const flows = [{ title: "GET /notes" }, { title: "Delete a note" }];
  expect(await planFlows(flows, "t")).toContain('"GET /notes": not what a person does');
  expect(usePlans.getState().list).toEqual([]);
});

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";

const ask = vi.hoisted(() => vi.fn());
vi.mock("./messages", async (original) => ({ ...(await original<object>()), ask }));

import { agentsAt, agentsIn, mayDisturbAgents, provideAgentsAtWork } from "./agentsAtWork";

const project = "/dev/orders";
const worktree = "/dev/orders.worktrees/CRT-733";
let stop = () => {};

beforeEach(() => {
  ask.mockReset().mockResolvedValue({ button: "cancel", checked: false });
  useProject.setState({ project: { root: project, name: "orders" } as ProjectInfo });
  stop = provideAgentsAtWork(() => [{ folder: worktree, name: "Builder 1", task: "CRT-733" }]);
});

afterEach(() => {
  stop();
  useProject.setState({ project: null });
});

it("asks with the agent, the task and the folder, and is No unless it is said", async () => {
  expect(await mayDisturbAgents([worktree])).toBe(false);
  const { body, focusCancel, buttons } = ask.mock.calls[0]![0];
  expect(body).toContain("Builder 1 works on CRT-733 in orders.worktrees/CRT-733.");
  expect(focusCancel).toBe(true);
  expect(buttons).toEqual([{ id: "go", label: "Continue Anyway" }]);
});

it("goes on when the person says so", async () => {
  ask.mockResolvedValue({ button: "go", checked: false });
  expect(await mayDisturbAgents([worktree])).toBe(true);
});

it("asks nothing where no agent works, and nothing without a factory", async () => {
  expect(await mayDisturbAgents([project])).toBe(true);
  stop();
  expect(await mayDisturbAgents([worktree])).toBe(true);
  expect(ask).not.toHaveBeenCalled();
});

it("does not take an agent in a worktree inside the project for one in the project", () => {
  stop();
  const inside = `${project}/.worktrees/CRT-741`;
  stop = provideAgentsAtWork(() => [{ folder: inside, name: "Builder 2", task: "CRT-741" }]);
  expect(agentsIn(project)).toEqual([]);
  expect(agentsIn(inside)).toHaveLength(1);
});

it("finds an agent in a folder of the worktree, as a project inside its repository has it", () => {
  stop();
  stop = provideAgentsAtWork(() => [{ folder: `${worktree}/api`, name: "Builder 1", task: "CRT-733" }]);
  expect(agentsIn(worktree)).toHaveLength(1);
});

it("finds an agent by a file in its folder, and by a folder around it", () => {
  expect(agentsAt(`${worktree}/src/hours.ts`)).toHaveLength(1);
  expect(agentsAt("/dev/orders.worktrees")).toHaveLength(1);
  expect(agentsAt(`${project}/src/hours.ts`)).toEqual([]);
  expect(agentsAt("/dev/orders.worktrees/CRT-7330/src/hours.ts")).toEqual([]);
});

it("asks once for many files of one folder", async () => {
  await mayDisturbAgents([worktree], [`${worktree}/a.ts`, `${worktree}/b.ts`]);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0]![0].body.match(/Builder 1/g)).toHaveLength(1);
});

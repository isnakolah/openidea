import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { FactorySnapshot, RepositorySummary, TaskDetail } from "@/platform/ipc";
import { useFactory } from "../../store";
import { useTops } from "./tops";

const repository = (id: string, root: string) => ({ id, name: id, home: id === "home", root }) as RepositorySummary;

const detail = (card: { repository?: string }, path: string) =>
  ({
    card: { id: 7, ...card },
    workspace: { state: "ready", path },
    people: [],
  }) as unknown as TaskDetail;

describe("useTops", () => {
  const before = useFactory.getState();
  afterEach(() => useFactory.setState(before, true));

  it("reads the commits of a task in another repository from that repository", () => {
    const factory = {
      projectId: "p",
      repositories: [repository("home", "/dev/orders"), repository("inventory", "/dev/inventory")],
    } as unknown as FactorySnapshot;
    useFactory.setState({ factory });
    const work = detail({ repository: "inventory" }, "/dev/inventory.worktrees/ORD-632");

    const { result } = renderHook(() => useTops(work, "/dev/orders"));

    expect(result.current).toEqual({
      root: "/dev/inventory",
      checkout: "/dev/inventory.worktrees/ORD-632",
    });
  });

  it("keeps the project's repository for a task at home", () => {
    useFactory.setState({ factory: null });
    const work = detail({}, "/dev/orders.worktrees/ORD-1");

    const { result } = renderHook(() => useTops(work, "/dev/orders"));

    expect(result.current).toEqual({
      root: "/dev/orders",
      checkout: "/dev/orders.worktrees/ORD-1",
    });
  });
});

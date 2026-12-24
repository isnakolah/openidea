import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import * as contributions from "@/workbench/contributions";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { FactoryActivity, FactoryCrumbs } from "./Status";
import { BOARD } from "./tabs";

afterEach(() => {
  cleanup();
  useFactory.setState({ factory: null });
});

const sample = tableForTwo();
const show = (factory: typeof sample) => {
  useFactory.setState({ factory });
  render(<FactoryActivity />);
  return screen.getByRole("button").textContent;
};

it("counts the tasks somebody is on, not the cards of a column", () => {
  const working = sample.members.filter((m) => m.state === "working" && m.role !== "lead" && m.task !== null);
  expect(working.length).toBeGreaterThan(0);
  const tasks = new Set(working.map((m) => m.task)).size;
  expect(show(sample)).toBe(tasks === 1 ? "1 task" : `${tasks} tasks`);
});

it("says the team is idle when nobody works, whatever stands in Building and Testing", () => {
  const idle = sample.members.map((m) => ({ ...m, state: "idle" as const, task: null }));
  const inColumns = sample.cards.filter((c) => c.state === "building" || c.state === "testing").length;
  expect(inColumns).toBeGreaterThan(0);
  expect(show({ ...sample, members: idle })).toBe("Team idle");
});

it("leaves the tickets it only follows out of the tooltip's counts", () => {
  const followed = sample.cards.map((c) =>
    c.state === "building" ? { ...c, mirror: { key: "CRT-1" } as NonNullable<typeof c.mirror> } : c,
  );
  useFactory.setState({ factory: { ...sample, cards: followed } });
  render(<FactoryActivity />);
  expect(screen.getByRole("button").getAttribute("data-tooltip") ?? screen.getByRole("button").title).toContain(
    "0 building",
  );
});

describe("the place in the status bar", () => {
  const project = useProject.getState().project;
  beforeEach(() => {
    vi.spyOn(contributions, "maybeEditorService").mockReturnValue({
      activeInput: () => ({ kind: BOARD, key: BOARD }),
    } as unknown as ReturnType<typeof contributions.maybeEditorService>);
    useProject.setState({ project: { name: "orders", root: "/srv/orders" } as NonNullable<typeof project> });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useProject.setState({ project });
    useRemote.setState({ session: null });
  });
  const crumbs = () => {
    render(<FactoryCrumbs />);
    return [...screen.getByRole("group", { name: "Breadcrumbs" }).children].map((c) => c.textContent);
  };
  const at = (kind: "server" | "thisComputer") => ({ ...sample, host: { ...sample.host, kind, name: "shop-server" } });

  it("is the project before the start too", () => {
    expect(crumbs()).toEqual(["orders"]);
  });

  it("has the remote machine first, as the connection calls it before the start", () => {
    useRemote.setState({ session: { host: "shop-server" } as never });
    expect(crumbs()).toEqual(["shop-server", "orders"]);
  });

  it("has the factory's machine first when that is a server, and no name for this computer", () => {
    useFactory.setState({ factory: at("server") });
    expect(crumbs()).toEqual(["shop-server", "orders"]);
    cleanup();
    useFactory.setState({ factory: at("thisComputer") });
    expect(crumbs()).toEqual(["orders"]);
  });
});

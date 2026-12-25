import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import * as contributions from "@/workbench/contributions";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { needYou } from "./model";
import { FactoryActivity, FactoryAttention, FactoryCrumbs } from "./Status";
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

const tip = () => screen.getByRole("button").getAttribute("data-tooltip")!;
const sum = (line: string) => (line.match(/\d+/g) ?? []).reduce((all, n) => all + Number(n), 0);

it("has a tooltip whose parts add up to the number it says", () => {
  // Three stand in Building, one of them with nobody on it; one that is worked on waits in Review for an answer.
  const [a, b, c, d, ...rest] = sample.cards;
  const at = (card: typeof a, state: "building" | "review" | "needsYou") => ({
    ...card!,
    state,
    waitsIn: state === "needsYou" ? ("review" as const) : null,
    mirror: null,
    own: null,
  });
  const cards = [at(a, "building"), at(b, "building"), at(c, "building"), at(d, "needsYou"), ...rest];
  const worker = sample.members.find((m) => m.role === "builder")!;
  const members = [a, b, d].map((on, i) => ({
    ...worker,
    name: `builder-${i}`,
    state: "working" as const,
    task: on!.id,
  }));
  expect(show({ ...sample, cards, members, decisions: [] })).toBe("3 tasks");
  const [now, waits] = tip().split("\n");
  expect(now).toBe("At work now: 2 building · 1 in review");
  expect(sum(now!)).toBe(3);
  expect(needYou({ cards, decisions: [] }).count).toBe(2);
  expect(waits).toBe("2 need you");
});

it("counts no ticket it only follows", () => {
  const followed = sample.cards.map((c) => ({ ...c, mirror: { key: "CRT-1" } as NonNullable<typeof c.mirror> }));
  show({ ...sample, cards: followed, decisions: [] });
  expect(tip()).toBe("Nobody is on a task now");
});

describe("what the person should look at", () => {
  const mark = (factory: typeof sample) => {
    useFactory.setState({ factory });
    render(<FactoryAttention />);
    return screen.getByRole("button");
  };

  it("has the mark every question has, not a warning", () => {
    expect(sample.decisions.some((d) => d.state === "waiting")).toBe(true);
    const members = sample.members.map((m) => (m.role === "lead" ? { ...m, state: "idle" as const } : m));
    const button = mark({ ...sample, members });
    expect(button).toHaveTextContent(/^\d+ needs? you$/);
    expect(button).toHaveTextContent(String(needYou(sample).count));
    expect(button.querySelector("[data-status=needsYou]")).not.toBeNull();
    expect(button.querySelectorAll("svg")).toHaveLength(1);
  });

  it("counts a result to look at as the board does, and shows it in the Lead's window", () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    const [one, ...rest] = sample.cards.map((c) => ({ ...c, state: c.state === "needsYou" ? "review" : c.state }));
    const cards = [{ ...one!, state: "needsYou", mirror: null, own: null }, ...rest] as typeof sample.cards;
    const members = sample.members.map((m) => (m.role === "lead" ? { ...m, state: "idle" as const } : m));
    const button = mark({ ...sample, cards, members, decisions: [] });
    expect(button).toHaveTextContent(/^1 needs you$/);
    fireEvent.click(button);
    expect(run).toHaveBeenCalledWith("factory.lead.open");
    run.mockRestore();
  });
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

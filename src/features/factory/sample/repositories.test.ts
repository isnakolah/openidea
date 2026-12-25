import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type RepositorySummary,
  type TermsChange,
  type WithRepositories,
} from "../shared/repositoryTypes";
import { sampleClient } from "./client";
import { reposOrders } from "./repos";
import { lookedAt, preparation, repository } from "./repositories";
import { currentScene, setScene } from "./scene";

beforeEach(() => setScene({ factory: reposOrders() }));
afterEach(() => setScene(null));

const all = () => (currentScene()!.factory as WithRepositories).repositories!;
const of = (id: string): RepositorySummary => all().find((r) => r.id === id)!;

describe("new terms for several repositories", () => {
  const builders = (
    id: string,
    count: number,
    revision = of(id).revision,
  ): TermsChange => ({
    repository: id,
    terms: { ...of(id).terms, builders: count },
    revision,
  });
  const save = (first: TermsChange, ...also: TermsChange[]) =>
    sampleClient.act({ type: "editTerms", ...first, also });

  it("changes all of them at once, and no other", async () => {
    const before = all();
    await save(builders("payments", 2), builders("kitchen-screen", 3));
    expect(
      [of("payments"), of("kitchen-screen")].map((r) => [
        r.terms.builders,
        r.revision,
      ]),
    ).toEqual([
      [2, 2],
      [3, 2],
    ]);
    expect(of("notify")).toBe(before.find((r) => r.id === "notify"));
  });

  it("changes none when one of them was changed since it was read", async () => {
    const before = all();
    await expect(
      save(builders("payments", 2), builders("kitchen-screen", 3, 0)),
    ).rejects.toThrow(/has changed/);
    expect(all()).toEqual(before);
  });

  it("takes one without others", async () => {
    await sampleClient.act({ type: "editTerms", ...builders("payments", 2) });
    expect(of("payments").terms.builders).toBe(2);
  });
});

describe("a repository that is made ready", () => {
  const EMAIL = 47;
  const seen = (id: string) => {
    const { work, step, tried } = of(id);
    return [
      work,
      step && ("command" in step ? step.command : step.type),
      tried.map((t) => t.state),
    ];
  };
  const approve = () => {
    const { terms, revision } = of("notify");
    return sampleClient.act({
      type: "approveWork",
      repository: "notify",
      terms,
      revision,
    });
  };

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is fetched, tries each command, and lets what waited go on", async () => {
    const { revision } = of("notify");
    expect((await approve()).task).toBe(EMAIL);
    const card = () =>
      currentScene()!.factory!.cards.find((c) => c.id === EMAIL)!;
    expect(card().hold?.text).toBe("notify is being prepared.");
    const steps = [seen("notify")];
    for (let n = 0; n < 4; n++) {
      await vi.advanceTimersByTimeAsync(600);
      steps.push(seen("notify"));
    }
    expect(steps).toEqual([
      ["preparing", null, []],
      ["preparing", "fetching", []],
      ["preparing", "dotnet build", ["trying", "notTried"]],
      ["preparing", "dotnet test", ["passed", "trying"]],
      ["works", null, ["passed", "passed"]],
    ]);
    expect(card().hold).toBeNull();
    // The approval and the end change it, the steps do not.
    expect(of("notify").revision).toBe(revision + 2);
  });

  it("goes no further once it is stopped", async () => {
    await approve();
    await vi.advanceTimersByTimeAsync(600);
    await sampleClient.act({ type: "stopWork", repository: "notify" });
    await vi.advanceTimersByTimeAsync(6000);
    expect(seen("notify")).toEqual(["stopped", null, []]);
    const card = currentScene()!.factory!.cards.find((c) => c.id === EMAIL)!;
    expect(card.hold?.text).toBe("Work in notify is stopped.");
  });

  it("is cloned first where there is no folder, and keeps what passed before", () => {
    const was = { ...repository("x").terms, tests: null };
    const passed = {
      command: was.build,
      from: null,
      state: "passed" as const,
      ms: 41_000,
      passed: null,
      total: null,
    };
    const tried = [{ ...passed, failing: [], missing: null, note: null }];
    const steps = preparation(
      repository("x", { root: null, worktrees: null, terms: was, tried }),
    );
    expect(steps.map((s) => s.step?.type ?? null)).toEqual([
      "cloning",
      "fetching",
      "trying",
      null,
    ]);
    expect(steps[1]).toMatchObject({
      root: "/dev/x",
      worktrees: "/dev/x.worktrees",
      cloned: true,
    });
    expect(steps.at(-1)!.tried).toEqual(tried);
  });
});

it("knows of each repository whether work can land there", async () => {
  expect(all().map((r) => [r.id, r.landing.type])).toEqual([
    ["home", "pullRequest"],
    ["payments", "pullRequest"],
    ["shared-contracts", "pullRequest"],
    ["kitchen-screen", "pullRequest"],
    ["notify", "pullRequest"],
    ["loyalty", "unknown"],
    ["menu", "unknown"],
  ]);
  const source = {
    type: "address",
    url: "https://git.example.test/stock.git",
  } as const;
  expect(lookedAt(currentScene()!.factory, source).landing).toMatch(
    /^Finished work can't land there/,
  );
  await sampleClient.act({ type: "addRepository", source, name: null });
  expect(of("stock").landing.type).toBe("nowhere");
  const { terms, revision } = of("stock");
  const approve = {
    type: "approveWork",
    repository: "stock",
    terms,
    revision,
  } as const;
  await expect(sampleClient.act(approve)).rejects.toThrow(/can't land/);
});

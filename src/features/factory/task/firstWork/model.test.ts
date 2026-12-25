import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { Decision, TaskCard, TaskDetail, TriedCommand } from "@/platform/ipc";
import { reposTaskScenes } from "../../sample/scenes/reposTask";
import { decision } from "../../sample/table";
import { detailOf } from "../../sample/task-parts";
import { isUnplaced } from "../../shared/repository";
import type { RepositorySummary } from "../../shared/repositoryTypes";
import {
  asksFor,
  canMove,
  commandNote,
  copyOf,
  firstWorkOf,
  noLanding,
  preparingLines,
  reviewWords,
  teamWords,
  termsWith,
  withinWords,
} from "./model";

afterEach(() => setLocale("en"));

const { factory: known, tasks } = reposTaskScenes.ReposNew!();
const factory = known!;
const detail = tasks![58]!;
const payments = factory.repositories!.find((r) => r.id === "payments")!;
const withPayments = (over: Partial<RepositorySummary>) => ({
  ...factory,
  repositories: factory.repositories!.map((r) => (r === payments ? { ...r, ...over } : r)),
});
const on = (over: Partial<TaskCard>, also: Partial<TaskDetail> = {}): TaskDetail => ({
  ...detail,
  ...also,
  card: { ...detail.card, ...over },
});

describe("whether the page asks", () => {
  it("does while the repository waits for its answer, and in no other state of it", () => {
    expect(firstWorkOf(detail, factory)).toMatchObject({ repository: { id: "payments" }, task: 58, waiting: [58] });
    for (const work of ["readOnly", "preparing", "works", "stopped"] as const)
      expect(firstWorkOf(detail, withPayments({ work }))).toBeNull();
  });

  it("does not in home, for finished work, or for what was set aside", () => {
    expect(firstWorkOf(on({ repository: null }), factory)).toBeNull();
    expect(firstWorkOf(on({ state: "done" }), factory)).toBeNull();
    const hold = { reason: "setAside" as const, text: "Set aside.", sinceMs: 0 };
    expect(firstWorkOf(on({ hold }), factory)).toBeNull();
    expect(firstWorkOf(detail, null)).toBeNull();
  });

  it("names every task that waits for the one question", () => {
    const decisions = factory.decisions.map((d) => (d.kind === "firstWork" ? { ...d, blocks: [58, 64] } : d));
    expect(firstWorkOf(on({ id: 64 }), { ...factory, decisions })?.waiting).toEqual([64, 58]);
  });

  it("takes only its own question", () => {
    const asked = (over: Partial<Decision>) => decision("q", "?", 0, { kind: "firstWork", task: 58, ...over });
    expect(asksFor(asked({}), 58)).toBe(true);
    expect(asksFor(asked({ blocks: [64] }), 64)).toBe(true);
    expect(asksFor(asked({}), 64)).toBe(false);
    expect(asksFor(asked({ kind: "choice" }), 58)).toBe(false);
  });
});

describe("choosing the repository", () => {
  it("is for work nobody began", () => {
    expect(canMove(detail)).toBe(true);
    expect(canMove(on({ state: "building", people: ["Builder-1"] }))).toBe(false);
    expect(canMove(on({}, { workspace: { ...detail.workspace, branch: "fix/CRT-840" } }))).toBe(false);
    expect(canMove(detailOf(on({ state: "done" }).card))).toBe(false);
  });

  it("is still to be done only for a task the person took out of one", () => {
    const hold = (text: string) => ({ reason: "repository" as const, text, sinceMs: 0 });
    expect(isUnplaced(on({ repository: null, hold: hold("Choose the repository of CRT-840.") }).card)).toBe(true);
    expect(isUnplaced(on({ hold: hold("payments is being prepared.") }).card)).toBe(false);
    expect(isUnplaced(on({ repository: null, hold: null }).card)).toBe(false);
  });
});

describe("what is said of a command", () => {
  const ran = (over: Partial<TriedCommand>): TriedCommand[] => [
    {
      command: "make",
      from: null,
      state: "passed",
      ms: 41_000,
      passed: null,
      total: null,
      failing: [],
      missing: null,
      note: null,
      ...over,
    },
  ];

  it("tells how it went as it was tried", () => {
    expect(commandNote("build", "make", ran({}))).toEqual({ mark: "ok", text: "Tried in a copy: 41 s" });
    expect(commandNote("tests", " make ", ran({ passed: 212, total: 212 })).text).toBe("Tried in a copy: 212 pass");
    expect(commandNote("build", "make", ran({ ms: null })).text).toBe("Tried in a copy: it works");
  });

  it("promises to try what was changed, or never ran", () => {
    const later = { mark: "none", text: "Tried when you approve" };
    expect(commandNote("build", "make all", ran({}))).toEqual(later);
    expect(commandNote("build", "make", [])).toEqual(later);
    expect(commandNote("build", "make", ran({ state: "notTried" }))).toEqual(later);
    expect(commandNote("build", "  ", ran({}))).toEqual({ mark: "none", text: "None, so it is not run" });
  });

  it("is honest about what failed or could not run", () => {
    expect(commandNote("tests", "make", ran({ state: "failed", passed: 210, total: 212 }))).toMatchObject({
      mark: "wrong",
      text: "Tried in a copy: 2 of 212 fail",
    });
    expect(commandNote("build", "make", ran({ state: "failed", note: "2 errors" }))).toEqual({
      mark: "wrong",
      text: "Tried in a copy: fails",
      tip: "2 errors",
    });
    const missing = { name: "dotnet", said: "dotnet: not found", install: null };
    expect(commandNote("build", "make", ran({ state: "canNotRun", missing }))).toEqual({
      mark: "wrong",
      text: "dotnet is missing",
      tip: "dotnet: not found",
    });
  });
});

describe("the other rows", () => {
  it("say which folder it is, beside home when there is none yet", () => {
    const at = (over: Partial<RepositorySummary>, home?: string) => copyOf({ ...payments, ...over }, home);
    expect(at({}, "/dev/orders/")).toEqual({
      path: "/dev/payments",
      note: "Not on this machine. Cloned when you approve",
    });
    expect(at({}, "C:\\dev\\orders").path).toBe("C:\\dev\\payments");
    expect(at({}).path).toBe("payments");
    expect(at({ root: "/work/payments" })).toEqual({
      path: "/work/payments",
      note: "Your folder. The work gets its own beside it",
    });
    expect(at({ root: "/dev/payments", cloned: true }).note).toBe("Cloned by the factory");
  });

  it("count the team and name who reviews", () => {
    expect(teamWords({ builders: 1, testers: 1 })).toBe("1 Builder, 1 Tester");
    expect(teamWords({ builders: 2, testers: 3 })).toBe("2 Builders, 3 Testers");
    expect(withinWords(3)).toBe("within the 3 Builders of this machine");
    expect(withinWords(1)).toBe("within the one Builder of this machine");
    expect(reviewWords([])).toBeNull();
    expect(reviewWords(["Noor Bakr"])).toBe("Noor Bakr reviews, as the repository asks");
    expect(reviewWords(["Noor Bakr", "Sam Okoro"])).toBe("Noor Bakr, Sam Okoro review, as the repository asks");
  });
});

it("approves the terms that were asked about, with the commands as they are written", () => {
  expect(termsWith(payments.terms, " make ", " ")).toEqual({ ...payments.terms, build: "make", tests: null });
});

it("knows of no way to land only where the host found none", () => {
  expect(noLanding({ landing: { type: "nowhere", why: "It is on GitHub" } })).toBe("It is on GitHub");
  expect(noLanding({ landing: { type: "unknown" } })).toBeNull();
  expect(noLanding({ landing: { type: "pullRequest", provider: "azureDevOps" } })).toBeNull();
});

describe("how far the host is with making it ready", () => {
  const { terms } = payments;
  const [built, tested] = payments.tried as [TriedCommand, TriedCommand];
  const waits = on({ hold: { reason: "repository", text: "payments is being prepared.", sinceMs: 0 } }).card;
  const said = (over: Partial<RepositorySummary>) =>
    preparingLines(waits, withPayments({ work: "preparing", tried: [], ...over }))?.map((l) => [l.mark, l.text]);

  it("says each step", () => {
    expect(said({ step: { type: "cloning" } })).toEqual([["waits", "Cloning payments."]]);
    expect(said({ step: { type: "fetching" } })).toEqual([["waits", "Getting payments ready."]]);
    const failed = { ...built, state: "failed" as const, ms: null };
    expect(said({ step: { type: "fetching" }, tried: [failed, tested] })).toEqual([
      ["passed", "`dotnet test`: 212 pass"],
      ["waits", "Getting payments ready."],
    ]);
  });

  it("names the command that is tried, after those that were", () => {
    const step = { type: "trying" as const, command: terms.tests! };
    const trying: TriedCommand = { ...tested, state: "trying", ms: null, passed: null, total: null };
    const now = ["waits", "Trying `dotnet test`."];
    expect(said({ step, tried: [built, trying] })).toEqual([["passed", "`dotnet build payments.sln`: 41 s"], now]);
    expect(said({ step, tried: [{ ...built, state: "failed", ms: null }, trying] })).toEqual([
      ["failed", "`dotnet build payments.sln`: fails"],
      now,
    ]);
    expect(said({ step, tried: [{ ...built, state: "notTried" }, trying] })).toEqual([now]);
  });

  it("leaves it to the hold before the host has begun, and says nothing once it has ended", () => {
    expect(said({ step: null })).toBeUndefined();
    expect(said({ work: "works", step: null })).toBeUndefined();
    const step = { type: "cloning" as const };
    expect(preparingLines({ ...waits, hold: null }, withPayments({ work: "preparing", step }))).toBeNull();
  });
});

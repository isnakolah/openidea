import { expect, it } from "vitest";
import type { FactorySnapshot, Member, TaskStep } from "@/platform/ipc";
import type { BrowserPagesService, WebRunConfig } from "@/workbench/contributions";
import { at } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
import { detailOf, proof } from "../sample/task-parts";
import { copyOf, driverOf, isHeld, lastRecording, lookAt, triedIn, useBrowserView, type Seen } from "./browserModel";

const pages = (session: string | null) =>
  ({ pageOf: (s: string) => (s === session ? "p1" : null), get: () => null }) as unknown as BrowserPagesService;

function withTester(over: Partial<Member>): FactorySnapshot {
  const f = tableForTwo();
  return { ...f, members: f.members.map((m) => (m.name === "Tester-1" ? { ...m, session: "s1", ...over } : m)) };
}

const running = (id: number, url: string | null) =>
  detailOf(card(id, { state: "testing", candidate: "A" }), {
    workspace: { state: "ready", path: `/w/${id}`, branch: null, note: null, running: url },
  });
const dev = (on: boolean): WebRunConfig => ({ id: "npm:dev", name: "dev", url: "http://localhost:3000", running: on });

const seen = (over: Partial<Seen>): Seen => ({
  factory: tableForTwo(),
  details: new Map(),
  web: [],
  pages: null,
  view: useBrowserView.getInitialState(),
  ...over,
});

it("shows what a member drives before anything else that runs", () => {
  const factory = withTester({});
  const details = new Map([
    [42, running(42, null)],
    [45, running(45, "http://localhost:5001")],
  ]);
  const now = lookAt(seen({ factory, details, web: [dev(true)], pages: pages("s1") }));
  expect(now).toMatchObject({ shown: 42, page: "p1", held: false, driver: { name: "Tester-1" } });
  expect(now.running).toEqual([42, 45, "merged"]);
  const chosen = { ...useBrowserView.getInitialState(), project: factory.projectId, chosen: "merged" as const };
  expect(lookAt(seen({ factory, details, web: [dev(true)], pages: pages("s1"), view: chosen }))).toMatchObject({
    shown: "merged",
    url: "http://localhost:3000",
    driver: null,
  });
});

it("offers what could run when nothing does", () => {
  const details = new Map([[42, running(42, null)]]);
  expect(lookAt(seen({ details, web: [dev(false)] }))).toMatchObject({
    shown: null,
    running: [],
    startable: [42, "merged"],
  });
  // Without a configuration that serves pages there is nothing to start.
  expect(lookAt(seen({ details })).startable).toEqual([]);
  // The run of a task's result is no way to run the merged one.
  const own = { ...dev(true), id: "factory:42:npm:dev" };
  expect(lookAt(seen({ details, web: [own, dev(false)] })).running).toEqual([]);
});

it("tells a member that is held from a paused factory", () => {
  const held = withTester({ state: "paused" });
  const tester = held.members.find((m) => m.name === "Tester-1")!;
  expect(isHeld(held, tester)).toBe(true);
  expect(driverOf(held, 42, null)?.name).toBe("Tester-1");
  expect(isHeld({ ...held, paused: true }, tester)).toBe(false);
});

const step = (text: string, from: string, over: Partial<TaskStep> = {}): TaskStep => ({
  text,
  startedMs: at(from),
  endedMs: at(from) + 1000,
  passed: null,
  proof: [],
  ...over,
});

it("lists the last steps and finds the newest recording", () => {
  const film = proof("film", "recording", "Checkout");
  const detail = detailOf(card(42), {
    steps: [
      step("Opened it", "10:00", { proof: [proof("log", "log", "Output"), film] }),
      step("Paid twice", "10:01", { passed: false }),
      step("Tries again", "10:02", { endedMs: null }),
    ],
  });
  const driver = withTester({}).members.find((m) => m.name === "Tester-1")!;
  expect(triedIn(detail, driver).map((t) => [t.state, t.proof?.digest ?? null])).toEqual([
    ["ok", "film"],
    ["failed", null],
    ["now", null],
  ]);
  // Nobody is at it any more, so nothing is happening now.
  expect(triedIn(detail, null).some((t) => t.state === "now")).toBe(false);
  expect(triedIn(undefined, driver).map((t) => t.text)).toEqual([driver.activity]);
  expect(lastRecording([detail])).toEqual({ proof: film, task: 42, atMs: at("10:00") });
  expect(lastRecording([detailOf(card(43))])).toBeNull();
});

it("has one copy of a quick task in front, also beside the main checkout", () => {
  const factory = tableForTwo();
  const quick = { tokens: 1, cap: 2, suite: null, workedMs: 0 };
  const cards = factory.cards.map((c) => (c.id === 46 ? { ...c, quick } : c));
  const copy = (shown: number | "merged" | null, compared: number | null) =>
    copyOf({ ...factory, cards }, { shown }, compared)?.id ?? null;
  expect(copy(46, null)).toBe(46);
  expect(copy("merged", 46)).toBe(46);
  expect(copy("merged", null)).toBeNull();
  expect(copy(42, 46)).toBeNull();
});

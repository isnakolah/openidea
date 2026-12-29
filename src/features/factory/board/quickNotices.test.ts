import { beforeEach, expect, it, vi } from "vitest";
import type { FactorySnapshot, LeadChange, TaskDetail } from "@/platform/ipc";
import { card, decision, landed, leadChange, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import * as store from "../store";
import { announceQuick, sayReady } from "./quickNotices";

const notify = vi.fn();
const expire = vi.fn();
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<object>()),
  notifications: () => ({ notify, expire }),
}));

const quick = { tokens: 64_000, cap: 150_000, suite: null, workedMs: 0 };
const hours = card(56, { title: "Opening hours", state: "testing", quick });
const base = tableForTwo();
const board = (over: Partial<FactorySnapshot> = {}) => ({ ...base, cards: [hours], decisions: [], ...over });
const withChanges = (...changes: LeadChange[]) => board({ cards: [], plan: { ...base.plan, changes } });
const drop = leadChange("d1", 1, "Dropped #56 “Opening hours”", "");
const always = () => true;
const last = () => notify.mock.lastCall![0];

beforeEach(() => {
  vi.restoreAllMocks();
  notify.mockClear();
  expire.mockClear();
});

const landing = (over: object) =>
  vi
    .spyOn(store, "loadTask")
    .mockResolvedValue(
      detailOf(hours, { landing: { suitePassed: null, suiteTotal: null, ...over } as TaskDetail["landing"] }),
    );
const kept = () => board({ cards: [landed(56, 7, null, 1, { title: "Opening hours", quick })] });

it("says once that a kept task landed, what passed, and how to go back", async () => {
  landing({ suitePassed: 312, suiteTotal: 312 });
  const told = new Set<string>();
  const first = (what: string) => !told.has(what) && !!told.add(what);
  announceQuick(kept(), board(), first);
  announceQuick(kept(), board(), first);
  await vi.waitFor(() => expect(notify).toHaveBeenCalled());
  expect(notify).toHaveBeenCalledTimes(1);
  expect(last()).toMatchObject({
    tone: "ok",
    title: "Opening hours landed as Version 7.",
    body: "312 tests pass.",
    actions: [{ label: "Restore Version 6" }],
  });
});

it.each([
  [{ built: true }, "It builds."],
  [{}, undefined],
])("says no more than what ran: %j", async (over, body) => {
  landing(over);
  announceQuick(kept(), board(), always);
  await vi.waitFor(() => expect(notify).toHaveBeenCalled());
  expect(last().body).toBe(body);
});

it("says that a task is dropped, with its Undo, until that does nothing any more", () => {
  announceQuick(withChanges(drop), withChanges(), always);
  expect(last()).toMatchObject({
    title: "Opening hours is dropped.",
    body: "Its branch and folder are gone.",
    actions: [{ label: "Undo", undo: true }],
  });
  announceQuick(withChanges(drop), withChanges(drop), always);
  expect(notify).toHaveBeenCalledTimes(1);
  announceQuick(withChanges({ ...drop, undoable: false }), withChanges(drop), always);
  expect(expire).toHaveBeenCalledWith("factory.dropped.d1");
});

it("offers the Undo again when it was refused", async () => {
  const change = vi.spyOn(store, "act").mockResolvedValue(null);
  announceQuick(withChanges(drop), withChanges(), always);
  last().actions[0].run();
  expect(change).toHaveBeenCalledWith({ type: "undoChange", change: "d1" });
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
});

it("says as news that one is ready, and leaves every other question to the usual notice", () => {
  const asked = decision("result-56-A", "Opening hours is ready. Keep it?", 1, { task: 56 });
  expect(sayReady(board(), asked, "key")).toBe(true);
  expect(last()).toMatchObject({
    level: "info",
    key: "key",
    title: "Opening hours is ready.",
    body: "Nobody has tested it.",
    actions: [{ label: "Keep It?" }],
  });
  expect(sayReady(board(), { ...asked, id: "quick-build-56-1" }, "key")).toBe(false);
  expect(sayReady(board({ cards: [card(56, { state: "needsYou" })] }), asked, "key")).toBe(false);
});

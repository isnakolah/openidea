import { describe, expect, it } from "vitest";
import type { FactorySnapshot, Member, ModelTrouble, WaitingStart } from "@/platform/ipc";
import { busy, member } from "../sample/people";
import { card, decision, tableForTwo } from "../sample/table";
import {
  aheadOf,
  hasSecret,
  isBehind,
  isNotKept,
  isWithheld,
  newSteps,
  standingOf,
  stepInView,
  wasAway,
  type Standing,
} from "./model";
import { running, step } from "./testing";

const task = card(52, { state: "building", people: ["Builder-5"] });
const builder = (over: Partial<Member> = {}) => member("builder", 5, { ...busy(52, "", "14:18"), ...over });
const factory = (over: Partial<FactorySnapshot> = {}) =>
  tableForTwo({ cards: [task], setAside: [], decisions: [], modelTrouble: [], members: [builder()], ...over });
const usage = (queue: WaitingStart[]) => ({ ...tableForTwo().usage, queue });
const start = (over: Partial<WaitingStart> = {}): WaitingStart => ({
  kind: "session",
  task: 52,
  member: "Builder-5",
  what: null,
  reason: "memory",
  text: "Waits for memory",
  sinceMs: 0,
  ...over,
});
const question = decision("q", "Add opensAt?", 0, { task: 52 });
const refused: ModelTrouble = { role: "builder", model: "claude-opus-5-6", instead: null, sinceMs: 0 };
const hold = { reason: "capacity", text: "No room", sinceMs: 0 } as const;

describe("how the work stands", () => {
  const TABLE: [string, Partial<FactorySnapshot>, Standing["is"]][] = [
    ["somebody works", {}, "live"],
    [
      "the factory is paused",
      { paused: true, decisions: [question], members: [builder({ state: "paused" })] },
      "paused",
    ],
    ["it asks", { decisions: [question], modelTrouble: [refused], members: [builder({ state: "waiting" })] }, "asks"],
    ["the question is answered", { decisions: [{ ...question, state: "answered" }] }, "live"],
    ["the question is another task's", { decisions: [{ ...question, task: 49 }] }, "live"],
    [
      "its model is refused",
      { modelTrouble: [refused], members: [builder({ state: "waiting" })], usage: usage([start()]) },
      "failed",
    ],
    ["another model took its place", { modelTrouble: [{ ...refused, instead: "claude-opus-5-5" }] }, "live"],
    ["it does not answer", { members: [builder({ state: "notAnswering" })] }, "failed"],
    ["it waits in line", { usage: usage([start()]), members: [builder({ state: "paused" })] }, "waits"],
    ["only the person's own run waits", { usage: usage([start({ yours: true })]) }, "live"],
    ["it is held back", { cards: [{ ...task, hold }] }, "waits"],
    ["it is set aside", { cards: [], setAside: [task] }, "waits"],
    ["the person stopped it", { members: [builder({ state: "paused" })] }, "held"],
    ["it is done", { cards: [{ ...task, state: "done" }], members: [] }, "done"],
  ];
  it.each(TABLE)("%s", (_, over, is) => {
    const now = factory(over);
    expect(standingOf(now, now.cards[0] ?? now.setAside[0]!, []).is).toBe(is);
  });

  it("knows when nobody works", () => {
    const idle = factory({ members: [member("lead", null), member("builder", 1)] });
    expect(standingOf(idle, null, [step(1)]).is).toBe("nobody");
    expect(standingOf(idle, null, [step(1, running)]).is).toBe("live");
    expect(standingOf({ ...idle, decisions: [question] }, null, []).is).toBe("live");
    expect(standingOf(factory(), null, []).is).toBe("live");
  });

  it("says what is wrong with the model", () => {
    const now = factory({ modelTrouble: [refused], members: [builder({ state: "notAnswering" })] });
    expect(standingOf(now, task, [])).toEqual({ is: "failed", trouble: refused });
  });
});

it("counts the starts ahead that wait for the same", () => {
  const mine = start();
  const queue = [
    start({ task: 49 }),
    start({ task: 48, reason: "disk" }),
    start({ task: 45 }),
    mine,
    start({ task: 1 }),
  ];
  expect(aheadOf({ usage: usage(queue) }, mine)).toBe(2);
  expect(aheadOf({ usage: usage([]) }, mine)).toBe(0);
});

it("is Behind once the work went on from the step that is held", () => {
  const steps = [step(1), step(2), step(3)];
  expect(isBehind({ at: null, steps })).toBe(false);
  expect(isBehind({ at: 3, steps })).toBe(false);
  expect(isBehind({ at: 2, steps })).toBe(true);
  expect(newSteps({ steps, seen: 1 }).map((s) => s.id)).toEqual([2, 3]);
  expect(stepInView({ at: 2, shown: 3, steps })?.id).toBe(2);
  expect(stepInView({ at: null, shown: 3, steps })?.id).toBe(3);
});

it("tells texts that are held back from a secret that was found", () => {
  const held = step(1, { object: null, hidden: true, body: "none", texts: "waiting" });
  expect([isWithheld(held), hasSecret(held)]).toEqual([true, false]);
  // Its texts came, with something hidden in them.
  const come = step(1, { object: "env", hidden: true });
  expect([isWithheld(come), hasSecret(come)]).toEqual([false, true]);
  // A secret file has a name and no content.
  const file = step(1, { object: ".env.test", hidden: true, body: "none" });
  expect([isWithheld(file), hasSecret(file)]).toEqual([false, true]);
  expect(hasSecret(step(1))).toBe(false);
  // They never come: neither held back nor a secret.
  const gone = step(1, { object: null, hidden: true, body: "none", texts: "notKept" });
  expect([isWithheld(gone), isNotKept(gone), hasSecret(gone)]).toEqual([false, true, false]);
  expect([held, come, file].map(isNotKept)).toEqual([false, false, false]);
});

it("tells of the time away after ten minutes and four steps", () => {
  const steps = [1, 2, 3, 4, 5].map((id) => step(id));
  const s = { at: 1, seen: 1, seenMs: 0, steps };
  expect(wasAway(s, 600_000)).toBe(true);
  expect(wasAway(s, 599_999)).toBe(false);
  expect(wasAway({ ...s, seen: 2, at: 2 }, 600_000)).toBe(false);
  expect(wasAway({ ...s, at: null }, 600_000)).toBe(false);
});

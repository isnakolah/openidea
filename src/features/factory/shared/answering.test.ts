import { describe, expect, it } from "vitest";
import type { Delivery, FactorySnapshot, Member, ModelTrouble } from "@/platform/ipc";
import { lead } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { delivery } from "../sample/task-parts";
import { leadAtWork } from "../sample/talk";
import { leadAnswer } from "./answering";
import type { SessionNow } from "@/workbench/contributions";

const factory = (over: Partial<FactorySnapshot> = {}) => tableForTwo({ members: [lead], ...over });
const to = (state: Delivery["state"], over: Partial<Delivery> = {}) => ({
  deliveries: [delivery("Lead", "Lead", state, "15:07", { id: "to-lead", ...over })],
});
const read = (message: ReturnType<typeof to>, session: SessionNow | null = null, over: Partial<FactorySnapshot> = {}) =>
  leadAnswer(message, factory(over), session);

describe("what stands in the place of the Lead's answer", () => {
  it.each(["queued", "pickedUp"] as const)("reads at once while the message is %s", (state) => {
    expect(read(to(state))).toMatchObject({ kind: "busy", text: "The Lead is reading…" });
  });

  it.each(["answered", "passedOn", "forInformation"] as const)("is nothing once it is %s", (state) => {
    expect(read(to(state))).toBeNull();
  });

  it.each([
    [{ kind: "other", tool: "board_read", file: null }, "Reading the plan"],
    [{ kind: "other", tool: "board_note", file: null }, "Writing the answer"],
    [{ kind: "other", tool: "board_new", file: null }, "Working on the board"],
    [{ kind: "read", tool: "", file: "OrderService.cs" }, "Reading OrderService.cs"],
    [{ kind: "think", tool: "", file: null }, "Thinking"],
  ])("names the step %o", (step, text) => {
    expect(read(to("pickedUp"), leadAtWork({ step }))).toMatchObject({ kind: "busy", text });
  });

  it("has the last words it writes", () => {
    const said = "I looked at the board.\n\nCRT-733 is nearly";
    expect(read(to("pickedUp"), leadAtWork({ said }))).toMatchObject({ said: "CRT-733 is nearly" });
  });

  it.each([
    ["New on the board for you: Write the overview of #49.", "Waits for the Lead to finish the overview"],
    ["New on the board for you: The person wants the standup.", "Waits for the Lead to finish the standup"],
    ["The rules: the overview, the standup.", "Waits for the Lead to finish what it is doing"],
  ])("says what it waits behind: %s", (asked, text) => {
    const session = leadAtWork({ asked, waiting: ["[board to-lead]"] });
    expect(read(to("pickedUp"), session)).toMatchObject({ kind: "busy", text });
  });

  it("shows the Lead at work on what failed before and is tried again", () => {
    expect(read(to("notDelivered", { reason: "It broke" }), leadAtWork())).toMatchObject({ kind: "busy" });
  });

  it.each([
    ["The usage limit of Claude is reached", /^The usage limit is reached$/],
    ["You are not logged in", /not signed in/],
    ["The agent did not begin within three minutes", /did not begin/],
    ["Lead ended its turn three times without an answer", /three times without an answer/],
    ["getaddrinfo ENOTFOUND api.example.test", /can't reach its service/],
    ["exit status 137", /session stopped/],
  ])("says what failed: %s", (reason, text) => {
    expect(read(to("notDelivered", { reason }))).toMatchObject({
      kind: "failed",
      isModel: false,
      text: expect.stringMatching(text),
    });
  });

  it("fails when the session did, before the factory's record says so", () => {
    const session = leadAtWork({ state: "failed", asked: null, error: "exit status 1" });
    expect(read(to("pickedUp"), session)).toMatchObject({ kind: "failed", raw: "exit status 1" });
    // An older failure says nothing about a message written since.
    expect(read(to("pickedUp"), { ...session, heardMs: 0 })).toMatchObject({ kind: "busy" });
  });

  it("names the model the Lead may not use, and the one that stands in", () => {
    const trouble: ModelTrouble = { role: "lead", model: "claude-fable-5-2", instead: null, sinceMs: 0 };
    const none = { modelTrouble: [trouble] };
    const failed = { kind: "failed", isModel: true, text: "Fable 5.2 is not available for your account" };
    expect(read(to("queued"), null, none)).toMatchObject(failed);
    expect(read(to("notDelivered", { reason: "Waits for another model" }), null, none)).toMatchObject(failed);
    const instead = { modelTrouble: [{ ...trouble, instead: "claude-opus-5-5" }] };
    const said = "Opus 5.5 answers instead of Fable 5.2";
    expect(read(to("pickedUp"), null, instead)).toMatchObject({ kind: "busy", said });
    expect(read(to("pickedUp"), leadAtWork({ said: "Yes." }), instead)).toMatchObject({ said: "Yes." });
  });

  it("fails out of reach", () => {
    const { host } = factory();
    expect(read(to("queued"), null, { host: { ...host, connected: false } })).toMatchObject({
      kind: "failed",
      text: "The factory can't be reached",
    });
  });

  it("is held while the Lead does not answer, and stopped when the person stopped it", () => {
    const away: Member = { ...lead, state: "notAnswering" };
    expect(read(to("queued"), null, { members: [away] })).toEqual({ kind: "held" });
    expect(read(to("blocked", { reason: "You stopped it." }))).toEqual({ kind: "stopped" });
    expect(read(to("blocked", { reason: "It needs the code." }))).toBeNull();
  });
});

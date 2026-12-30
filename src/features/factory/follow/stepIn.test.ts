import { beforeEach, describe, expect, it, vi } from "vitest";
import { provideNotificationService } from "@/workbench/contributions";
import { member } from "../sample/people";
import { offer, OLDER_ONLY } from "../sample/models";
import { tableForTwo } from "../sample/table";
import { delivery } from "../sample/task-parts";
import { useFactory } from "../store";
import { canHold, goOnWith, hasRun, holdMember, isRead, modelsInstead, openingOf, writeTo } from "./stepIn";
import { step } from "./testing";

const host = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), task: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => host }));
const notify = vi.fn();

const factory = tableForTwo();
beforeEach(() => {
  vi.clearAllMocks();
  host.act.mockResolvedValue({ revision: 2, task: null });
  host.snapshot.mockResolvedValue(factory);
  provideNotificationService({ notify } as never);
  useFactory.setState({ factory });
});

describe("writing", () => {
  it("names who works, so that it goes with their next step", async () => {
    expect(await writeTo(52, member("builder", 5), "  One place, please ")).toBe(true);
    expect(host.act).toHaveBeenCalledWith(
      expect.objectContaining({ type: "post", task: 52, text: "@Builder-5 One place, please" }),
    );
  });

  it("asks in the task for the Committer, which reads nothing itself", async () => {
    await writeTo(52, member("committer", null), "Leave the key out");
    expect(host.act).toHaveBeenCalledWith(
      expect.objectContaining({ type: "askInTask", task: 52, text: "Leave the key out" }),
    );
  });

  it("sends nothing without words, and says when it was not taken", async () => {
    expect(await writeTo(52, member("builder", 5), "  ")).toBe(false);
    expect(host.act).not.toHaveBeenCalled();
    host.act.mockRejectedValue(new Error("no"));
    expect(await writeTo(52, member("builder", 5), "Hello")).toBe(false);
  });

  it("is read once somebody took it", () => {
    const to = (state: "queued" | "pickedUp") => ({ deliveries: [delivery("Builder-5", "Builder-5", state, "15:00")] });
    expect(isRead(to("queued"))).toBe(false);
    expect(isRead(to("pickedUp"))).toBe(true);
    expect(isRead({ deliveries: [] })).toBeNull();
  });
});

describe("stopping", () => {
  it("is for those who have a session of their own on the task", () => {
    expect(["builder", "tester", "reviewer", "committer", "lead"].map((role) => canHold({ role } as never))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it("holds and hands back by name", async () => {
    await holdMember("Builder-5", true);
    expect(host.act).toHaveBeenCalledWith({ type: "holdMember", member: "Builder-5", hold: true });
  });

  it("finds no run to take over for a command in a shell of its own", () => {
    expect(hasRun(step(1, { place: null }))).toBe(false);
  });
});

describe("another model", () => {
  const trouble = { role: "builder", model: "Sonnet 5.6", instead: null, sinceMs: 0 } as const;

  it("is one the account has, never the refused one, each once", () => {
    const models = modelsInstead(factory, trouble, [offer(OLDER_ONLY)]);
    expect(models.length).toBeGreaterThan(0);
    expect(models).not.toContain("Sonnet 5.6");
    expect(new Set(models).size).toBe(models.length);
  });

  it("is for this member, with the reason", async () => {
    await goOnWith("Builder-5", "claude-opus-5-5");
    expect(host.act).toHaveBeenCalledWith(
      expect.objectContaining({ type: "setModel", member: "Builder-5", model: "claude-opus-5-5" }),
    );
  });
});

describe("where the thing in the picture lives", () => {
  const tip = (over: Parameters<typeof step>[1]) => openingOf(step(1, over))?.tip ?? null;

  it("by the kind of the step", () => {
    expect(tip({ kind: "edit", path: "src/A.cs" })).toBe("Open the File");
    expect(tip({ kind: "edit", path: null })).toBeNull();
    expect(tip({ kind: "tests" })).toBe("Open the Checks");
    expect(tip({ kind: "build" })).toBe("Open the Build Window");
    expect(tip({ kind: "page" })).toBe("Open in the Browser");
    expect(tip({ kind: "commits" })).toBe("Open the Changes");
    expect(tip({ kind: "run", place: null })).toBeNull();
    expect(tip({ kind: "talk" })).toBeNull();
  });

  it("of a drawing is the canvas", () => {
    expect(tip({ kind: "other", verb: "edit", object: "the design" })).toBe("Open on the Canvas");
    expect(tip({ kind: "other", verb: "write", object: "order bar" })).toBe("Open on the Canvas");
    expect(tip({ kind: "other", verb: "use", object: "Designs" })).toBeNull();
  });

  it("of a plan is its ticket or its task", () => {
    expect(tip({ kind: "plan", task: null, object: "ORD-820" })).toBe("Open the Ticket");
    expect(tip({ kind: "plan", task: null, object: "#53" })).toBe("Open the Task");
    expect(tip({ kind: "plan", task: null, object: "the board" })).toBeNull();
  });
});

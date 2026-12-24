import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryModels, ModelTrouble, RoleSetup } from "@/platform/ipc";
import { troubleSaid } from "../manage/troubleSaid";
import { offer, OLDER_ONLY } from "../sample/models";
import {
  askModels,
  availableOf,
  isMissing,
  leadNeedsModel,
  newestFirst,
  troubleOf,
  useModels,
  wantModels,
} from "./models";

const client = vi.hoisted(() => ({ models: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const older = [offer(OLDER_ONLY)];
const role = (of: RoleSetup["role"], model: string | null, fallback: string[] = []): RoleSetup => ({
  role: of,
  count: 1,
  provider: "claude",
  model,
  effort: null,
  fallback,
  when: "",
  responsibility: "",
  tools: [],
});

beforeEach(() => {
  client.models.mockReset();
  useModels.setState(useModels.getInitialState(), true);
});

describe("the list", () => {
  it("has the newest first, and the most capable first among equals", () => {
    const ids = ["house-model", "claude-haiku-4-5-20251001", "claude-sonnet-5-6", "claude-opus-5-5", "claude-opus-5-6"];
    expect(newestFirst(ids)).toEqual([
      "claude-opus-5-6",
      "claude-sonnet-5-6",
      "claude-opus-5-5",
      "claude-haiku-4-5-20251001",
      "house-model",
    ]);
  });

  it("knows a model by its id with or without a date, and says nothing while nobody knows", () => {
    const dated = [offer(["claude-haiku-5-5-20260301"])];
    expect(isMissing(dated, "claude", "claude-haiku-5-5")).toBe(false);
    expect(isMissing(older, "claude", "claude-opus-5-6")).toBe(true);
    expect(isMissing(older, "claude", "opus")).toBe(false);
    expect(isMissing(older, "other", "claude-opus-5-6")).toBe(false);
    expect(isMissing(null, "claude", "claude-opus-5-6")).toBe(false);
    expect(availableOf([offer([])], "claude")).toBeNull();
  });
});

describe("asking", () => {
  it("asks once, and again when the person wants it", async () => {
    client.models.mockResolvedValue(older);
    wantModels();
    wantModels();
    await vi.waitFor(() => expect(useModels.getState().offers).toEqual(older));
    wantModels();
    expect(client.models.mock.calls).toEqual([[false]]);
    await askModels(true);
    expect(client.models).toHaveBeenLastCalledWith(true);
  });

  it("asks again once after a start was refused a model", async () => {
    client.models.mockResolvedValue(older);
    await askModels();
    wantModels("lead claude-opus-5-5");
    wantModels("lead claude-opus-5-5");
    wantModels();
    expect(client.models).toHaveBeenCalledTimes(2);
    wantModels("");
    expect(client.models).toHaveBeenCalledTimes(2);
  });

  it("keeps what it knew when the agent can't be asked, and says so", async () => {
    client.models.mockResolvedValueOnce(older).mockRejectedValueOnce(new Error("offline"));
    await askModels();
    await askModels(true);
    expect(useModels.getState()).toEqual({ offers: older, asking: false, failed: true });
  });

  it("takes the last answer when two overtake each other", async () => {
    let first!: (offers: FactoryModels[]) => void;
    client.models.mockReturnValueOnce(new Promise((done) => (first = done))).mockResolvedValueOnce(older);
    const slow = askModels();
    await askModels(true);
    first([offer(["claude-opus-5-6"])]);
    await slow;
    expect(useModels.getState().offers).toEqual(older);
  });
});

describe("the trouble", () => {
  const refused: ModelTrouble = { role: "builder", model: "claude-opus-5-6", instead: null, sinceMs: 1 };

  it("comes from the list before a start fails, and from the host after", () => {
    const team = [role("lead", "claude-opus-5-6", ["claude-sonnet-5-5"]), role("builder", "claude-opus-5-6")];
    expect(troubleOf({ team }, null)).toEqual([]);
    expect(troubleOf({ team }, older)).toEqual([
      { role: "lead", model: "claude-opus-5-6", instead: "claude-sonnet-5-5" },
      { role: "builder", model: "claude-opus-5-6", instead: null },
    ]);
    expect(troubleOf({ team, modelTrouble: [refused] }, null)).toEqual([refused]);
  });

  it("is one sentence for each model", () => {
    const of = (name: RoleSetup["role"], model: string) => ({ role: name, model });
    expect(troubleSaid([])).toBeNull();
    expect(
      troubleSaid([of("lead", "claude-opus-5-6"), of("builder", "claude-opus-5-6"), of("tester", "claude-sonnet-5-6")]),
    ).toBe(
      "Lead, Builder: Opus 5.6 is not available for your account. Tester: Sonnet 5.6 is not available for your account.",
    );
  });

  it("tells a Lead without a model from one that is only silent", () => {
    expect(leadNeedsModel({ modelTrouble: [refused] })).toBe(false);
    expect(leadNeedsModel({ modelTrouble: [{ ...refused, role: "lead" }] })).toBe(true);
    expect(leadNeedsModel({ modelTrouble: [{ ...refused, role: "lead", instead: "claude-opus-5-5" }] })).toBe(false);
  });
});

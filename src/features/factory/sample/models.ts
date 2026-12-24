/** The models of the sample's account. */
import type { FactoryModels, RoleSetup } from "@/platform/ipc";
import { modelName, modelsOf } from "../manage/team";

const EVERY_MODEL = ["claude-fable-5-2", "claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6", "claude-haiku-5-5"];

export const offer = (ids: readonly string[]): FactoryModels => ({
  provider: "claude",
  models: ids.map((id) => ({ id, name: id })),
  failed: ids.length === 0,
});

/** All there are, in the spelling of the team: some samples write names in place of ids. */
export function everyModelOf(team: readonly RoleSetup[]): FactoryModels {
  const named = modelsOf(team.filter((r) => r.provider === "claude"));
  const taken = new Set(named.map(modelName));
  return offer([...named, ...EVERY_MODEL.filter((id) => !taken.has(modelName(id)))]);
}

/** An organization that does not allow the newest generation. */
export const OLDER_ONLY = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

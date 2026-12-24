import { tx } from "@/platform/i18n";
import type { ModelTrouble } from "@/platform/ipc";
import { modelName, ROLES } from "./team";

/** "Lead, Builder: Opus 5.6 is not available for your account." One sentence for each model; `null` without any. */
export function troubleSaid(trouble: readonly Pick<ModelTrouble, "role" | "model">[]): string | null {
  const roles = new Map<string, string[]>();
  for (const { role, model } of trouble) {
    const name = modelName(model);
    roles.set(name, [...(roles.get(name) ?? []), tx(ROLES[role])]);
  }
  const said = [...roles].map(([model, of]) => tx`${of.join(", ")}: ${model} is not available for your account.`);
  return said.length > 0 ? said.join(" ") : null;
}

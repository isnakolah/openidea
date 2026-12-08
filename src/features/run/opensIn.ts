/** The "Opens in" run setting: where a configuration's URL opens once its app answers. */
import type { RunConfig } from "@/platform/ipc";
import type { RunConfigTypeField } from "@/workbench/contributions";

/** Where a configuration's URL opens after launch. Stored as the `opensIn` param, never in launchSettings.json. */
export type OpensIn = "ide" | "system" | "none";
export const OPENS_IN_PARAM = "opensIn";
export const OPENS_IN_CHOICES: readonly OpensIn[] = ["ide", "system", "none"];

/** Configurations saved before the setting existed have no `opensIn`: they open in the IDE browser. */
export function opensIn(config: Pick<RunConfig, "params">): OpensIn {
  const value = config.params?.[OPENS_IN_PARAM];
  return value === "system" || value === "none" ? value : "ide";
}

/** `config` set to open in `where` (the default leaves no param behind). */
export function withOpensIn(config: RunConfig, where: OpensIn): RunConfig {
  const params: Record<string, string> = { ...config.params };
  if (where === "ide") delete params[OPENS_IN_PARAM];
  else params[OPENS_IN_PARAM] = where;
  return { ...config, params };
}

const CHOICE_LABELS: Record<OpensIn, string> = {
  ide: "OpenIDEA browser",
  system: "System browser",
  none: "Don't open",
};

/** Edit Configurations' "Opens in" field. */
export function opensInField(visible?: (params: Readonly<Record<string, string>>) => boolean): RunConfigTypeField {
  return {
    key: OPENS_IN_PARAM,
    label: "After launch, open the URL in",
    control: "select",
    options: OPENS_IN_CHOICES.map((value) => ({
      value,
      label: CHOICE_LABELS[value],
    })),
    value: (params) => opensIn({ params }),
    set: (value, params) => {
      const next: Record<string, string> = { ...params };
      if (value === "ide") delete next[OPENS_IN_PARAM];
      else next[OPENS_IN_PARAM] = value;
      return next;
    },
    hint: "The IDE's own setting: launchSettings.json is never changed",
    visible,
  };
}

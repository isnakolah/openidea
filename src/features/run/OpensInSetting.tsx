import { Select, type SelectOption } from "@/ui";
import type { RunConfig } from "@/platform/ipc";
import { Field } from "./ConfigForm";
import { OPENS_IN_PARAM, opensIn, withOpensIn, type OpensIn } from "./opensIn";
import { appUrlOf } from "./webApp";

const OPTIONS: SelectOption<OpensIn>[] = [
  { value: "ide", label: "OpenIDEA browser" },
  { value: "system", label: "System browser" },
  { value: "none", label: "Don't open" },
];

/**
 * "After launch, open the URL in" for a configuration whose type has no such field of its own
 * (a dev server whose address its output printed): shown once its URL is known.
 */
export function OpensInSetting({
  config,
  hasField,
  onChange,
}: {
  config: RunConfig;
  hasField: boolean;
  onChange: (next: RunConfig) => void;
}) {
  // Tomcat has its own "Open browser after launch".
  if (hasField || config.kind === "tomcat" || config.isTest) return null;
  const url = appUrlOf(config);
  if (!url) return null;
  return (
    <Field label="After launch, open the URL in" hint={url}>
      <Select<OpensIn>
        value={opensIn(config)}
        options={OPTIONS}
        aria-label="After launch, open the URL in"
        onChange={(value) => onChange(withOpensIn(config, value))}
      />
    </Field>
  );
}

export const hasOpensInField = (fields: readonly { key: string }[] | undefined) =>
  !!fields?.some((f) => f.key === OPENS_IN_PARAM);

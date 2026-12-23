/** What the person allowed for good: rules of Health that open a door for a whole role. */
import type { Health, HealthAbout, HealthRule } from "@/platform/ipc";

export interface Standing {
  rule: HealthRule;
  about: Extract<HealthAbout, { type: "asked" }>;
}

export const standingIn = (health: Health | null): Standing[] =>
  (health?.rules ?? []).flatMap((rule) => (rule.about?.type === "asked" ? [{ rule, about: rule.about }] : []));

/**
 * What the time that Health shows cost, by role and model, and the way back from an answer to a look-back's proposal.
 */
import { t, tx } from "@/platform/i18n";
import type { FactoryAction, Health, RoleSpend } from "@/platform/ipc";
import { money } from "../../shared/format";

/** A host from before it was counted leaves it out. */
export const spentOf = (health: Health): readonly RoleSpend[] =>
  health.spent ?? [];

export const silentSessions = (count: number): string =>
  t("factory.spend.unpriced", { count });

/** "$4.50", "$4.50+" where a session said nothing, "Unknown" where all of them did. */
export function costSaid({
  usd,
  unpriced,
}: Pick<RoleSpend, "usd" | "unpriced">): string {
  if (usd === null) return tx("Unknown");
  return unpriced > 0 ? `${money(usd)}+` : money(usd);
}

/** "$61.20", or "At least $61.20, 2 sessions reported no cost". */
export function spentInAll(rows: readonly RoleSpend[]): string {
  const silent = rows.reduce((n, r) => n + r.unpriced, 0);
  const known = rows.filter((r) => r.usd !== null);
  const usd = money(known.reduce((sum, r) => sum + r.usd!, 0));
  if (silent === 0) return usd;
  if (known.length === 0) return silentSessions(silent);
  return [tx`At least ${usd}`, silentSessions(silent)].join(
    t("factory.listComma"),
  );
}

/** Takes the answer to a proposal of a look-back away: it waits again. */
export const reopening = (proposal: string): FactoryAction => ({
  type: "reopenProposal",
  proposal,
});

/** The proposal that `action` has wait again. */
export function reopened(action: FactoryAction): string | null {
  return action.type === "reopenProposal" ? action.proposal : null;
}

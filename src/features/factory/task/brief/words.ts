/** The words of a brief: one for each repository, how the parts land, and what its button does. */
import { t, tx } from "@/platform/i18n";
import type { IconName } from "@/ui";
import { clock, daysAgo, duration, when } from "../../shared/format";
import { changing, openIn, type Chosen } from "./model";
import type { Brief, LandingWay, Verdict } from "./types";

export const VERDICT_WORDS: Readonly<Record<Verdict, string>> = {
  changes: "Changes here",
  affected: "Affected, check it",
  reuse: "Reuse from here",
  notAffected: "Not affected",
  unread: "Could not be read",
  noOwner: "No owner found",
};

/** `noOwner` has the mark of a connection without an owner. */
export const VERDICT_ICONS: Readonly<Record<Exclude<Verdict, "noOwner">, IconName>> = {
  changes: "edit",
  affected: "md-link",
  reuse: "download",
  notAffected: "minus",
  unread: "lock",
};

export const LANDING_WORDS: Readonly<Record<LandingWay, string>> = {
  inOrder: "In order",
  onTheirOwn: "On their own",
  together: "Together",
};

/** What a way to land means, where the order does not say it. */
export function landingNote(way: LandingWay, parts: number): string | null {
  switch (way) {
    case "inOrder":
      return null;
    case "onTheirOwn":
      return tx("Each has its own pull request, merged when it is ready.");
    case "together":
      return parts === 2
        ? tx("Both are approved, then merged one after the other by you.")
        : tx("All are approved, then merged one after the other by you.");
  }
}

export function approveWord(brief: Pick<Brief, "rows">): string {
  const [first, ...others] = changing(brief);
  if (!first) return tx("Approve");
  return others.length > 0
    ? tx`Approve, Make ${others.length + 1} Sub-tasks`
    : tx`Approve, Start in ${first.name}`;
}

/** Beside the button: what keeps it, or what it does. `inJira`: the ticket has a key, so its parts get one too. */
export function approveNote(brief: Brief, chosen: Pick<Chosen, "answers">, inJira: boolean): string {
  const open = openIn(brief, chosen);
  if (open > 0) return open === 1 ? tx("One thing it depends on is open") : tx`${open} things it depends on are open`;
  const parts = changing(brief).length;
  if (parts === 0) return tx("Say where something changes");
  return parts > 1 && inJira ? tx("In Jira, as you. Nothing starts before.") : tx("Nothing starts before.");
}

/** "14:12", or with its day when that is another one. */
const moment = (ms: number) => (daysAgo(ms) === 0 ? clock(ms) : when(ms));

/** "read 7 repositories in 3 min, 14:12". */
export function readWords({ read, tookMs, atMs }: Pick<Brief, "read" | "tookMs" | "atMs">): string {
  const repositories = t("factory.repos.repositories", { count: read });
  return tx`read ${repositories} in ${duration(tookMs)}, ${moment(atMs)}`;
}

/** The line of a settled brief, with the repository in bold. */
export function lineOf(brief: Brief): string {
  const parts = changing(brief);
  const [first] = parts;
  const where = first ? `**${first.name}**` : "";
  if (brief.state === "approved") {
    const at = brief.approvedMs;
    if (first && parts.length === 1) return tx`Brief approved by you. The work is in ${where}.`;
    return at === null ? tx("Brief approved by you.") : tx`Brief approved by you, ${moment(at)}.`;
  }
  return first ? tx`The Architect placed this in ${where}.` : tx("The Architect wrote a brief.");
}

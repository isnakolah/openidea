/** Why a file is where it is: its icon, its colour and its words. */
import { t, tx } from "@/platform/i18n";
import type { LeftFile, LeftReason } from "@/platform/ipc";
import type { IconName } from "@/ui";
import { worded } from "../../shared/hostWords";
import { secretText, type SheetRow } from "./sheet";

export interface Reason {
  icon: IconName;
  tone: "muted" | "secondary" | "yours" | "secret" | "waits" | "now";
  /** What the icon says. */
  tooltip: string;
  /** The first words of the bar above the diff. */
  title: string;
}

const LEFT: Record<LeftReason, Reason> = {
  made: {
    icon: "optimize-prompt",
    tone: "muted",
    tooltip: "Made by the team while it worked",
    title: "Made by the team",
  },
  generated: {
    icon: "settings",
    tone: "muted",
    tooltip: "Generated: a build makes it again",
    title: "Generated",
  },
  notPartOfTask: {
    icon: "swap-panels",
    tone: "secondary",
    tooltip: "Not part of this task",
    title: "Not part of this task",
  },
  onlySpaces: {
    icon: "swap-panels",
    tone: "secondary",
    tooltip: "Not part of this task",
    title: "Not part of this task",
  },
  yours: { icon: "role-person", tone: "yours", tooltip: "You changed it yourself", title: "Yours" },
  secret: { icon: "lock", tone: "secret", tooltip: "Holds a secret", title: "A secret" },
  eitherWay: { icon: "bell", tone: "waits", tooltip: "Waits for you", title: "Yours to decide" },
  tooLarge: {
    icon: "settings",
    tone: "muted",
    tooltip: "Larger than the team may commit",
    title: "Too large",
  },
};

const BY_YOU: Reason = {
  icon: "swap-panels",
  tone: "secondary",
  tooltip: "You left it out",
  title: "You left it out",
};
const ADDING: Reason = {
  icon: "hourglass",
  tone: "now",
  tooltip: "The Committer adds it now",
  title: "Being added",
};
const SORTING: Reason = { icon: "hourglass", tone: "now", tooltip: "Not sorted yet", title: "Sorting" };

/** Reasons that say no more than that somebody chose it: once that was the person, this is said. */
const CHOSEN: ReadonlySet<LeftReason> = new Set<LeftReason>(["notPartOfTask", "onlySpaces", "eitherWay"]);

/** The person took it out themself. A secret, an edit of theirs or a build's output stays that, whoever left it out. */
const isByYou = ({ decision, reason }: LeftFile) => decision === "leftOut" && CHOSEN.has(reason);

/** `null` for a file in a commit: that needs no reason. */
export function reasonOf({ group, left }: SheetRow): Reason | null {
  if (group === "sorting") return SORTING;
  if (group === "adding") return ADDING;
  if (!left) return null;
  if (group === "waits") return LEFT.eitherWay;
  return isByYou(left) ? BY_YOU : LEFT[left.reason];
}

/** The first words of the bar. An edit of the person's says when it was, and not once more whose. */
export const titleOf = (row: SheetRow, reason: Reason): string =>
  row.group === "left" && row.left?.reason === "yours" && row.left.why ? worded(row.left.why) : tx(reason.title);

const sentence = (text: string) => (/[.!?。！？]$/.test(text) ? text : t("factory.commit.sentence", { text }));

/** The few words beside the name; none for a file that is kept. */
export function shortWhy({ group, left }: SheetRow): string {
  if (!left || group === "adding") return "";
  if (group === "waits") return left.reason === "secret" ? worded(left.why) : tx("Yours to decide");
  return isByYou(left) ? tx("You left it out") : worded(left.why);
}

/** The whole reason, for the bar above the diff. */
export function longWhy({ group, left }: SheetRow): string {
  if (!left) return "";
  if (group === "adding")
    // By "Not a Secret" it is included as it is; by "Move It to .env.local" it is not decided yet.
    return left.secrets.length && left.decision !== "included"
      ? tx("The Builder moves the key out of the file first. Then it gets a commit of its own.")
      : tx("It gets a commit of its own.");
  if (left.reason === "secret") return secretText(left);
  if (isByYou(left) || left.reason === "yours") return tx("It stays in the folder.");
  return left.why ? sentence(worded(left.why)) : "";
}

export const tooLargeText = (left: LeftFile | null): string => {
  const why = left?.why ? sentence(worded(left.why)) : "";
  return why ? tx`${why} Too large to compare.` : tx("Too large to compare.");
};

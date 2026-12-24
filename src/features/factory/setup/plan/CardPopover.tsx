/** Where a found card came from, and whose it is to be. */
import { useTx } from "@/platform/i18n";
import type { EvidenceKind, FoundEvidence, FoundTask, Setup } from "@/platform/ipc";
import type { IconName } from "@/ui";
import { worded } from "../../shared/hostWords";
import { titleBeside } from "../../shared/names";
import { isUnaccepted } from "../store";
import { handToTeam, leaveAlone, notPart, review, sentence, takeOff } from "./corrections";
import { foundCard, isFinished, isOthers, isTeams, lineOf } from "./foundCard";
import { PlanPopover, type PlanAct, type PlanRow } from "./PlanPopover";

const ICONS: Record<EvidenceKind, IconName> = {
  ticket: "ticket",
  branch: "branch",
  commit: "commit",
  pullRequest: "toolwindow-pull-requests",
  conversation: "toolwindow-agents",
  document: "document",
  file: "file",
  comment: "toolwindow-comments",
};

/** What the host says by the id alone: a folder with work in it, a test that fails. */
const iconOf = ({ id, kind }: FoundEvidence): IconName =>
  id.startsWith("folder:") ? "folder" : id.startsWith("failing:") ? "test-failed" : ICONS[kind];

function evidenceRow(found: FoundTask, row: FoundEvidence, first: boolean, fixed: boolean, tip: string): PlanRow {
  const { id, kind, text, meta, url } = row;
  const failing = id.startsWith("failing:");
  return {
    id,
    icon: iconOf(row),
    text: worded(text),
    code: kind === "branch" || kind === "file",
    meta: meta && worded(meta),
    ...(failing && ({ tone: "bad" } as const)),
    url,
    // The first one is what the card is about.
    ...(!first && !fixed && { off: { tip, run: () => void notPart(found, row) } }),
  };
}

interface CardPopoverProps {
  setup: Setup;
  /** The id of a found task. */
  card: string;
  anchor: HTMLElement;
  onClose: () => void;
}

export function CardPopover({ setup, card, anchor, onClose }: CardPopoverProps) {
  const tx = useTx();
  const found = setup.found.find((f) => f.id === card);
  if (!found) return null;
  const { evidence = [], origin, reason } = found;
  const fixed = !isUnaccepted(setup) || isFinished(found);
  const others = isOthers(found);
  const why = sentence(worded((isTeams(found) && reason) || lineOf(found)));
  // What handing it over does to the branch is said before it is done.
  const canGoOn = !fixed && !isTeams(found) && !others && found.work?.kind === "branch" && !!found.work.branch;
  const more =
    others && !found.work?.asksReview
      ? tx("The team leaves it alone.")
      : canGoOn
        ? tx("If you hand it over, the team goes on in a copy and your branch stays as it is.")
        : null;
  const say = more ? `${why} ${more}` : why;
  const rows = evidence.map((row, i) => evidenceRow(found, row, i === 0, fixed, tx("Not part of this")));
  // The card is still there for the focus to go back to.
  const and = (run: () => unknown) => () => {
    onClose();
    void run();
  };
  const acts: PlanAct[] = [];
  if (others && found.work?.asksReview && found.work.pullRequest !== null)
    acts.push({ label: "Review", run: and(() => review(found)) });
  else if (!fixed && !others)
    acts.push(
      isTeams(found)
        ? { label: "Leave It Alone", plain: true, run: and(() => leaveAlone(found)) }
        : { label: "Hand to Team", run: and(() => handToTeam(found)) },
    );
  if (isUnaccepted(setup)) acts.push({ label: "Take Off the Board", plain: true, run: and(() => takeOff(found)) });
  return (
    <PlanPopover
      // As on the card, which has its name beside it.
      title={titleBeside(foundCard(found))}
      anchor={anchor}
      beside
      say={say}
      rows={rows.length ? rows : [{ id: "origin", icon: "document", text: worded(origin) }]}
      acts={acts}
      onClose={onClose}
    />
  );
}

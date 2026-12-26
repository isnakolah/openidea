/**
 * On a card whose change is merged: how far it got in Azure, as the furthest environment and its
 * mark. Pressing it shows the change in the live band under the board.
 */
import type { TaskCard } from "@/platform/ipc";
import { useTx } from "@/platform/i18n";
import { tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import { toggleBand, useBandTask } from "./band";
import { chipOf, chipText, mergedPullRequest } from "./delivery";
import { useDelivery, useDeliveryReady } from "./deliveryStore";
import { Mark } from "./parts/Mark";

export function AzureChip({ card, className }: { card: TaskCard; className?: string }) {
  const tx = useTx();
  const ready = useDeliveryReady();
  const project = useFactory((s) => s.factory?.projectId ?? null);
  const pr = ready ? mergedPullRequest(card) : null;
  const read = useDelivery(pr);
  const shown = useBandTask(project) === card.id;
  const chip = read?.delivery ? chipOf(read.delivery) : null;
  if (!chip || !project) return null;
  const tip = tx`Azure: ${chipText(chip)}`;
  return (
    <button
      type="button"
      tabIndex={-1}
      className={className}
      aria-pressed={shown}
      aria-label={tip}
      data-azure-chip=""
      onClick={() => toggleBand(project, card.id)}
      {...tooltipAttrs(shown ? tip : `${tip}. ${tx("Shows it under the board")}`, undefined, true)}
    >
      <Mark state={chip.state} iconOnly size={12} tip={null} label="" />
      <span>{chip.env}</span>
    </button>
  );
}

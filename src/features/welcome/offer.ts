import { executeAction } from "@/platform/actions";
import type { Offer } from "./field";
import { openRecent } from "./recent";

/** Does what the field offered. A folder opens as a listed project does. */
export function runOffer(offer: Offer) {
  if (offer.action !== null) return void executeAction(offer.action, offer.arg);
  const path = String(offer.arg).replace(/(.)[\\/]+$/, "$1");
  void openRecent({ path, name: path.split(/[\\/]/).pop() || path });
}

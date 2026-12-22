/** The Agents tool window: the one list and its conversation; on a phone, pages of its own. */
import { useFormFactor } from "@/platform/formFactor";
import { AgentsPhone } from "./AgentsPhone";
import { AgentsWindow } from "./place/AgentsWindow";

export function AgentsView() {
  const phone = useFormFactor((s) => s.formFactor === "phone");
  return phone ? <AgentsPhone /> : <AgentsWindow />;
}

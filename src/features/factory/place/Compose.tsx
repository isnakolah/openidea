/** Writing to the Lead before there is a conversation on screen: it goes into the Lead's own one. */
import { useFactory } from "../store";
import { NewTalk } from "./Conversation";

export function LeadCompose() {
  const factory = useFactory((s) => s.factory);
  return factory ? <NewTalk factory={factory} /> : null;
}

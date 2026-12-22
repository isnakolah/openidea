/** The Agents window's own buttons: find a conversation, start one. More is the window's ⋮. */
import { shortcutLabel } from "@/platform/keymap";
import { useFormFactor } from "@/platform/formFactor";
import { IconButton } from "@/ui";
import {
  agentSourceOf,
  useAgentPlace,
  useAgentRevision,
  usePickedAgent,
  writeToAgent,
} from "@/workbench/contributions";
import { REGISTRY_PAGE } from "../model";
import { closeAgentSearch, openAgentSearch, useAgentsWindow } from "./windowState";

export function AgentsHeaderActions() {
  const phone = useFormFactor((s) => s.formFactor === "phone");
  const searching = useAgentsWindow((s) => s.searching);
  const writing = useAgentPlace((s) => s.writing !== null);
  // Whose row is meant when none is picked changes with the rows.
  useAgentRevision();
  const picked = usePickedAgent();
  if (phone)
    return (
      <>
        <IconButton icon="plus" action="agents.newTask" />
        <IconButton icon="settings" title="Agent Settings" action="file.settings" actionArg={REGISTRY_PAGE} />
      </>
    );
  const source = agentSourceOf(picked);
  // One conversation has the window: its tools are here, and these two are in the list its title opens.
  if (picked !== null && source?.whole && !searching && !writing)
    return source.Tools ? <source.Tools row={source.whole.row} /> : null;
  return (
    <>
      <IconButton
        icon="search"
        title="Find a conversation"
        pressed={searching}
        onClick={() => (searching ? closeAgentSearch() : openAgentSearch())}
      />
      <IconButton
        icon="plus"
        title="New"
        shortcut={shortcutLabel("agents.newTask")}
        pressed={writing}
        onClick={() => (writing ? useAgentPlace.setState({ writing: null }) : writeToAgent())}
      />
    </>
  );
}

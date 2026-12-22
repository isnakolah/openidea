/** A new message of your own: the New Task page's box, working where its recipient says. */
import { useEffect, useRef } from "react";
import { Icon } from "@/ui";
import { useAgentPlace } from "@/workbench/contributions";
import { HomeEditor } from "../HomeEditor";
import { draftAgentIcon, updateDraft, useAgents } from "../store";
import { OWN_COPY, OWN_FILES, ownRecipient } from "./keys";

export function OwnCompose() {
  const writing = useAgentPlace((s) => s.writing);
  const isolation = useAgents((s) => s.draft.isolation);
  const wanted = writing === OWN_COPY ? "worktree" : writing === OWN_FILES ? "local" : null;
  const chosen = useRef<string | null>(null);
  useEffect(() => {
    if (wanted === null) return;
    if (chosen.current !== writing) {
      // Someone else was chosen: the box works where they do.
      chosen.current = writing;
      if (wanted !== isolation) updateDraft({ isolation: wanted, isolationChosen: true, worktreePath: null });
    } else if (wanted !== isolation) {
      // The place was changed in the box: the message goes to who works there.
      const to = ownRecipient(isolation);
      if (to !== writing) useAgentPlace.setState({ writing: to });
    }
  }, [writing, wanted, isolation]);
  return <HomeEditor docked />;
}

/** The logo of the agent the message goes to. */
export function OwnBadge() {
  const icon = useAgents((s) => draftAgentIcon(s.providers, s.draft.provider));
  return <Icon name={icon} size={16} />;
}

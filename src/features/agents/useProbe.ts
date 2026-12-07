import { useEffect, useState } from "react";
import type { AgentProbe } from "@/bindings";
import { call, commands } from "@/platform/ipc";

/** Rechecks the installed agent when this page is shown or its window regains focus; opens no session. */
export function useProbe(provider: string | null, command: string | undefined, shown: boolean): AgentProbe | null {
  const [probe, setProbe] = useState<AgentProbe | null>(null);
  useEffect(() => {
    if (!provider || !shown) return;
    let live = true;
    let pending = false;
    const refresh = () => {
      if (pending) return;
      pending = true;
      call(commands.agentProbe(provider, true))
        .then((p) => live && setProbe(p))
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, [provider, command, shown]);
  return probe?.provider === provider ? probe : null;
}

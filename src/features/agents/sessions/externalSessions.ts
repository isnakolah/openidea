/**
 * The Not imported group of the Agents tool window and Sessions: this project's sessions that
 * another app (a terminal, another editor) recorded and no task holds yet. Opening one imports
 * it, as Import Sessions… does for a single session; one another app has open is forked instead.
 */
import { useEffect, useMemo } from "react";
import type { ExternalSession } from "@/bindings";
import { useProject } from "@/platform/project";
import type { MenuItem } from "@/ui";
import {
  ensureExternalSessions,
  forkExternalSessions,
  importExternalSessions,
  refreshExternalSessions,
  useAgents,
} from "../store";
import { externalRows, type SessionRow } from "./sessionsModel";

const NO_EXTERNAL: readonly ExternalSession[] = [];

/**
 * Imports the session of an external row and opens it, by the dialog's own path: a batch of one,
 * so a session already being imported is skipped and a failure is reported the same way.
 */
export async function activateExternalSession(row: SessionRow, root: string | undefined): Promise<void> {
  const ext = row.external;
  if (!ext || ext.importing) return;
  try {
    // Importing a session another app has open would let both write to it: a fork is a safe copy.
    if (ext.inUse && ext.forkable)
      await forkExternalSessions([
        { provider: ext.provider, sessionId: ext.sessionId, cwd: ext.cwd ?? root ?? "", title: row.title },
      ]);
    else await importExternalSessions([{ provider: ext.provider, sessionId: ext.sessionId, title: row.title }]);
  } finally {
    void refreshExternalSessions();
  }
}

/** The context menu of an external row: open it, or pick several in Import Sessions…; nothing destructive. */
export function externalMenu(row: SessionRow, root: string | undefined): MenuItem[] {
  const ext = row.external;
  if (!ext) return [];
  return [
    {
      kind: "item",
      id: "external:open",
      label: ext.inUse && ext.forkable ? "Fork and Open" : "Import and Open",
      icon: ext.inUse && ext.forkable ? "branch" : "download",
      disabled: ext.importing,
      run: () => void activateExternalSession(row, root),
    },
    { kind: "separator" },
    { kind: "action", action: "agents.importSessions", icon: "download" },
  ];
}

/**
 * The Not imported rows matching `query`. Lists the sessions once the project's tasks have loaded
 * (and again for another project), sharing a recent listing rather than scanning on every mount.
 */
export function useExternalRows(query: string): SessionRow[] {
  const loaded = useAgents((s) => s.loaded);
  const root = useProject((s) => s.project?.root);
  const external = useAgents((s) => s.external);
  const importing = useAgents((s) => s.importing);
  const providers = useAgents((s) => s.providers);
  useEffect(() => {
    if (loaded) void ensureExternalSessions();
  }, [loaded, root]);
  return useMemo(
    () =>
      externalRows({
        external: Array.isArray(external) ? external : NO_EXTERNAL,
        importing,
        query,
        root,
        providerName: (id) => providers.find((p) => p.id === id)?.name ?? id,
      }),
    [external, importing, query, root, providers],
  );
}

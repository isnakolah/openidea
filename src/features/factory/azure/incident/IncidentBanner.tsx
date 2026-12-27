/**
 * Under the Azure view's tabs while an incident is open: what it is, where, for how long, and the
 * way back to it. It stays out of the way on the incident's own page.
 */
import { useEffect } from "react";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { duration, useNow } from "../../shared/format";
import { Note } from "../../shared/ui";
import { envLabel, go, useAzure } from "../store";
import { msOf } from "../timeline";
import { ensureIncidents, openIncident, useIncidents } from "./store";

export function IncidentBanner() {
  const tx = useTx();
  useEffect(() => ensureIncidents(), []);
  const incident = useIncidents(openIncident);
  const others = useIncidents((s) => s.list.filter((i) => !i.resolvedAt).length - 1);
  const route = useAzure((s) => s.route);
  const where = useAzure((s) => {
    const found = incident ? s.config?.environments.find((e) => e.name === incident.env) : undefined;
    return found ? envLabel(found) : (incident?.env ?? "");
  });
  const now = useNow(30_000);
  if (!incident) return null;
  if ("page" in route && route.page === "incident" && route.id === incident.id) return null;
  const title = incident.title;
  const lasted = duration(now - (msOf(incident.startedAt) ?? now));
  return (
    <Note
      tone="danger"
      action={
        <>
          {others > 0 && (
            <Button size="small" variant="ghost" onClick={() => go({ page: "incident", id: "" })}>
              {tx`${others} more open`}
            </Button>
          )}
          <Button size="small" onClick={() => go({ page: "incident", id: incident.id })}>
            Open the Incident
          </Button>
        </>
      }
    >
      {tx`Incident open in ${where} for ${lasted}: ${title}`}
    </Note>
  );
}

/**
 * Starting an incident, from an alert or by hand: it is written to `.openidea/incidents/` and opened
 * in the Azure view. An incident already open for the same alert is opened instead of a second one.
 */
import { openAzure } from "../open";
import { envOverview, useAzure } from "../store";
import { createIncident, ensureIncidents, openIncident, useIncidents } from "./store";

export interface IncidentStart {
  title: string;
  /** The environment's name in `azure.toml`. */
  env: string;
  alertId?: string;
  /** `Sev0` to `Sev4`. */
  severity?: string;
  /** The container app it is about; found from the alert's target when not given. */
  app?: string;
}

/** The container app an alert fires on, when its target is one of the environment's apps. */
function appOfAlert(env: string, alertId: string | undefined): string | null {
  if (!alertId) return null;
  const s = useAzure.getState();
  const alert = s.alerts.value?.fired.find((a) => a.id === alertId);
  if (!alert) return null;
  const target = alert.target.toLowerCase();
  const app = envOverview(s, env)?.apps.find(
    (a) => target === a.name.toLowerCase() || target.endsWith(`/${a.name.toLowerCase()}`),
  );
  return app?.name ?? null;
}

/**
 * Starts an incident from `seed` and shows it; resolves to its id, or `null` when it could not be
 * written (the incidents' store says why).
 */
export async function startIncident(seed: IncidentStart): Promise<string | null> {
  ensureIncidents();
  const { list } = useIncidents.getState();
  const same = seed.alertId ? list.find((i) => !i.resolvedAt && i.alertId === seed.alertId) : undefined;
  if (same) {
    await openAzure({ page: "incident", id: same.id });
    return same.id;
  }
  const status = useAzure.getState().status;
  try {
    const incident = await createIncident({
      title: seed.title,
      env: seed.env,
      app: seed.app ?? appOfAlert(seed.env, seed.alertId),
      severity: seed.severity ?? null,
      alertId: seed.alertId ?? null,
      startedBy: status?.kind === "signedIn" ? status.account.user : null,
    });
    await openAzure({ page: "incident", id: incident.id });
    return incident.id;
  } catch (e) {
    useIncidents.setState({ error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** The incident that is open now, if any: for a way back to it from anywhere. */
export const currentIncident = () => openIncident(useIncidents.getState());

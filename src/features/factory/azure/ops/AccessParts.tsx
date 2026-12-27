/**
 * Access beyond the person's own roles: the environments' managed identities and their role
 * assignments, the Azure DevOps service connections of the project (never a secret), and who
 * changed access in the last 7 days.
 */
import { useState } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AzAccessEvent, AzIdentity, AzRoleAssignment } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, Icon } from "@/ui";
import { clock, day } from "../../shared/format";
import { FILTER_FROM, FilterBox, ShowMore, filtered, useListFilter, usePaged } from "../band/ListTools";
import { EnvChip, envTone } from "../parts/EnvSwitch";
import { Mark, type AzState } from "../parts/Mark";
import { timeOf } from "../pages/numbers";
import { ReadState } from "../pages/ReadState";
import { useAzureRead } from "../pages/useAzureRead";
import { envLabel, useAzure } from "../store";
import {
  auditByDay,
  filterEvents,
  identitiesByEnv,
  rolesByScope,
  scopeLevelOf,
  type AuditDay,
  type ScopeLevel,
} from "./accessModel";
import { adoOps, ops } from "./api";
import sections from "../pages/sections.module.css";
import styles from "./ops.module.css";

const EVERY_MS = 5 * 60_000;
const IDENTITY_STEP = 10;
const ROLE_STEP = 10;
const EVENT_STEP = 25;
const AUDIT_DAYS = 7;

const LEVELS: Readonly<Record<ScopeLevel, string>> = {
  root: "Tenant root",
  managementGroup: "Management group",
  subscription: "Subscription",
  resourceGroup: "Resource group",
  resource: "Resource",
};

/** The level of a scope, in words. */
export const levelWord = (scope: string): string => txNow(LEVELS[scopeLevelOf(scope)]);

/** The environments' managed identities, by environment, each with the roles it has. */
export function Identities() {
  const tx = useTx();
  const reading = useAzureRead("access.identities", () => ops.identities(), EVERY_MS);
  const config = useAzure((s) => s.config);
  const envs = [...(config?.environments ?? [])].sort((a, b) => Number(b.prod) - Number(a.prod));
  const [filter, setFilter] = useListFilter("access.identities");
  const all = reading.value?.identities ?? [];
  const shown = filtered(all, filter, (i) =>
    [i.name, i.kind, i.environment ?? "", ...i.usedBy, ...i.roles.map((r) => `${r.roleName} ${r.scopeName}`)].join(" "),
  );
  return (
    <section className={sections.panel} aria-label={tx("Managed identities")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Managed identities")}</h2>
        <span className={sections.panelSub}>{tx("What the apps run as, and the roles each has")}</span>
        {all.length >= FILTER_FROM && (
          <span className={sections.panelEnd}>
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter identities or roles")} />
          </span>
        )}
      </div>
      <ReadState
        reading={reading}
        retry={reading.retry}
        isEmpty={(v) => !v.identities.length}
        empty={tx("No managed identity in the resource groups of the environments.")}
      >
        {(v) => (
          <>
            {v.errors.map((e) => (
              <p key={e} className={sections.stale}>
                {e}
              </p>
            ))}
            {identitiesByEnv(shown, envs).map((g) => {
              const index = envs.findIndex((e) => e.name === g.env);
              const env = envs[index];
              return (
                <div key={g.env ?? ""} className={styles.block}>
                  {env ? (
                    <EnvChip
                      className={styles.blockChip}
                      label={envLabel(env)}
                      tone={envTone(config!.environments.indexOf(env), env.prod)}
                    />
                  ) : (
                    <h3 className={styles.blockTitle}>{tx("Outside the environments")}</h3>
                  )}
                  <IdentityList identities={g.identities} filter={filter} />
                </div>
              );
            })}
            {filter && !shown.length && <p className={sections.empty}>{tx`Nothing matches “${filter}”.`}</p>}
          </>
        )}
      </ReadState>
    </section>
  );
}

function IdentityList({ identities, filter }: { identities: readonly AzIdentity[]; filter: string }) {
  const [count, more] = usePaged(IDENTITY_STEP, filter);
  return (
    <>
      <div className={sections.rows}>
        {identities.slice(0, count).map((i) => (
          <Identity key={i.id} identity={i} />
        ))}
      </div>
      <ShowMore left={identities.length - count} step={IDENTITY_STEP} onMore={more} />
    </>
  );
}

function Identity({ identity: i }: { identity: AzIdentity }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [count, more] = usePaged(ROLE_STEP, i.id);
  const roles = rolesByScope(i.roles);
  const wide = roles.filter((r) => scopeLevelOf(r.scope) === "subscription" || scopeLevelOf(r.scope) === "root").length;
  const firstApps = i.usedBy.slice(0, 3).join(", ");
  const others = i.usedBy.length - 3;
  const used = others > 0 ? tx`${firstApps} and ${others} more` : firstApps;
  const detail = [
    i.kind === "systemAssigned" ? tx("System-assigned") : tx("User-assigned"),
    used && tx`used by ${used}`,
    roles.length === 1 ? tx("one role") : tx`${roles.length} roles`,
    wide ? tx`${wide} on a whole subscription` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={styles.group}>
      <button type="button" className={styles.disclose} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        <Mark state={wide ? "watch" : roles.length ? "healthy" : "notYet"} iconOnly tip={null} label="" />
        <span className={styles.groupName} title={i.name}>
          {i.name}
        </span>
        <span className={styles.groupMeta} title={detail}>
          {detail}
        </span>
      </button>
      {open && (
        <div className={styles.groupBody}>
          {roles.length ? (
            <ul className={styles.list}>
              {roles.slice(0, count).map((r) => (
                <RoleLine key={r.id} role={r} />
              ))}
            </ul>
          ) : (
            <span className={styles.muted}>{tx("No role assignment that this sign-in can read.")}</span>
          )}
          <ShowMore left={roles.length - count} step={ROLE_STEP} onMore={more} />
        </div>
      )}
    </div>
  );
}

function RoleLine({ role: r }: { role: AzRoleAssignment }) {
  return (
    <li className={styles.listItem}>
      <span className={styles.listMain} title={`${r.roleName} · ${r.scope}`}>
        <b>{r.roleName}</b> · {r.scopeName}
      </span>
      <span className={styles.listEnd}>{levelWord(r.scope)}</span>
    </li>
  );
}

/** The service connections of the workflow's Azure DevOps project: what each signs in as, never a secret. */
export function ServiceConnections() {
  const tx = useTx();
  const devops = useProjectWorkflow((s) => s.workflow?.azureDevops ?? null);
  const reading = useAzureRead(
    devops ? `access.connections\n${devops.org}/${devops.project}` : null,
    () => adoOps.serviceConnections(devops!.org, devops!.project),
    EVERY_MS,
  );
  const [filter, setFilter] = useListFilter("access.connections");
  const [count, more] = usePaged(IDENTITY_STEP, filter);
  const all = reading.value ?? [];
  const shown = filtered(all, filter, (c) =>
    [c.name, c.kind, c.scheme, c.subscriptionName ?? "", c.description ?? "", c.createdBy ?? ""].join(" "),
  );
  return (
    <section className={sections.panel} aria-label={tx("Service connections")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Service connections")}</h2>
        <span className={sections.panelSub}>
          {devops ? tx`What the pipelines of ${devops.project} sign in to Azure as` : ""}
        </span>
        {all.length >= FILTER_FROM && (
          <span className={sections.panelEnd}>
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter service connections")} />
          </span>
        )}
      </div>
      {!devops ? (
        <p className={sections.empty}>
          {tx(
            "Service connections come from the [azure_devops] section of .openidea/workflow.toml. This project has none.",
          )}
        </p>
      ) : (
        <ReadState
          reading={reading}
          retry={reading.retry}
          isEmpty={(v) => !v.length}
          empty={tx("The project has no service connection.")}
        >
          {() => (
            <>
              <div className={sections.rows}>
                {shown.slice(0, count).map((c) => {
                  const clientId = c.principalId?.slice(0, 8);
                  const signsIn =
                    c.scheme.toLowerCase() === "workloadidentityfederation"
                      ? tx("Workload identity federation")
                      : c.scheme.toLowerCase() === "managedserviceidentity"
                        ? tx("Managed identity")
                        : c.scheme;
                  const detail = [
                    c.kind,
                    signsIn,
                    c.subscriptionName ?? c.subscriptionId ?? "",
                    clientId ? tx`app ${clientId}…` : "",
                    c.shared ? tx("shared with other projects") : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <div key={c.id} className={sections.row}>
                      <span className={sections.rowMark}>
                        <Mark
                          state={c.ready ? "healthy" : "failing"}
                          iconOnly
                          tip={c.ready ? tx("Ready") : tx("Not ready")}
                        />
                      </span>
                      <span className={sections.rowText}>
                        <span className={sections.rowTitle} title={c.name}>
                          {c.name}
                        </span>
                        <span className={sections.rowDetail} title={detail}>
                          {detail}
                        </span>
                      </span>
                      {c.createdBy && <span className={sections.rowEnd}>{tx`by ${c.createdBy}`}</span>}
                    </div>
                  );
                })}
              </div>
              <ShowMore left={shown.length - count} step={IDENTITY_STEP} onMore={more} />
            </>
          )}
        </ReadState>
      )}
    </section>
  );
}

const ACTION_STATE: Readonly<Record<string, AzState>> = {
  grant: "watch",
  remove: "notYet",
  activate: "healthy",
  eligible: "watch",
};

/** "Ana granted Contributor to id-api on rg-orders-dev". */
function eventText(e: AzAccessEvent): string {
  const role = e.roleName ?? txNow("a role");
  const to = e.principal ?? txNow("someone");
  switch (e.action) {
    case "grant":
      return txNow`${e.caller} granted ${role} to ${to} on ${e.scopeName}`;
    case "remove":
      return txNow`${e.caller} removed ${role} from ${to} on ${e.scopeName}`;
    case "activate":
      return txNow`${e.caller} activated ${role} on ${e.scopeName}`;
    case "eligible":
      return txNow`${e.caller} made ${to} eligible for ${role} on ${e.scopeName}`;
    default:
      return txNow`${e.caller}: ${e.operation} on ${e.scopeName}`;
  }
}

/** The first `count` events, still by day. */
function pageDays(days: readonly AuditDay[], count: number): { day: AuditDay; list: AzAccessEvent[] }[] {
  const out: { day: AuditDay; list: AzAccessEvent[] }[] = [];
  let left = count;
  for (const d of days) {
    if (left <= 0) break;
    const list = d.events.slice(0, left);
    left -= list.length;
    out.push({ day: d, list });
  }
  return out;
}

const eventKey = (e: AzAccessEvent) =>
  [e.at, e.caller, e.operation, e.scope, e.roleName ?? "", e.principal ?? "", e.status].join("\n");

/** Role assignments and PIM changes of the last 7 days, by day: who, what, where. */
export function AccessAudit() {
  const tx = useTx();
  const reading = useAzureRead("access.audit", () => ops.accessAudit(AUDIT_DAYS), EVERY_MS);
  const config = useAzure((s) => s.config);
  const [filter, setFilter] = useListFilter("access.audit");
  const [count, more] = usePaged(EVENT_STEP, filter);
  const events = filterEvents(reading.value?.events ?? [], filter);
  const days = auditByDay(events);
  const label = (env: string | null) => {
    const found = config?.environments.find((x) => x.name === env);
    return found ? envLabel(found) : null;
  };
  const paged = pageDays(days, count);
  return (
    <section className={sections.panel} aria-label={tx("Changes to access")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Changes to access")}</h2>
        <span className={sections.panelSub}>{tx`Role assignments and PIM, the last ${AUDIT_DAYS} days`}</span>
        <span className={sections.panelEnd}>
          {(reading.value?.events.length ?? 0) >= FILTER_FROM && (
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter by who, role or scope")} />
          )}
          <Button size="small" variant="ghost" icon="refresh" disabled={reading.busy} onClick={reading.retry}>
            Read Again
          </Button>
        </span>
      </div>
      <ReadState
        reading={reading}
        retry={reading.retry}
        isEmpty={(v) => !v.events.length}
        empty={tx`Nobody changed access in the last ${AUDIT_DAYS} days.`}
      >
        {(v) => (
          <>
            {v.errors.map((e) => (
              <p key={e} className={sections.stale}>
                {e}
              </p>
            ))}
            {filter && !events.length && <p className={sections.empty}>{tx`Nothing matches “${filter}”.`}</p>}
            {paged.map(({ day: d, list }) => {
              return (
                <div key={d.key} className={styles.block}>
                  <h3 className={styles.blockTitle}>
                    {day(d.at)} · {d.events.length}
                  </h3>
                  <div className={sections.rows}>
                    {list.map((e) => {
                      const at = timeOf(e.at);
                      const env = label(e.environment);
                      const text = eventText(e);
                      const detail = [
                        at === null ? "" : clock(at),
                        env ?? "",
                        e.throughPim ? tx("through PIM") : "",
                        e.status && e.status.toLowerCase() !== "succeeded" ? e.status : "",
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <div key={eventKey(e)} className={sections.row}>
                          <span className={sections.rowMark}>
                            <Mark state={ACTION_STATE[e.action] ?? "notYet"} iconOnly tip={null} label="" />
                          </span>
                          <span className={sections.rowText}>
                            <span className={sections.rowTitle} title={`${text}\n${e.scope}`}>
                              {text}
                            </span>
                            <span className={sections.rowDetail}>{detail}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            <ShowMore left={events.length - count} step={EVENT_STEP} onMore={more} />
            {v.more && (
              <p className={sections.foot}>{tx("The activity log had more; only the newest 500 are shown.")}</p>
            )}
          </>
        )}
      </ReadState>
    </section>
  );
}

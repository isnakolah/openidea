/**
 * Access: the person's roles in Privileged Identity Management. What is active and the time left
 * on it, what they can activate, and a request filled in with the ticket they work on. Activate…,
 * Extend… and Deactivate… show the exact request first and run it in the terminal.
 */
import clsx from "clsx";
import { useState } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { AzRole } from "@/platform/ipc";
import { Button, Input, SegmentedControl } from "@/ui";
import { useFactory } from "../../store";
import { clock, duration, useNow, when } from "../../shared/format";
import { ticketOf } from "../../shared/ticketSummary";
import { askFirst } from "../parts/Confirm";
import { Mark } from "../parts/Mark";
import { pimActivate, pimDeactivate, pimExtend, pimReason } from "../plans";
import { refreshWaits, tabTitle, useAzure } from "../store";
import {
  activeOf,
  activeOrder,
  hourChoices,
  roleKind,
  scopeIsProd,
  shareLeft,
  withEligibility,
  type RoleKind,
} from "./access";
import { leftUntil, timeOf } from "./numbers";
import { ReadingNow } from "./ReadState";
import { ENDING_SOON_MS } from "./waiting";
import sections from "./sections.module.css";
import styles from "./AccessPage.module.css";

/** How long after a request ran in the terminal the roles are read again. */
const READ_AGAIN_MS = 15_000;

/** What `pim.reason` says when the settings say nothing. */
const DEFAULT_REASON = "{ticket} · {action}";

const KIND_WORDS: Readonly<Record<RoleKind, string>> = {
  pim: "PIM",
  group: "Through a group",
  inherited: "From a parent scope",
  permanent: "Permanent",
};

type Mode = "activate" | "extend";

interface Picked {
  role: AzRole;
  mode: Mode;
}

/** The Jira key of the task open or selected on the board, if it has one. */
function useTicket(): string | null {
  return useFactory((s) => {
    const id = s.openTask ?? s.selected;
    if (id === null || !s.factory) return null;
    const card = s.factory.cards.find((c) => c.id === id) ?? s.factory.setAside.find((c) => c.id === id);
    return card ? ticketOf(card) : null;
  });
}

/** The justification of a request, by the settings' `pim.reason`. */
const reasonFor = (template: string | undefined, ticket: string | null, action: string) =>
  pimReason(template || DEFAULT_REASON, ticket, action);

const readAgainLater = () => setTimeout(() => void refreshWaits(), READ_AGAIN_MS);

export function AccessPage() {
  const tx = useTx();
  const pim = useAzure((s) => s.pim);
  const [picked, setPicked] = useState<Picked | null>(null);
  if (pim.value === null)
    return pim.error ? (
      <section className={styles.page} aria-label={tabTitle("access")}>
        <div className={sections.state} role="status">
          <span className={sections.stateError}>{tx`Access could not be read: ${pim.error}`}</span>
          <Button size="small" disabled={pim.busy} onClick={() => void refreshWaits()}>
            Try Again
          </Button>
        </div>
      </section>
    ) : (
      <section className={styles.page} aria-label={tabTitle("access")}>
        <ReadingNow text={tx("Reading your roles…")} />
      </section>
    );
  const { eligible, active } = pim.value;
  return (
    <section className={styles.page} aria-label={tabTitle("access")}>
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{tx("What you can do right now")}</h1>
          <span className={sections.sub}>{tx("Active roles, and the time left on each")}</span>
        </div>
      </header>
      {pim.error && <p className={sections.stale}>{tx`Shown as last read; reading it again failed: ${pim.error}`}</p>}
      <div className={styles.layout}>
        <div className={styles.main}>
          <Active roles={active} eligible={eligible} onExtend={(role) => setPicked({ role, mode: "extend" })} />
          <Eligible
            roles={eligible}
            active={active}
            picked={picked}
            onPick={(role, mode) =>
              setPicked({ role: mode === "extend" ? withEligibility(role, eligible) : role, mode })
            }
          />
        </div>
        {picked ? (
          <Request key={`${picked.mode} ${picked.role.id}`} picked={picked} onClose={() => setPicked(null)} />
        ) : (
          <aside className={clsx(sections.panel, styles.request)} aria-label={tx("Activate a role")}>
            <h2 className={sections.panelTitle}>{tx("Activate a role")}</h2>
            <p className={sections.empty}>
              {tx(
                "Pick a role to activate, or Extend… on an active one. The request is filled in with the ticket you work on.",
              )}
            </p>
          </aside>
        )}
      </div>
    </section>
  );
}

/** The roles active now, the ones that end first first, with the time left on each. */
function Active({
  roles,
  eligible,
  onExtend,
}: {
  roles: readonly AzRole[];
  eligible: readonly AzRole[];
  onExtend: (role: AzRole) => void;
}) {
  const tx = useTx();
  const now = useNow(30_000);
  const ticket = useTicket();
  const template = useAzure((s) => s.config?.pim.reason);
  const config = useAzure((s) => s.config);
  const deactivate = async (role: AzRole) => {
    const plan = pimDeactivate(role, {
      requestName: crypto.randomUUID(),
      justification: reasonFor(template, ticket, txNow`Deactivate ${role.roleName}`),
    });
    if (await askFirst(plan, { prod: scopeIsProd(role.scope, config) })) readAgainLater();
  };
  return (
    <section className={sections.panel} aria-label={tx("Active now")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Active now")}</h2>
      </div>
      {roles.length ? (
        <div className={styles.cards}>
          {activeOrder(roles).map((role) => {
            const kind = roleKind(role);
            const left = leftUntil(role.endAt, now);
            const share = shareLeft(role, now);
            const start = timeOf(role.startAt);
            const end = timeOf(role.endAt);
            const soon = left !== null && left <= ENDING_SOON_MS;
            const why =
              end === null
                ? kind === "group"
                  ? tx("From a group, for good")
                  : tx("Assigned for good")
                : start !== null
                  ? tx`Activated ${clock(start)} · ends ${when(end)}`
                  : tx`Ends ${when(end)}`;
            return (
              <article key={role.id} className={clsx(styles.card, soon && styles.cardSoon)} aria-label={role.roleName}>
                <span className={styles.cardHead}>
                  <Mark state={soon ? "watch" : "healthy"} iconOnly />
                  <b className={styles.roleName}>{role.roleName}</b>
                  <span className={styles.kind}>{tx(KIND_WORDS[kind])}</span>
                </span>
                <span className={styles.scope}>{role.scopeName}</span>
                <span className={styles.timeRow}>
                  <span
                    className={styles.track}
                    role="img"
                    aria-label={left === null ? tx("Does not end") : tx`Ends in ${duration(left)}`}
                  >
                    <i
                      className={soon ? styles.trackSoon : undefined}
                      style={{ width: `${Math.round((share ?? 1) * 100)}%` }}
                    />
                  </span>
                  <span className={styles.time}>{left === null ? tx("always") : duration(left)}</span>
                </span>
                <span className={styles.why}>{why}</span>
                {kind === "pim" && end !== null && (
                  <span className={styles.cardActions}>
                    <Button size="small" onClick={() => onExtend(withEligibility(role, eligible))}>
                      Extend…
                    </Button>
                    <Button size="small" onClick={() => void deactivate(role)}>
                      Deactivate…
                    </Button>
                  </span>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <p className={sections.empty}>{tx("No role is active.")}</p>
      )}
    </section>
  );
}

/** The roles the person may activate in PIM. */
function Eligible({
  roles,
  active,
  picked,
  onPick,
}: {
  roles: readonly AzRole[];
  active: readonly AzRole[];
  picked: Picked | null;
  onPick: (role: AzRole, mode: Mode) => void;
}) {
  const tx = useTx();
  const now = useNow(30_000);
  return (
    <section className={sections.panel} aria-label={tx("Roles you can activate")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Roles you can activate")}</h2>
        <span className={sections.panelSub}>{tx("Privileged Identity Management, Azure resources")}</span>
      </div>
      {roles.length ? (
        <div className={sections.tableScroll}>
          <table className={sections.table}>
            <thead>
              <tr>
                <th scope="col">{tx("Role")}</th>
                <th scope="col">{tx("Scope")}</th>
                <th scope="col">{tx("Now")}</th>
                <th scope="col">
                  <span className={styles.hidden}>{tx("Action")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {[...roles]
                .sort((a, b) => a.roleName.localeCompare(b.roleName) || a.scopeName.localeCompare(b.scopeName))
                .map((role) => {
                  const on = activeOf(role, active);
                  const left = on ? leftUntil(on.endAt, now) : null;
                  const selected = picked?.role.id === role.id || (!!on && picked?.role.id === on.id);
                  return (
                    <tr key={role.id} className={selected ? styles.selected : undefined}>
                      <th scope="row">{role.roleName}</th>
                      <td className={styles.scopeCell}>{role.scopeName}</td>
                      <td>
                        {on ? (
                          <Mark
                            state="healthy"
                            label={left === null ? tx("Active") : tx`Active · ${duration(left)} left`}
                            tip={null}
                            look="quiet"
                          />
                        ) : (
                          <span className={styles.none}>–</span>
                        )}
                      </td>
                      <td className={sections.number}>
                        {on ? (
                          on.endAt && (
                            <Button size="small" onClick={() => onPick(on, "extend")}>
                              Extend…
                            </Button>
                          )
                        ) : (
                          <Button
                            size="small"
                            aria-label={tx`Activate ${role.roleName} on ${role.scopeName}`}
                            onClick={() => onPick(role, "activate")}
                          >
                            Activate…
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={sections.empty}>{tx("You have no eligible role in Privileged Identity Management.")}</p>
      )}
    </section>
  );
}

/** The request for one role: how long, why, and the button that shows it before it runs. */
function Request({ picked: { role, mode }, onClose }: { picked: Picked; onClose: () => void }) {
  const tx = useTx();
  const now = useNow(30_000);
  const config = useAzure((s) => s.config);
  const ticket = useTicket();
  const choices = hourChoices(config?.pim.defaultHours);
  const [hours, setHours] = useState(
    config?.pim.defaultHours && config.pim.defaultHours > 0 ? config.pim.defaultHours : 2,
  );
  const action =
    mode === "activate"
      ? txNow`Activate ${role.roleName} on ${role.scopeName}`
      : txNow`Extend ${role.roleName} on ${role.scopeName}`;
  const [reason, setReason] = useState(() => reasonFor(config?.pim.reason, ticket, action));
  const from = mode === "extend" ? (timeOf(role.endAt) ?? now) : now;
  const ends = from + hours * 3_600_000;
  const prod = scopeIsProd(role.scope, config);
  const send = async () => {
    const time = { requestName: crypto.randomUUID(), hours, justification: reason.trim() };
    const plan = mode === "activate" ? pimActivate(role, time) : pimExtend(role, time);
    if (await askFirst(plan, { prod })) {
      readAgainLater();
      onClose();
    }
  };
  const title = mode === "activate" ? tx("Activate a role") : tx("Extend an active role");
  return (
    <aside className={clsx(sections.panel, styles.request)} aria-label={title}>
      <div className={styles.requestHead}>
        <span className={styles.kicker}>{title}</span>
        <h2 className={styles.requestRole}>{role.roleName}</h2>
        <span className={styles.scope}>{role.scopeName}</span>
      </div>
      <div className={styles.field}>
        <span className={styles.fieldLabel}>{tx("For how long")}</span>
        <SegmentedControl
          aria-label="For how long"
          value={String(hours)}
          options={choices.map((h) => ({ value: String(h), label: tx`${h} h` }))}
          onChange={(v) => setHours(Number(v))}
        />
      </div>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>{tx("Reason, sent with the request")}</span>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} invalid={!reason.trim()} />
      </label>
      <dl className={styles.facts}>
        <dt>{tx("Ticket")}</dt>
        <dd>{ticket ?? tx("None: no task with a ticket is picked on the board")}</dd>
        <dt>{tx("Ends")}</dt>
        <dd>{mode === "extend" ? tx`at ${when(ends)}` : tx`around ${when(ends)}`}</dd>
        {prod && (
          <>
            <dt>{tx("Scope")}</dt>
            <dd>{tx("Prod")}</dd>
          </>
        )}
      </dl>
      <div className={styles.requestActions}>
        <Button variant="primary" disabled={!reason.trim()} onClick={() => void send()}>
          {mode === "activate" ? "Activate…" : "Extend…"}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
      <p className={sections.foot}>
        {tx("It shows the exact request first, and sends it from a terminal tab only when you say so.")}
      </p>
    </aside>
  );
}

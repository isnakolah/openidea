/**
 * PIM for Groups on the Access page. Access is often granted through groups people activate in
 * Privileged Identity Management (My roles › Groups), which the Azure CLI can't see: this panel
 * signs in once for them in the browser. Eligible groups by environment, prod first, each with
 * Activate…, which asks how long and why, then shows the exact Graph request before OpenIDEA sends
 * it. Active memberships show among the active roles, with the time left and Deactivate….
 */
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { tx as txNow, useTx } from "@/platform/i18n";
import { isCancelled, nextRequestId, type AzPimGroup, type AzPimGroupActive, type RequestId } from "@/platform/ipc";
import { Button, Dialog, IconButton, Input, SegmentedControl } from "@/ui";
import { clock, duration, useNow, when } from "../../shared/format";
import { cancelRead, readError } from "../api";
import { FilterBox, ShowMore, filtered, useListFilter, usePaged } from "../band/ListTools";
import { askFirst, askFirstToSend } from "../parts/Confirm";
import { EnvChip, envTone } from "../parts/EnvSwitch";
import { Mark } from "../parts/Mark";
import { shareLeft } from "../pages/access";
import { reasonFor, useTicket } from "../pages/accessReason";
import { leftUntil, timeOf } from "../pages/numbers";
import { ReadingNow } from "../pages/ReadState";
import { useAzureRead } from "../pages/useAzureRead";
import { ENDING_SOON_MS } from "../pages/waiting";
import { envLabel, useAzure } from "../store";
import {
  GROUP_FILTER_FROM,
  PIM_GROUP_REQUESTS_URL,
  activateBody,
  activeGroupOf,
  activeGroupOrder,
  azLogin,
  canDeactivate,
  deactivateBody,
  groupDefaultHours,
  groupHourChoices,
  groupsByEnv,
  nowRfc3339,
} from "./pimGroupsModel";
import { pimGroupsApi } from "./pimGroupsApi";
import { usePimGroupsFocus } from "./pimGroupsFocus";
import access from "../pages/AccessPage.module.css";
import sections from "../pages/sections.module.css";
import opsStyles from "./ops.module.css";
import styles from "./pimGroups.module.css";

const READ_KEY = "access.pimGroups";
const EVERY_MS = 60_000;
/** Graph shows a change after a moment: the groups are read again then. */
const READ_AGAIN_MS = 15_000;
const GROUP_STEP = 25;

const ACCESS_WORDS: Readonly<Record<string, string>> = { member: "Member", owner: "Owner" };

const accessWord = (accessId: string): string => txNow(ACCESS_WORDS[accessId.toLowerCase()] ?? accessId);

/** What the last request did, said above the groups until the person dismisses it. */
interface Note {
  kind: "activated" | "pending" | "deactivated";
  name: string;
}

const useNote = create<{ note: Note | null }>(() => ({ note: null }));

const useGroups = (everyMs = 0) => useAzureRead(READ_KEY, () => pimGroupsApi.groups(), everyMs);

const readAgain = (retry: () => void) => {
  retry();
  setTimeout(retry, READ_AGAIN_MS);
};

/** The reason a request is sent with: the ticket on the board and what it does. */
const activateAction = (group: Pick<AzPimGroup, "groupName" | "accessId">): string => {
  const name = group.groupName;
  return group.accessId === "owner" ? txNow`Activate ownership of ${name}` : txNow`Activate membership of ${name}`;
};

const deactivateAction = (group: Pick<AzPimGroup, "groupName" | "accessId">): string => {
  const name = group.groupName;
  return group.accessId === "owner" ? txNow`Deactivate ownership of ${name}` : txNow`Deactivate membership of ${name}`;
};

interface Picked {
  group: AzPimGroup;
  hours: number;
  reason: string;
}

/** The groups the person may activate, by environment, or the sign-in that shows them. */
export function GroupsPanel() {
  const tx = useTx();
  const reading = useGroups(EVERY_MS);
  const value = reading.value;
  const config = useAzure((s) => s.config);
  const ticket = useTicket();
  const focus = usePimGroupsFocus();
  const panel = useRef<HTMLElement>(null);
  const [filter, setFilter] = useListFilter("access.pimGroups");
  const [count, more] = usePaged(GROUP_STEP, filter);
  const [picked, setPicked] = useState<Picked | null>(null);
  const eligible = value?.signedIn ? value.eligible : [];
  const ready = value !== null;

  useEffect(() => {
    if (!focus.seq || !ready) return;
    const at = focus.env ? panel.current?.querySelector(`[data-env="${CSS.escape(focus.env)}"]`) : null;
    (at ?? panel.current)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focus.seq, focus.env, ready]);

  const pick = (group: AzPimGroup) =>
    setPicked({
      group,
      hours: groupDefaultHours(config?.pim.defaultHours),
      reason: reasonFor(config?.pim.reason, ticket, activateAction(group)),
    });

  const send = async (draft: Picked) => {
    const principalId = value?.principalId;
    if (!principalId) return;
    setPicked(null);
    const { group, hours, reason } = draft;
    const name = group.groupName;
    const request = { principalId, groupId: group.groupId, accessId: group.accessId, justification: reason };
    const sent = await askFirstToSend(
      {
        summary:
          group.accessId === "owner"
            ? txNow`Activate ownership of ${name} for ${hours} h`
            : txNow`Activate membership of ${name} for ${hours} h`,
        method: "POST",
        url: PIM_GROUP_REQUESTS_URL,
        body: activateBody(request, hours, nowRfc3339(Date.now())),
        send: async () => {
          const done = await pimGroupsApi.activate(group.groupId, group.accessId, hours, reason.trim());
          useNote.setState({ note: { kind: done.pendingApproval ? "pending" : "activated", name } });
        },
      },
      { prod: group.prod },
    );
    // Not sent: the dialog comes back as it was left.
    if (sent) readAgain(reading.retry);
    else setPicked(draft);
  };

  const shown = filtered(eligible, filter, (g) => `${g.groupName} ${g.environment ?? ""} ${accessWord(g.accessId)}`);
  const envs = config?.environments ?? [];
  const blocks = groupsByEnv(
    groupsByEnv(shown, envs)
      .flatMap((b) => b.groups)
      .slice(0, count),
    envs,
  );

  return (
    <section ref={panel} className={sections.panel} aria-label={tx("Groups you can activate")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{tx("Groups you can activate")}</h2>
        <span className={sections.panelSub}>{tx("Privileged Identity Management, groups")}</span>
        {eligible.length >= GROUP_FILTER_FROM && (
          <span className={sections.panelEnd}>
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter groups")} />
          </span>
        )}
      </div>
      {value === null ? (
        reading.error ? (
          <div className={sections.state} role="status">
            <span className={sections.stateError}>{tx`Could not be read: ${reading.error}`}</span>
            <Button size="small" disabled={reading.busy} onClick={reading.retry}>
              Try Again
            </Button>
          </div>
        ) : (
          <ReadingNow text={tx("Reading your groups…")} />
        )
      ) : !value.signedIn ? (
        <SignIn problem={value.error} onSignedIn={reading.retry} />
      ) : (
        <>
          <GroupNote />
          {value.error && <p className={sections.stale}>{value.error}</p>}
          {reading.error && (
            <p className={sections.stale}>{tx`Shown as last read; reading it again failed: ${reading.error}`}</p>
          )}
          {filter && eligible.length > 0 && !shown.length && (
            <p className={sections.empty}>{tx`No group matches “${filter}”.`}</p>
          )}
          {!eligible.length && !value.error && (
            <p className={sections.empty}>{tx("You have no eligible group in Privileged Identity Management.")}</p>
          )}
          {blocks.map((block) => {
            const env = block.env;
            const name = env?.name ?? null;
            return (
              <div
                key={name ?? ""}
                data-env={name ?? undefined}
                className={clsx(opsStyles.block, name !== null && focus.env === name && styles.focused)}
              >
                {env ? (
                  <EnvChip
                    className={opsStyles.blockChip}
                    label={envLabel(env)}
                    tone={envTone(envs.indexOf(env), env.prod)}
                  />
                ) : (
                  <h3 className={opsStyles.blockTitle}>{tx("Outside the environments")}</h3>
                )}
                <GroupTable groups={block.groups} active={value.active} picked={picked} onPick={pick} />
              </div>
            );
          })}
          <ShowMore left={shown.length - count} step={GROUP_STEP} onMore={more} />
          <Account account={value.account} onSignedOut={reading.retry} />
        </>
      )}
      {picked && value?.principalId && (
        <ActivateDialog
          key={picked.group.id}
          picked={picked}
          ticket={ticket}
          onChange={setPicked}
          onClose={() => setPicked(null)}
          onSend={(draft) => void send(draft)}
        />
      )}
    </section>
  );
}

function GroupTable({
  groups,
  active,
  picked,
  onPick,
}: {
  groups: readonly AzPimGroup[];
  active: readonly AzPimGroupActive[];
  picked: Picked | null;
  onPick: (group: AzPimGroup) => void;
}) {
  const tx = useTx();
  const now = useNow(30_000);
  return (
    <div className={sections.tableScroll}>
      <table className={sections.table}>
        <thead>
          <tr>
            <th scope="col">{tx("Group")}</th>
            <th scope="col">{tx("Access")}</th>
            <th scope="col">{tx("Now")}</th>
            <th scope="col">
              <span className={access.hidden}>{tx("Action")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => {
            const on = activeGroupOf(group, active);
            const ms = on ? leftUntil(on.endAt, now) : null;
            const left = ms === null ? null : duration(ms);
            const name = group.groupName;
            return (
              <tr key={group.id} className={picked?.group.id === group.id ? access.selected : undefined}>
                <th scope="row" className={sections.fill} title={name}>
                  <span className={sections.clip}>{name}</span>
                </th>
                <td className={opsStyles.muted}>{accessWord(group.accessId)}</td>
                <td>
                  {on ? (
                    <Mark
                      state="healthy"
                      label={left === null ? tx("Active") : tx`Active · ${left} left`}
                      tip={null}
                      look="quiet"
                    />
                  ) : (
                    <span className={access.none}>–</span>
                  )}
                </td>
                <td className={sections.number}>
                  {!on && (
                    <Button size="small" aria-label={tx`Activate ${name}`} onClick={() => onPick(group)}>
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
  );
}

/** Why the panel needs a sign-in of its own, and the button that starts it in the browser. */
function SignIn({ problem, onSignedIn }: { problem: string | null; onSignedIn: () => void }) {
  const tx = useTx();
  const [waiting, setWaiting] = useState<RequestId | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const start = async () => {
    const id = nextRequestId();
    setWaiting(id);
    setFailed(null);
    try {
      await pimGroupsApi.signIn(id);
      onSignedIn();
    } catch (e) {
      if (!isCancelled(e)) setFailed(readError(e));
    } finally {
      setWaiting(null);
    }
  };
  const message = failed ?? problem;
  return (
    <div className={styles.signIn}>
      <p className={sections.empty}>{tx("The Azure CLI can't see PIM for Groups; sign in once for it.")}</p>
      {waiting === null ? (
        <span className={styles.actions}>
          <Button size="small" variant="primary" onClick={() => void start()}>
            Sign In for PIM Groups
          </Button>
        </span>
      ) : (
        <span className={styles.actions} role="status">
          <span className={opsStyles.muted}>{tx("Waiting for the sign-in in the browser…")}</span>
          <Button size="small" onClick={() => cancelRead(waiting)}>
            Cancel
          </Button>
        </span>
      )}
      {message && <p className={sections.stale}>{tx`The sign-in failed: ${message}`}</p>}
    </div>
  );
}

/** Who is signed in for PIM for Groups, and the way out. */
function Account({ account, onSignedOut }: { account: string | null; onSignedOut: () => void }) {
  const tx = useTx();
  const email = account ?? "";
  const signOut = async () => {
    await pimGroupsApi.signOut().catch(() => null);
    onSignedOut();
  };
  return (
    <p className={clsx(sections.foot, styles.account)}>
      {email && <span className={sections.clip}>{tx`Signed in as ${email}`}</span>}
      <Button size="small" variant="ghost" onClick={() => void signOut()}>
        Sign Out of PIM Groups
      </Button>
    </p>
  );
}

/** What the last request did; after an activation, how the Azure CLI gets to see it. */
function GroupNote() {
  const tx = useTx();
  const note = useNote((s) => s.note);
  const tenant = useAzure((s) => s.config?.tenant);
  if (!note) return null;
  const name = note.name;
  const text =
    note.kind === "pending"
      ? tx`The activation of ${name} waits for an approver.`
      : note.kind === "activated"
        ? tx`${name} is active for you.`
        : tx`${name} is no longer active for you.`;
  return (
    <div className={styles.note} role="status">
      <div className={styles.noteText}>
        <span>{text}</span>
        {note.kind === "activated" && (
          <span className={opsStyles.muted}>
            {tx("Azure CLI tokens take the new group only after you sign in again with az login, and a few minutes.")}
          </span>
        )}
      </div>
      {note.kind === "activated" && (
        <Button size="small" onClick={() => void askFirst(azLogin(tenant))}>
          Sign In Again…
        </Button>
      )}
      <IconButton
        icon="close"
        size="small"
        title="Dismiss"
        data-tooltip-focus=""
        onClick={() => useNote.setState({ note: null })}
      />
    </div>
  );
}

/** How long and why, before the request is shown. */
function ActivateDialog({
  picked,
  ticket,
  onChange,
  onClose,
  onSend,
}: {
  picked: Picked;
  ticket: string | null;
  onChange: (draft: Picked) => void;
  onClose: () => void;
  onSend: (draft: Picked) => void;
}) {
  const tx = useTx();
  const now = useNow(30_000);
  const config = useAzure((s) => s.config);
  const { group, hours, reason } = picked;
  const name = group.groupName;
  const env = config?.environments.find((e) => e.name === group.environment);
  const time = when(now + hours * 3_600_000);
  const ok = !!reason.trim();
  return (
    <Dialog
      open
      title={tx`Activate ${name}`}
      width={520}
      onClose={onClose}
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: "Activate…", role: "default", disabled: !ok, onClick: () => onSend(picked) },
      ]}
    >
      <div className={styles.dialog}>
        <div className={access.field}>
          <span className={access.fieldLabel}>{tx("For how long")}</span>
          <SegmentedControl
            aria-label="For how long"
            value={String(hours)}
            options={groupHourChoices(config?.pim.defaultHours).map((h) => ({ value: String(h), label: tx`${h} h` }))}
            onChange={(v) => onChange({ ...picked, hours: Number(v) })}
          />
        </div>
        <label className={access.field}>
          <span className={access.fieldLabel}>{tx("Reason, sent with the request")}</span>
          <Input value={reason} onChange={(e) => onChange({ ...picked, reason: e.target.value })} invalid={!ok} />
        </label>
        <dl className={access.facts}>
          <dt>{tx("Access")}</dt>
          <dd>{accessWord(group.accessId)}</dd>
          {env && (
            <>
              <dt>{tx("Environment")}</dt>
              <dd>{envLabel(env)}</dd>
            </>
          )}
          <dt>{tx("Ticket")}</dt>
          <dd>{ticket ?? tx("None: no task with a ticket is picked on the board")}</dd>
          <dt>{tx("Ends")}</dt>
          <dd>{tx`around ${time}`}</dd>
          {group.prod && (
            <>
              <dt>{tx("Scope")}</dt>
              <dd>{tx("Prod")}</dd>
            </>
          )}
        </dl>
        <p className={sections.foot}>{tx("It shows the exact request first, and sends it only when you say so.")}</p>
      </div>
    </Dialog>
  );
}

/** Active group memberships, as cards beside the active roles, the ones that end first first. */
export function ActiveGroupCards() {
  const tx = useTx();
  const reading = useGroups();
  const now = useNow(30_000);
  const ticket = useTicket();
  const template = useAzure((s) => s.config?.pim.reason);
  const value = reading.value;
  if (!value?.signedIn || !value.active.length) return null;
  const principalId = value.principalId;
  const deactivate = async (group: AzPimGroupActive) => {
    if (!principalId) return;
    const justification = reasonFor(template, ticket, deactivateAction(group));
    const request = { principalId, groupId: group.groupId, accessId: group.accessId, justification };
    const name = group.groupName;
    const sent = await askFirstToSend(
      {
        summary: deactivateAction(group),
        method: "POST",
        url: PIM_GROUP_REQUESTS_URL,
        body: deactivateBody(request),
        send: async () => {
          await pimGroupsApi.deactivate(group.groupId, group.accessId, justification.trim() || null);
          useNote.setState({ note: { kind: "deactivated", name } });
        },
      },
      { prod: group.prod },
    );
    if (sent) readAgain(reading.retry);
  };
  return (
    <div className={access.cards}>
      {activeGroupOrder(value.active).map((group) => {
        const ms = leftUntil(group.endAt, now);
        const share = shareLeft(group, now);
        const start = timeOf(group.startAt);
        const end = timeOf(group.endAt);
        const soon = ms !== null && ms <= ENDING_SOON_MS;
        const left = ms === null ? null : duration(ms);
        const name = group.groupName;
        const startAt = start === null ? null : clock(start);
        const endAt = end === null ? null : when(end);
        const why =
          endAt === null
            ? tx("Assigned for good")
            : startAt !== null
              ? tx`Activated ${startAt} · ends ${endAt}`
              : tx`Ends ${endAt}`;
        return (
          <article key={group.id} className={clsx(access.card, soon && access.cardSoon)} aria-label={name}>
            <span className={access.cardHead}>
              <Mark state={soon ? "watch" : "healthy"} iconOnly />
              <b className={access.roleName} title={name}>
                {name}
              </b>
              <span className={access.kind}>{tx("PIM group")}</span>
            </span>
            <span className={access.scope}>{accessWord(group.accessId)}</span>
            <span className={access.timeRow}>
              <span
                className={access.track}
                role="img"
                aria-label={left === null ? tx("Does not end") : tx`Ends in ${left}`}
              >
                <i
                  className={soon ? access.trackSoon : undefined}
                  style={{ width: `${Math.round((share ?? 1) * 100)}%` }}
                />
              </span>
              <span className={access.time}>{left ?? tx("always")}</span>
            </span>
            <span className={access.why}>{why}</span>
            {canDeactivate(group) && principalId && (
              <span className={access.cardActions}>
                <Button size="small" aria-label={tx`Deactivate ${name}`} onClick={() => void deactivate(group)}>
                  Deactivate…
                </Button>
              </span>
            )}
          </article>
        );
      })}
    </div>
  );
}

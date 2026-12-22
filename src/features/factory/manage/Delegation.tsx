/** "What you delegated to the Lead", and "Access the Lead has given": records to open, nothing to answer. */
import { useState } from "react";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { FactorySnapshot, Grant, GrantState } from "@/platform/ipc";
import { Button, Dialog, Icon, T } from "@/ui";
import { day, dollars } from "../shared/format";
import { useStamp } from "../shared/Message";
import { Avatar, LinkedText, personLabel, Tag, TaskRef, type Tone } from "../shared/ui";
import { act } from "../store";
import { Protected } from "./EditDialog";
import { Facts, Lines, LinkButton, Section } from "./parts";
import { change, editNow, showPopup } from "./state";
import { roleCount } from "./team";
import styles from "./manage.module.css";

const paths = (list: readonly string[]) =>
  list.map((p, i) => (
    <span key={p}>
      {i > 0 && ", "}
      <code>{p}</code>
    </span>
  ));

function limitsLine({ limits, usage }: FactorySnapshot): string {
  const { spendUsd: spend, memoryGb: memory, diskGb: disk } = limits;
  return [
    spend === null
      ? tx`No spending limit, ${dollars(usage.spendUsd.used)} spent`
      : tx`${dollars(spend)}, of which ${dollars(usage.spendUsd.used)} is spent`,
    memory === null ? tx("No memory limit") : tx`${memory} GB of memory`,
    disk === null ? tx("No disk limit") : tx`${disk} GB of disk`,
  ].join(" · ");
}

export function DelegationView({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const stamp = useStamp();
  const { delegation: d, limits, plan } = factory;
  const pullRequests = d.landing?.type === "pullRequest";
  const recent = [...plan.changes].sort((a, b) => b.atMs - a.atMs).slice(0, 5);
  const team = factory.team.filter((r) => r.count > 0).map(roleCount);
  return (
    <div className={styles.stackWide}>
      <Facts
        rows={[
          ["Goal", <b key="g">{d.goal}</b>],
          [
            "Allowed areas",
            <span key="a">
              {paths(d.mayChange)}
              {d.byRequest.length > 0 && (
                <>
                  . {paths(d.byRequest)} {tx("when a worker asks the Lead")}
                </>
              )}
            </span>,
          ],
          [
            "Protected",
            <span key="p">
              {d.protected.length > 0 ? paths(d.protected) : tx("No folder")}.{" "}
              {tx("Nobody edits these unless you allow it.")}
            </span>,
          ],
          ["Team", team.join(", ")],
          ["Limits", limitsLine(factory)],
          [
            "Review date",
            limits.reviewMs === null ? (
              tx("None")
            ) : (
              <span key="r">
                <b>{day(limits.reviewMs)}.</b> {tx("After that day nothing new starts until you renew this.")}
              </span>
            ),
          ],
        ]}
      />
      <div className={styles.halves}>
        <Section title="The Lead decides alone">
          <Lines
            icon="check"
            items={[
              tx("Assign and reassign tasks, and reorder the backlog"),
              ...(d.leadMayAddTasks ? [tx("Create and approve linked tasks inside the goal")] : []),
              tx("Give a worker extra access inside the allowed areas, for one attempt"),
              tx("Replace a stuck worker"),
              ...(d.leadMayAddSpecialists ? [tx("Add a specialist when a task needs one")] : []),
              ...(pullRequests
                ? [tx("Push fixes for review comments to an open pull request")]
                : d.autoLand
                  ? [tx`Put finished work on ${d.branch} after a Tester passed it`]
                  : []),
            ]}
          />
        </Section>
        <Section title="Comes to you">
          <Protected delegation={d} />
        </Section>
      </div>
      <div className={styles.box}>
        <span className={styles.withIcon}>
          <Icon name="lock" size={14} />
          <span>
            <b>{tx("A Tester's proof is not permission to merge.")}</b>{" "}
            {tx(
              "The factory merges only when the checks also pass on the integrated result. The Lead cannot pass a check.",
            )}
          </span>
        </span>
      </div>
      <Section
        title="Recent uses"
        action={<LinkButton onClick={() => showPopup("access")}>{tx("Access the Lead has given")}</LinkButton>}
      >
        {recent.length === 0 ? (
          <p className={styles.muted}>
            <T>The Lead has not used this yet.</T>
          </p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{tx("When")}</th>
                <th>{tx("What")}</th>
                <th>{tx("Reason")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {recent.map((c) => (
                <tr key={c.id}>
                  <td className={styles.nowrap}>{stamp(c.atMs)}</td>
                  <td>
                    <LinkedText>{c.what}</LinkedText>
                    {c.before && c.after && (
                      <span className={styles.before}>
                        {c.before} → {c.after}
                      </span>
                    )}
                  </td>
                  <td className={styles.muted}>
                    <LinkedText>{c.why}</LinkedText>
                  </td>
                  <td data-end="">
                    {c.undone ? (
                      <span className={styles.muted}>{tx("Undone")}</span>
                    ) : (
                      c.undoable && (
                        <Button
                          size="small"
                          variant="ghost"
                          onClick={() => void act({ type: "undoChange", change: c.id })}
                        >
                          Undo
                        </Button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  );
}

const GRANTS: Record<GrantState, { word: string; tone: Tone }> = {
  waiting: { word: "Waiting for the Lead", tone: "warning" },
  active: { word: "Active", tone: "accent" },
  used: { word: "Used", tone: "quiet" },
  ended: { word: "Ended", tone: "quiet" },
  denied: { word: "Not given", tone: "quiet" },
  revoked: { word: "Revoked", tone: "quiet" },
  escalated: { word: "Asked you", tone: "warning" },
};

/** What still opens a door first, then the newest. */
export const inLedgerOrder = (grants: readonly Grant[]): Grant[] =>
  [...grants].sort((a, b) => Number(b.state === "active") - Number(a.state === "active") || b.askedMs - a.askedMs);

const given = (g: Grant) =>
  g.state === "denied" || g.state === "waiting" || g.state === "escalated" ? null : g.answeredMs;

export function AccessView({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const stamp = useStamp();
  const [asked, setAsked] = useState<string | null>(null);
  const grants = inLedgerOrder(factory.grants);
  const yours = factory.decisions.filter((d) => d.kind === "protected" && d.state === "waiting" && d.task !== null);
  const revoke = async (grant: string) => {
    setAsked(grant);
    await change({ type: "revokeAccess", grant }).finally(() => setAsked(null));
  };
  return (
    <div className={styles.stackWide}>
      <p className={styles.muted}>
        <T>
          Extra access, on top of what each role always has. This is a record: nothing here needs an answer. Each entry
          is also in its task's conversation.
        </T>
      </p>
      {grants.length === 0 ? (
        <p>
          <T>The Lead has not given anyone extra access.</T>
        </p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              {["Who", "Task", "What", "Given", "Until", "Used for", "State"].map((h) => (
                <th key={h}>{tx(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grants.map((g) => (
              <tr key={g.id}>
                <td>
                  <span className={styles.person}>
                    <Avatar name={g.by} size="small" member={factory.members.find((m) => m.name === g.by)} />
                    {personLabel(
                      g.by,
                      factory.members.find((m) => m.name === g.by),
                    )}
                  </span>
                </td>
                <td>
                  <TaskRef id={g.task} />
                </td>
                <td className={styles.target}>
                  {g.action} <code>{g.target}</code>
                </td>
                <td className={styles.nowrap}>
                  {given(g) === null ? <span className={styles.muted}>{tx("Not given")}</span> : stamp(given(g)!)}
                </td>
                <td>{g.endedMs !== null ? tx`Ended ${stamp(g.endedMs)}` : g.state === "active" ? g.until : ""}</td>
                <td className={styles.muted}>
                  <LinkedText>{g.used ?? g.note ?? g.why}</LinkedText>
                </td>
                <td>
                  <span className={styles.person}>
                    <Tag tone={GRANTS[g.state].tone}>{GRANTS[g.state].word}</Tag>
                    {g.state === "active" && (
                      <Button size="small" disabled={asked === g.id} onClick={() => void revoke(g.id)}>
                        Revoke
                      </Button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className={styles.muted}>
        {tx("Requests outside what you delegated come to you.")}{" "}
        {yours.map((d) => (
          <span key={d.id}>
            <TaskRef id={d.task!} /> {tx("is waiting.")}{" "}
          </span>
        ))}
        <LinkButton onClick={() => showPopup("delegation")}>{tx("What you delegated to the Lead")}</LinkButton>
      </p>
    </div>
  );
}

export function PauseButton({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  return (
    <>
      <Button
        icon={factory.paused ? "run" : "pause"}
        onClick={() => void act(factory.paused ? { type: "resume" } : { type: "pause", reason: null })}
      >
        {factory.paused ? "Resume the factory" : "Pause the factory"}
      </Button>
      {!factory.paused && <span className={styles.muted}>{tx("Work stops at a safe point. Nothing is lost.")}</span>}
    </>
  );
}

export function DelegationDialog({ factory }: { factory: FactorySnapshot }) {
  return (
    <Dialog
      open
      title="What you delegated to the Lead"
      width={820}
      onClose={() => showPopup(null)}
      footerStart={<PauseButton factory={factory} />}
      buttons={[
        { label: "Change…", role: "extra", onClick: () => editNow("delegation") },
        { label: "Close", role: "default", autoFocus: true, onClick: () => showPopup(null) },
      ]}
    >
      <div className={styles.form}>
        <DelegationView factory={factory} />
      </div>
    </Dialog>
  );
}

export function AccessDialog({ factory }: { factory: FactorySnapshot }) {
  return (
    <Dialog
      open
      title="Access the Lead has given"
      width={960}
      onClose={() => showPopup(null)}
      footerStart={<PauseButton factory={factory} />}
      buttons={[{ label: "Close", role: "default", autoFocus: true, onClick: () => showPopup(null) }]}
    >
      <div className={styles.form}>
        <AccessView factory={factory} />
      </div>
    </Dialog>
  );
}

export function TeamView({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  return (
    <div className={styles.pane}>
      <Section
        title="Team and models"
        action={
          <>
            <Button size="small" variant="ghost" onClick={() => void executeAction("factory.team.open")}>
              Show Who Is at Work
            </Button>
            <Button size="small" onClick={() => editNow("team")}>
              Change…
            </Button>
          </>
        }
      >
        <table className={styles.table}>
          <thead>
            <tr>
              {["Role", "Model", "Effort", "If it is not available", "When", "What it does"].map((h) => (
                <th key={h}>{tx(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {factory.team.map((r) => (
              <tr key={r.role}>
                <td>
                  <b>{roleCount(r)}</b>
                </td>
                <td>{r.model ?? tx("Chosen by the Lead")}</td>
                <td>{r.effort ? tx(r.effort) : tx("Automatic")}</td>
                <td>{r.fallback.length ? r.fallback.join(", ") : tx("Waits")}</td>
                <td>{tx(r.when)}</td>
                <td className={styles.muted}>{r.responsibility}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section
        title="What you delegated to the Lead"
        action={
          <Button size="small" onClick={() => editNow("delegation")}>
            Change…
          </Button>
        }
      >
        <DelegationView factory={factory} />
      </Section>
    </div>
  );
}

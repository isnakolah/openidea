/** "What you delegated to the Lead" in one look, for Settings, and the order of what the Lead has given. */
import { tx, useTx } from "@/platform/i18n";
import type { FactorySnapshot, Grant } from "@/platform/ipc";
import { Button, Icon, T } from "@/ui";
import { day, dollars, useStamp } from "../shared/format";
import { worded } from "../shared/hostWords";
import { LinkedText } from "../shared/ui";
import { act } from "../store";
import { Protected } from "./EditDialog";
import { Facts, Lines, LinkButton, Section } from "./parts";
import { openSection, useManage } from "./state";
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
  // The Settings window has no Factory view to go to.
  const views = useManage((s) => s.overlays);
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
                  . {paths(d.byRequest)} {tx("when the work needs it and the Lead agrees")}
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
              tx("Open one more file inside the allowed areas, for one attempt"),
              tx("Start again with someone else when work is stuck"),
              ...(d.leadMayAddSpecialists ? [tx("Add a specialist when a task needs one")] : []),
              ...(pullRequests
                ? [tx("Push fixes for review comments to an open pull request")]
                : d.autoLand
                  ? [tx`Put finished work on ${d.branch} once it works`]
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
            <b>{tx("Passing its checks is not permission to merge.")}</b>{" "}
            {tx(
              "The factory merges only when the checks also pass on the integrated result. The Lead cannot pass a check.",
            )}
          </span>
        </span>
      </div>
      <Section
        title="Recent uses"
        action={
          views && (
            <LinkButton onClick={() => void openSection("access")}>
              <T>Access Given</T>
            </LinkButton>
          )
        }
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
                        {worded(c.before)} → {worded(c.after)}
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

/** What still opens a door first, then the newest. */
export const inLedgerOrder = (grants: readonly Grant[]): Grant[] =>
  [...grants].sort((a, b) => Number(b.state === "active") - Number(a.state === "active") || b.askedMs - a.askedMs);

export function PauseButton({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  return (
    <>
      <Button
        icon={factory.paused ? "run" : "pause"}
        onClick={() => void act(factory.paused ? { type: "resume" } : { type: "pause", reason: null })}
      >
        {factory.paused ? "Resume the Factory" : "Pause the Factory"}
      </Button>
      {!factory.paused && <span className={styles.muted}>{tx("Work stops at a safe point. Nothing is lost.")}</span>}
    </>
  );
}

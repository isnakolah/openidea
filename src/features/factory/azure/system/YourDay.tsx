/**
 * Your day on the System page: approvals that wait, alerts where your changes run, your changes that
 * fail, PIM roles that end today and where your changes got to today. From what the store already
 * reads (alerts, approvals, PIM) and the delivery of the board's newest merged changes.
 */
import { useEffect } from "react";
import { useTx } from "@/platform/i18n";
import { tooltipAttrs } from "@/ui";
import { useNow } from "../../shared/format";
import { nameOf } from "../../shared/names";
import { useFactory } from "../../store";
import { yourDay, DAY_ROWS, type DayChange, type DayItem } from "../band/yourDay";
import { mergedPullRequest, type MergedPr } from "../delivery";
import { useDeliveries, useDeliveryReady, wantDelivery } from "../deliveryStore";
import { showRun } from "../open";
import { opensText } from "../parts/InLink";
import { Mark } from "../parts/Mark";
import { ReadingNow } from "../pages/ReadState";
import { envLabel, firing, go, useAzure, waitingApprovals } from "../store";
import sections from "../pages/sections.module.css";
import styles from "./system.module.css";

/** The newest merged changes looked at. */
const CHANGES = 10;

function useChanges(): DayChange[] {
  const ready = useDeliveryReady();
  const cards = useFactory((s) => s.factory?.cards);
  const merged = ready
    ? (cards ?? [])
        .filter((c) => c.state === "done")
        .sort((a, b) => b.sinceMs - a.sinceMs)
        .slice(0, CHANGES)
        .flatMap((c) => {
          const pr: MergedPr | null = mergedPullRequest(c);
          return pr ? [{ card: c, pr }] : [];
        })
    : [];
  const key = merged.map((m) => `${m.pr.id}:${m.pr.mergeCommit ?? ""}`).join(",");
  useEffect(() => {
    if (!key) return;
    const offs = key.split(",").map((k) => {
      const [id = "", commit = ""] = k.split(":");
      return wantDelivery({ id: Number(id), mergeCommit: commit || null });
    });
    return () => offs.forEach((off) => off());
  }, [key]);
  const byPr = useDeliveries((s) => s.byPr);
  return merged.flatMap(({ card, pr }) => {
    const delivery = byPr[pr.id]?.delivery;
    return delivery ? [{ task: card.id, name: nameOf(card), pr: pr.id, delivery }] : [];
  });
}

export function YourDay() {
  const tx = useTx();
  const now = useNow(30_000);
  const config = useAzure((s) => s.config);
  const alerts = useAzure((s) => s.alerts);
  const approvals = useAzure((s) => s.approvals);
  const pim = useAzure((s) => s.pim);
  const changes = useChanges();
  const label = (name: string) => {
    const env = config?.environments.find((e) => e.name === name);
    return env ? envLabel(env) : name;
  };
  const groups = yourDay({
    now,
    firing: firing(alerts.value),
    approvals: waitingApprovals(approvals.value),
    roles: pim.value?.active ?? [],
    changes,
    label,
  });
  const unreadYet = alerts.value === null && pim.value === null && (alerts.busy || pim.busy);
  const problems = [
    alerts.error && tx`Alerts could not be read: ${alerts.error}`,
    approvals.error && tx`Approvals could not be read: ${approvals.error}`,
    pim.error && tx`Access could not be read: ${pim.error}`,
  ].filter((p): p is string => !!p);
  const waiting = groups.find((g) => g.id === "waiting")?.items.length ?? 0;
  return (
    <section className={sections.panel} aria-label={tx("Your day")}>
      <div className={sections.panelHead}>
        <h2 className={sections.panelTitle}>{waiting ? tx`Your day · ${waiting} waiting` : tx("Your day")}</h2>
        <span className={sections.panelSub}>{tx("what hurts first comes first")}</span>
      </div>
      {unreadYet ? (
        <ReadingNow />
      ) : groups.length ? (
        groups.map((g) => (
          <div key={g.id} className={styles.dayGroup}>
            <h3 className={styles.dayTitle}>{g.title}</h3>
            <div className={sections.rows}>
              {g.items.slice(0, DAY_ROWS).map((item) => (
                <DayRow key={item.key} item={item} />
              ))}
            </div>
            {g.items.length > DAY_ROWS && (
              <span className={sections.panelSub}>{tx`${g.items.length - DAY_ROWS} more`}</span>
            )}
          </div>
        ))
      ) : (
        <p className={sections.empty}>{tx("Nothing waits for you, and nothing of yours changed today.")}</p>
      )}
      {problems.map((p) => (
        <p key={p} className={sections.stale}>
          {p}
        </p>
      ))}
    </section>
  );
}

function DayRow({ item }: { item: DayItem }) {
  const tx = useTx();
  const { route, run } = item;
  const opens = run !== null ? tx`Opens run ${run} in Pipelines` : route ? opensText(route) : undefined;
  return (
    <button
      type="button"
      className={sections.row}
      disabled={run === null && !route}
      onClick={() => {
        if (run !== null) void showRun(run);
        else if (route) go(route);
      }}
      data-tooltip-focus=""
      {...tooltipAttrs(opens, undefined, true)}
    >
      <Mark state={item.state} iconOnly className={sections.rowMark} />
      <span className={sections.rowText}>
        <span className={sections.rowTitle}>{item.title}</span>
        {item.detail && <span className={sections.rowDetail}>{item.detail}</span>}
      </span>
    </button>
  );
}
